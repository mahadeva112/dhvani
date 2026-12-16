"""Local, non-destructive video worker. JSON in and out, no shell interpolation."""
import base64
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import uuid

if not sys.flags.isolated and os.getenv("LOCALAPPDATA"):
    sys.path.insert(0, str(Path(os.environ["LOCALAPPDATA"]) / "DHVANI/video-python"))
import cv2
import numpy as np

FFMPEG = os.getenv("DHVANI_VIDEO_FFMPEG", "ffmpeg")
FFPROBE = os.getenv("DHVANI_VIDEO_FFPROBE", "ffprobe")
CREATE = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def command(args, cwd=None):
    run = subprocess.run(args, cwd=cwd, capture_output=True, creationflags=CREATE,
                         stdin=subprocess.DEVNULL)
    log = run.stderr.decode("utf8", "replace")
    if run.returncode:
        raise ValueError(log[-2200:] or "Media processing failed")
    return run.stdout, log


def ff(args, cwd=None):
    return command([FFMPEG, "-nostdin", "-hide_banner", "-nostats", "-filter_complex_threads", "2",
                    *args], cwd)


def local(name):
    p = Path(name)
    if not p.is_absolute() or str(p).startswith(("//", "\\\\")) or not p.is_file():
        raise ValueError("Expected an absolute local file: " + name)
    if p.suffix.lower() not in ".mp4 .mov .webm .mkv .m4v .avi .mts .mpg .mpeg .wmv .wav .mp3 .flac .aac .m4a .ogg .opus .png .jpg .jpeg .webp".split():
        raise ValueError("Unsupported media extension")
    return str(p.resolve())


def probe(name):
    raw, _ = command([FFPROBE, "-v", "error", "-protocol_whitelist", "file", "-show_streams",
                      "-show_format", "-of", "json", local(name)])
    data = json.loads(raw)
    def stream(kind):
        return next((s for s in data["streams"] if s["codec_type"] == kind
                     and not s.get("disposition", {}).get("attached_pic")), {})
    v, a = stream("video"), stream("audio")
    w, h = v.get("width"), v.get("height")
    if any(s.get("rotation", 0) % 180 for s in v.get("side_data_list", [])):
        w, h = h, w
    out = dict(width=w, height=h, fps=v.get("avg_frame_rate"), video=v.get("codec_name"),
               audio=a.get("codec_name"), duration=float(data["format"].get("duration", 0)))
    for field in ("duration", "start_time"):
        if field in v and field in a:
            out[field+"DeltaSec"] = round(float(a[field])-float(v[field]), 4)
    return out


def frame(name, t):
    raw, _ = ff(["-loglevel","error","-ss",str(t),"-protocol_whitelist","file","-i",name,
                 "-frames:v","1","-vf","scale=min(960\\,iw):-2","-c:v","mjpeg","-q:v","3","-f","image2pipe","-"])
    if not raw:
        raise ValueError(f"No picture at {t}s")
    return raw


def landmarks(image):
    if not hasattr(landmarks, "model"):
        import mediapipe as mp
        v = mp.tasks.vision
        model = os.environ.get("DHVANI_FACE_MODEL", str(Path(os.getenv("LOCALAPPDATA", ".")) /
                                                        "DHVANI/video-python/face_landmarker.task"))
        landmarks.model = v.FaceLandmarker.create_from_options(v.FaceLandmarkerOptions(
            base_options=mp.tasks.BaseOptions(model_asset_buffer=Path(model).read_bytes()), num_faces=4,
            min_face_detection_confidence=.4))
        landmarks.mp = mp
    mp = landmarks.mp
    sample = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(image, cv2.COLOR_BGR2RGB))
    return landmarks.model.detect(sample).face_landmarks


def faces(image):
    try:
        result = []
        for points in landmarks(image):
            x,y = np.clip([(p.x,p.y) for p in points],0,1).T
            result.append([round(float(n),4) for n in (x.min(),y.min(),np.ptp(x),np.ptp(y))])
        return result
    except (ImportError, RuntimeError, OSError, ValueError) as error:
        landmarks.warning = str(error)
    if not hasattr(faces,"model"):
        faces.model = cv2.CascadeClassifier(cv2.data.haarcascades+"haarcascade_frontalface_default.xml")
    gray = cv2.cvtColor(image,cv2.COLOR_BGR2GRAY)
    h,w = gray.shape
    return [[round(float(n)/d,4) for n,d in zip(box,[w,h,w,h])]
            for box in faces.model.detectMultiScale(gray,1.12,6,minSize=(32,32))]


def reference_delay(name, reference, start, length):
    """Measure a change of audio timing only for matching picture and sound."""
    def extract(file):
        args = ["-loglevel","error","-ss",str(start),"-protocol_whitelist","file",
                "-i",local(file),"-t",str(length)]
        raw,_ = ff(args+["-vf","fps=10:start_time=0,scale=64:64","-pix_fmt","gray","-f","rawvideo","-"])
        audio,_ = ff(args+["-af","aresample=8000:async=1:first_pts=0","-ar","8000",
                           "-ac","1","-f","f32le","-"])
        return np.frombuffer(raw,np.uint8).astype(float),np.frombuffer(audio,np.float32)
    pictures,x = extract(name)
    original,y = extract(reference)
    if pictures.size!=original.size or not pictures.size or np.mean(abs(pictures-original))>3:
        return dict(status="inconclusive",reason="Pictures differ")
    n = min(len(x),len(y))
    if n<32000:
        return dict(status="inconclusive",reason="Too little matching sound")
    lags = []
    for ix in np.array_split(np.arange(n),3):
        a,b = x[ix],y[ix]
        denom = float(np.linalg.norm(a)*np.linalg.norm(b))
        if denom<1e-6:
            continue
        size = 2*len(a)
        corr = np.fft.irfft(np.fft.rfft(a,size)*np.conj(np.fft.rfft(b,size)),size)/denom
        radius = min(8000,len(a)//2)
        lags_range = np.arange(-radius,radius+1)
        peak = int(lags_range[np.argmax(corr[lags_range])])
        if corr[peak]>.45 and corr[peak]-max(corr[lags_range[abs(lags_range-peak)>80]])>.12:
            lags.append(peak/8)
    if len(lags)<2 or max(lags)-min(lags)>12:
        return dict(status="inconclusive",reason="Audio differs or delay varies")
    return dict(status="matched",audioDelayChangeMs=round(float(np.median(lags)),2),
                windowsMs=lags, note="Relative to reference only. Positive means later.")


def speech_curve(samples, count):
    padded = np.pad(samples[:count*1920], (0,max(0,count*1920-len(samples))))
    rms = np.sqrt(np.mean(padded.reshape(-1,1920)**2,axis=1))
    high = np.percentile(rms,95)
    if high < .0005:
        raise ValueError("No usable speech in the selected stem")
    return np.clip((rms/high)**.5,0,1)


def source_pauses(video, start, duration):
    # Consider only gaps near a matching dialogue edge, never a pause inside a word.
    _,log = ff(["-ss",str(start),"-protocol_whitelist","file","-i",video,"-t",str(duration),
                "-vn","-af","highpass=f=350,silencedetect=n=-28dB:d=0.18","-f","null","-"])
    begins = re.findall(r"silence_start: ([0-9.]+)",log)
    ends = re.findall(r"silence_end: ([0-9.]+)",log)
    return [(round(float(a)*25),round(float(b)*25)) for a,b in zip(begins,ends)]


def phrase_rate(duration, available, limit):
    # Allow a one-frame rounding tolerance. Never speed up a phrase that fits.
    limit = min(limit,110)
    for rate in range(100,limit+1,5):
        if duration*100 <= (available+1)*rate:
            return rate
    return limit


def gentle_sync(mouth, speech, samples, max_frames, limit, folder, pauses=()):
    """Move phrases inside quiet gaps. Use one steady tempo per phrase only if needed."""
    if limit not in (100,105,110):
        raise ValueError("Choose 100, 105 or 110 percent")
    n = len(mouth)
    valid = np.isfinite(mouth)
    if valid.sum()<75:
        raise ValueError("Need three seconds or more of a single visible speaker")
    low,high = np.percentile(mouth[valid],[15,90])
    if high-low < .012:
        raise ValueError("Not enough lip motion")
    opening = np.clip((mouth-low)/(high-low),0,1)
    # Split only at sustained quiet. Keep 40 ms of padding at both ends.
    # Find quiet seams with 10 ms precision so short word gaps survive
    # rounding to video frames. Keep at least 20 ms either side of each seam.
    pcm = np.pad(samples[:n*1920],(0,max(0,n*1920-len(samples))))
    levels = np.sqrt(np.mean(pcm.reshape(-1,480)**2,axis=1))
    floor = min(.008, np.percentile(levels,95)*.045)
    quiet = speech < .075
    edges = np.flatnonzero(np.diff(np.r_[False,levels<floor,False].astype(int)))
    cuts = [0]
    for i,j in edges.reshape(-1,2):
        if j-i>=12 and i and j<n*4:
            cut = round((i+j)/8)
            if cut-cuts[-1]>=12 and n-cut>=12:
                cuts.append(cut)
    cuts.append(n)
    out = samples.copy()
    edits,report = [],[]
    for left,right in zip(cuts,cuts[1:]):
        left,right = int(left),int(right)
        active = np.flatnonzero(~quiet[left:right])+left
        if not len(active):
            continue
        first,last = int(active[0]),int(active[-1])+1
        a,b = max(left,first-1),min(right,last+1)
        row = dict(line=len(report)+1,startMs=first*40,endMs=last*40,
                   speedPercent=100,shiftMs=0,reason="fits")
        report.append(row)
        if valid[first:last].mean()<.8 or last-first<10:
            row["reason"]="limited visibility"
            continue
        # Search existing pause space before considering acceleration.
        lo = max(left+first-a,first-max_frames)
        hi = min(right-(b-last),last+max_frames)
        starts = [e for _,e in pauses if abs(e-first)<=max_frames+2]
        ends = [s for s,e in pauses if abs(s-last)<=max_frames+2 or
                (first<s<last<=e and last-s <= (last-first)*.35)]
        if starts:
            lo = max(lo,min(starts,key=lambda v:abs(v-first))-2)
        if ends:
            boundary = min(ends,key=lambda v:abs(v-last))+2
            # Borrow up to 280 ms of a trailing gap if the mouth stays open.
            while boundary < min(hi,last,min(ends,key=lambda v:abs(v-last))+9):
                if not opening[boundary] >= .35:
                    break
                boundary += 1
            hi = min(hi,boundary)
        if hi<=lo or hi-lo<(last-first)*.65:
            row["reason"]="uncertain source window"
            continue
        speed = phrase_rate(last-first,hi-lo,limit)
        span = (last-first)*100/speed
        row.update(windowStartMs=lo*40,windowEndMs=hi*40)
        if speed>100:
            row["reason"]="too long at normal speed"
        if span>hi-lo+1:
            row["review"]="exceeds window at speed cap"
        # A line with no quiet splice boundary must not lose consonants.
        if (a==left and (left==0 or levels[left*4:left*4+2].max()>floor)) or (
            b==right and (right==n or levels[right*4-2:right*4].max()>floor)):
            row["reason"]="protected edge"
            continue
        earliest = lo
        latest = min(right-math.ceil(span)-(b-last),max(lo,hi-math.ceil(span)),first+max_frames)
        if latest<earliest:
            row["reason"]="protected edge"
            continue
        dest = min(max(first,earliest),latest)
        if speed==100 and dest!=first:
            # Improve pause placement without speeding up speech that already fits.
            def placement(t):
                active_voice = np.zeros(right-left)
                active_voice[t-left:t-left+last-first] = speech[first:last]
                return np.nanmean((opening[left:right]-active_voice)**2)+.0015*abs(t-first)
            best = min(range(earliest,latest+1),key=placement)
            if placement(best)+.003 < placement(dest):
                dest=best
        start = dest-(first-a)
        if speed==100 and dest!=first:
            row["reason"]="pause adjustment"
        if speed==100 and start==a:
            continue
        clip = samples[a*1920:b*1920].copy()
        if speed>100:
            np.pad(clip,(0,12000)).tofile(folder/"phrase.raw")
            raw,_ = ff(["-f","f32le","-ar","48000","-ac","1","-i","phrase.raw",
                        "-af",f"atempo={speed/100}","-f","f32le","-"],folder)
            clip = np.frombuffer(raw,np.float32)[:math.ceil(len(clip)*100/speed)].copy()
        # Fine alignment inside the free space. Score both motion and speech onsets
        # using the actual pitch-preserving audio, without raising the chosen rate.
        room = min(right*1920, len(samples))-len(clip)
        original_pos = a*1920
        preferred = start*1920
        if room < left*1920 or len(clip)<288:
            row.update(reason="protected boundary")
            continue
        preferred = min(room,preferred)
        if speed>100 and abs(clip[-144:]).max()>.025:
            row.update(reason="protected consonant",review="Inspect end of phrase")
            continue
        pos = preferred
        if valid[first:last].mean()>=.95 and 12<=last-first<=300:
            low = max(left*1920,preferred-5760,original_pos-max_frames*1920)
            high = min(room,preferred+5760,original_pos+max_frames*1920)
            # Keep a fitted phrase inside its source speech window.
            low = max(low,(lo-(first-a))*1920)
            high = min(high,max(preferred,(hi+b-last+1)*1920-len(clip)))
            l,r = max(left,a-10),min(right,b+10)
            visible = opening[l:r]
            def detail(z):
                return z-np.convolve(z,np.ones(min(17,len(z)))/min(17,len(z)),mode="same")
            target = detail(np.interp(np.arange(l,r),np.flatnonzero(valid),opening[valid]))
            target_norm = np.linalg.norm(target)
            def loss(at):
                buf = np.zeros((r-l)*1920,np.float32)
                offset = at-l*1920
                buf[offset:offset+len(clip)] = clip
                energy = np.mean(buf.reshape(-1,1920)**2,axis=1)**.25
                energy = np.clip(energy/max(.001,np.percentile(energy,95)),0,1)
                pulse = detail(energy)
                similarity = (pulse@target)/(np.linalg.norm(pulse)*target_norm+1e-7)
                return (np.nanmean((visible-energy)**2)+.65*np.mean((pulse-target)**2)
                        -.24*similarity+.006*abs(at-preferred)/1920), similarity
            positions = [preferred]+list(range(low,high+1,480))
            best = min(positions,key=lambda t:loss(t)[0])
            score,correlation = loss(best)
            baseline,initial = loss(preferred)
            if score+.01<baseline and correlation>.2 and correlation>initial+.06:
                pos=best
                row["reason"]="motion adjustment" if speed==100 else row["reason"]
                row["onsetBefore"]=round(float(initial),3)
                row["onsetAfter"]=round(float(correlation),3)
        if pos==original_pos and speed==100:
            row["reason"]="fits"
            continue
        # Smooth just the quiet splice edges, never overlap syllables.
        if np.max(np.abs(clip[:96]))>.025 or np.max(np.abs(clip[-96:]))>.025:
            row.update(reason="protected boundary")
            continue
        clip[:144] *= np.linspace(0,1,144)
        clip[-144:] *= np.linspace(1,0,144)
        if (pos<original_pos and np.max(np.abs(samples[pos:original_pos]),initial=0)>.025) or (
                pos+len(clip)>b*1920 and np.max(np.abs(samples[b*1920:pos+len(clip)]),initial=0)>.025):
            row.update(reason="protected neighboring speech")
            continue
        out[a*1920:b*1920] = 0
        out[pos:pos+len(clip)] = clip
        row.update(shiftMs=round((pos-original_pos)/48),speedPercent=speed)
        edits.append(row)
    return out,edits,opening,report


def align_dub(a,folder,stem_only=False):
    video,stem = local(a["file"]),local(a["voiceFile"])
    info = probe(video)
    start = a.get("start",0)
    length = min(info["duration"]-start,a.get("duration",180))
    if not info["video"] or not probe(stem)["audio"] or length<4:
        raise ValueError("Select a video and timed dialogue stem with at least four seconds")
    if info["duration"]-start>180 and "duration" not in a:
        raise ValueError("For long videos select up to 180 seconds per pass")
    if not stem_only and probe(stem)["duration"] < start+length-.5:
        raise ValueError("The timed dub must cover the selected range")
    dest = Path(a.get("folder",str(Path(video).parent)))
    if not dest.is_absolute() or str(dest).startswith(("//","\\\\")):
        raise ValueError("Choose a local output folder")
    dest.mkdir(parents=True,exist_ok=True)
    inputs = ["-ss",str(start),"-protocol_whitelist","file","-i",video,"-t",str(length)]
    # Stream frames instead of buffering an uncompressed full-length movie.
    width = min(640,info["width"],round(960*info["width"]/info["height"]))
    height = round(width*info["height"]/info["width"])
    mouth = []
    with subprocess.Popen([FFMPEG,"-nostdin","-loglevel","error",*inputs,"-an","-vf",
            f"fps=25:start_time=0,scale={width}:{height}","-pix_fmt","bgr24","-f","rawvideo","-"],
            stdout=subprocess.PIPE,creationflags=CREATE) as proc:
        try:
            while True:
                raw = proc.stdout.read(width*height*3)
                if not raw:
                    break
                img = np.frombuffer(raw,np.uint8).reshape(height,width,3)
                mouth.append(aperture(landmarks(img),img))
        finally:
            proc.stdout.close()
        if proc.wait():
            raise ValueError("Could not read video")
    raw,_ = ff(["-ss",str(start),"-protocol_whitelist","file","-i",stem,"-t",str(length),
                "-vn","-ac","1","-ar","48000","-f","f32le","-"])
    voice = np.frombuffer(raw,np.float32)
    voice = np.pad(voice,(0,max(0,round(length*48000)-len(voice))))
    n = len(mouth)
    if stem_only:
        visible = np.array(mouth)
        good = np.isfinite(visible)
        if (good.sum()<75 or np.percentile(visible[good],90)-np.percentile(visible[good],15)<.012
                or np.max(np.abs(voice))<.001):
            return voice, [], "Insufficient visible speech"
    before = speech_curve(voice,n)
    limit = a.get("maxSpeedPercent",110)
    pauses = source_pauses(video,start,length) if info["audio"] else []
    revised,edits,opening,report = gentle_sync(np.asarray(mouth),before,voice,
                                        a.get("maxShiftMs",320)//40,limit,folder,pauses)
    valid = np.isfinite(opening)
    def score(curve):
        if curve[valid].std()<.02:
            raise ValueError("No clear speech variation")
        return round(float(np.corrcoef(opening[valid],curve[valid])[0,1]),4)
    prior,post = score(before),score(speech_curve(revised,n))
    if stem_only:
        if post < prior-.01:
            return voice, [], "Retained original timing because the fit declined"
        return revised,report,None
    name = "DHVANI-aligned-"+uuid.uuid4().hex[:8]
    wav = dest/(name+".wav")
    mp4 = dest/(name+".mp4")
    revised.astype(np.float32).tofile(folder/"dub.raw")
    ff(["-f","f32le","-ar","48000","-ac","1","-i","dub.raw","-c:a","pcm_s24le",str(wav)],folder)
    # Keep the exact original frames for full-length MP4-compatible sources.
    picture = ["-c:v","libx264","-preset","veryfast","-crf","17","-pix_fmt","yuv420p"]
    if start == 0 and length == info["duration"] and info["video"] in ("h264","hevc"):
        picture = ["-c:v","copy"]
    ff([*inputs[:-2],"-i",str(wav),*inputs[-2:],"-map","0:v:0","-map","1:a:0",
        *picture,
        "-c:a","aac","-b:a","192k","-movflags","+faststart",str(mp4)],folder)
    return dict(path=str(mp4),voicePath=str(wav),frameCount=n,singleFaceFrames=int(valid.sum()),
                mouthEnergyCorrelationBefore=prior,mouthEnergyCorrelationAfter=post,
                maxShiftMs=max([0]+[abs(e["shiftMs"]) for e in edits]),adjustedAnchors=len(edits),
                dialogues=report,maxSpeedPercent=limit,peakSpeedPercent=max([100]+[e["speedPercent"] for e in edits]),edits=edits,
                note="Dialogue-only mix. Correlation is a fitting metric, not verification of phonemes.",
                qa=scan(str(mp4)))


def aperture(found,img):
    if len(found)!=1:
        return np.nan
    points = found[0]
    def distance(i,j):
        return math.hypot((points[i].x-points[j].x)*img.shape[1],(points[i].y-points[j].y)*img.shape[0])
    return distance(13,14)/max(distance(33,263),1)



def lip_sync(a, folder):
    """Estimate delay from visible mouth opening and speech energy, not stream duration."""
    name = local(a["file"])
    info = probe(name)
    start = a.get("start",0)
    length = min(a.get("duration",12),info["duration"]-start)
    if not info["audio"] or not info["video"] or length < 4:
        raise ValueError("Choose at least four seconds with video and speech")
    fps = 25
    # Keep the two stream clocks together, including initial audio delay.
    ff(["-ss",str(start),"-protocol_whitelist","file","-i",name,
        "-map","0:v:0","-t",str(length),"-vf","fps=25:start_time=0,scale=640:-2",
        "-c:v","mjpeg","-q:v","3","pictures.avi",
        "-map","0:a:0","-t",str(length),"-af","aresample=16000:async=1:first_pts=0,highpass=f=120,lowpass=f=3500",
        "-ac","1","-ar","16000","-f","f32le","voice.raw"],folder)
    pcm = np.fromfile(folder/"voice.raw",np.float32)
    energy = np.sqrt(np.mean(pcm[:len(pcm)//640*640].reshape(-1,640)**2,axis=1))
    cap = cv2.VideoCapture(str(folder/"pictures.avi"))
    mouth = []
    ambiguous = 0
    while True:
        ok,img = cap.read()
        if not ok:
            break
        found = landmarks(img)
        ambiguous += int(len(found)>1)
        mouth.append(aperture(found,img))
    cap.release()
    n = min(len(energy),len(mouth))
    x = np.array(mouth[:n])
    valid = np.isfinite(x)
    out = dict(start=start,frameCount=n,singleFaceFrames=int(valid.sum()),multipleFaces=ambiguous,
               stateEstimate="inconclusive",audioDelayMs=None)
    if not n or valid.mean()<.8 or ambiguous>n*.05:
        return dict(out,reason="Need a continuous view of one speaker")
    if np.std(x[valid])<.006 or np.max(energy)<.002:
        return dict(out,reason="Insufficient mouth motion or audio")
    y = np.log(energy[:n]+max(.0001,np.percentile(energy,90)*.08))
    if np.std(y)<.12:
        return dict(out,reason="Insufficient variation in speech")
    # Suppress slow changes from pauses, lighting and head pose. Compare syllabic
    # variation on both signals with the same centred filter to avoid phase delay.
    def detrend(values):
        return values - np.convolve(values, np.ones(17)/17, mode="same")
    x = detrend(np.interp(np.arange(n),np.flatnonzero(valid),x[valid]))
    y = detrend(np.sqrt(energy[:n]))
    # Compare the same picture samples at every lag. Positive means audio follows picture.
    radius = min(20,n//6)
    def estimate(indices):
        ix = indices[valid[indices]]
        if len(ix)<20 or x[ix].std()<.003:
            return None
        scores = []
        for shift in range(-radius,radius+1):
            part = y[ix+shift]
            scores.append(np.corrcoef(x[ix],part)[0,1] if part.std()>.001 else 0)
        best = int(np.argmax(scores))
        margin = scores[best]-max(s for j,s in enumerate(scores) if abs(j-best)>3)
        return best-radius,round(float(scores[best]),3),round(float(margin),3)
    indices = np.arange(radius,n-radius)
    peak = estimate(indices)
    if not peak:
        return dict(out,reason="No stable motion")
    lag,score,margin = peak
    votes = [estimate(i) for i in np.array_split(indices,3)]
    out.update(correlation=score,margin=margin,windowDelaysMs=[v[0]*40 if v else None for v in votes])
    if abs(lag)==radius or score<.3 or margin<.075 or sum(bool(v and v[1]>.25 and abs(v[0]-lag)<=2) for v in votes)<2:
        return dict(out,reason="Weak or inconsistent speech/motion match. Review manually.")
    return dict(out,stateEstimate="review" if abs(lag)>2 else "near",audioDelayMs=lag*40,
                note="40 ms steps. Positive means audio late. Estimate only, not phoneme verification.")



def frames(a):
    name = local(a["file"])
    result = []
    for t in a["times"]:
        raw = frame(name, t)
        people = faces(cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR))
        lines = [l for l in a.get("lines",[]) if l["start"] <= t < l["end"]]
        result.append(dict(info=dict(seconds=t, facesXYWH=people, transcript=lines),
                           jpeg=base64.b64encode(raw).decode()))
    return dict(frames=result, detector="MediaPipe" if hasattr(landmarks,"model") else "Haar fallback", warning=getattr(landmarks,"warning",None))


def scan(name):
    meta = probe(name)
    if not meta["video"]:
        raise ValueError("A video track is required")
    args = ["-protocol_whitelist","file","-i",name,"-vf",
            "scale=480:-2,blackdetect=d=0.3:pix_th=0.08,freezedetect=n=-50dB:d=1.5,"
            "select='gt(scene,0.32)',showinfo"]
    if meta["audio"]:
        args += ["-af","silencedetect=n=-45dB:d=1.5,ebur128=peak=true:framelog=verbose,astats=metadata=0:measure_perchannel=none:measure_overall=Peak_level"]
    _, log = ff(args+["-f","null","-"])
    flags = []
    result = dict(media=meta, review=flags)
    for key, pattern in {
        "cuts":r"pts_time:\s*([\d.]+)", "black":r"black_start:([\d.]+)",
        "freeze":r"freeze_start: ([\d.]+)", "silence":r"silence_start: ([\d.]+)"
    }.items():
        times = re.findall(pattern, log)
        result[key+"Seconds"] = [float(x) for x in times[:300]]
        if times and key != "cuts":
            flags.append(f"{len(times)} {key} intervals")
    if not meta["audio"]:
        flags.append("No audio")
    for field in ("durationDeltaSec","start_timeDeltaSec"):
        if abs(meta.get(field,0)) > .1:
            flags.append("A/V "+field+" exceeds 100ms")
    for key, pattern in {"lufs":r"I:\s+(-?[\d.]+) LUFS", "truePeakDb":r"Peak:\s+(-?[\d.]+) dBFS",
                         "samplePeakDb":r"Peak level dB: (-?[\d.]+)"}.items():
        vals = re.findall(pattern, log)
        if vals:
            result[key] = float(vals[-1])
    if result.get("truePeakDb",-100) >= 0 or result.get("samplePeakDb",-100) >= -.01:
        flags.append("Possible audio clipping")
    if meta["audio"] and result.get("lufs",-100) < -50:
        flags.append("Very quiet or silent audio")
    return result


def stamp(t):
    cs = round(t*100)
    return f"{cs//360000}:{cs//6000%60:02}:{cs//100%60:02}.{cs%100:02}"


def layout(a, name, meta, folder):
    """Shape the requested script, wrap to safe width, avoid sampled faces and simultaneous titles."""
    import uharfbuzz as hb
    from fontTools.ttLib import TTFont
    family = a.get("font","Nirmala UI")
    root = Path(os.getenv("WINDIR","C:/Windows"))/"Fonts"
    font = None
    for path in sorted(root.glob("*"), key=lambda p:p.name.lower()!="nirmala.ttc"):
        if path.suffix.lower() not in (".ttf",".ttc",".otf"):
            continue
        try:
            tt = TTFont(path,fontNumber=0,lazy=True)
            names = tt["name"]
            match = names.getDebugName(1) == family and names.getDebugName(2) in ("Regular","Normal","Book")
            tt.close()
            if match:
                font = hb.Font(hb.Face(path.read_bytes()))
                break
        except Exception:
            continue
    if font is None:
        raise ValueError(f"Regular font not found: {family}. Try Nirmala UI.")
    w,h = meta["width"],meta["height"]
    margin = a.get("safeMargin",.07)
    report, placed = [], []
    header = f"""[Script Info]
PlayResX: {w}
PlayResY: {h}
WrapStyle: 2
ScaledBorderAndShadow: yes
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Main,{family},40,&H00FFFFFF,&H00FFFFFF,&H00101010,&H80000000,0,0,0,0,100,100,0,0,1,{max(1,h/360):.2f},1,5,0,0,0,1
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    events = []
    cap = cv2.VideoCapture(name)
    for i,c in enumerate(sorted(a["captions"],key=lambda x:x["start"]),1):
        s,e = c["start"],c["end"]
        if e <= s or e > meta["duration"]+.05 or not c["text"].strip():
            raise ValueError(f"Invalid cue {i} at {s}-{e}")
        words = c["text"].translate(str.maketrans({"\\":"＼","{":"｛","}":"｝"})).split()
        size = round(min(h*.065,w*.082)*(1.35 if c.get("title") else 1))
        widths = []
        for word in words:
            buf = hb.Buffer()
            buf.add_str(word)
            buf.guess_segment_properties()
            hb.shape(font,buf)
            if any(g.codepoint==0 for g in buf.glyph_infos):
                report.append(f"Cue {i}: missing glyph in {family}, check fallback")
            widths.append(sum(g.x_advance for g in buf.glyph_positions)/font.face.upem)
        limit = w*(1-2*margin)
        size = min(size,int(limit/max(.1,max(widths))))
        if size < 8:
            raise ValueError(f"Cue {i} too wide, shorten or split it")
        lengths = [0]
        breaks = set()
        for j,width in enumerate(widths):
            if lengths[-1] + width*size > limit:
                lengths.append(0)
                breaks.add(j)
            lengths[-1] += (width+.3)*size
        half = len(lengths)*size*.62/h
        if half > .5-margin:
            raise ValueError(f"Cue {i} too tall, split it")
        if len(lengths)>2 or size<h*.035:
            report.append(f"Cue {i}: review readability")
        boxes, edges = [], []
        for fraction in (.2,.5,.8):
            cap.set(cv2.CAP_PROP_POS_MSEC,1000*(s+(e-s)*fraction))
            ok,img = cap.read()
            if ok:
                boxes.extend(faces(img))
                small = cv2.resize(img,(480,round(480*h/w)))
                edges.append(cv2.Canny(small,70,150))
            else:
                report.append(f"Cue {i}: face sampling incomplete")
        active = [p for p in placed if p["end"]>s]
        if any(not p["title"] for p in active) and not c.get("title"):
            report.append(f"Cue {i}: overlapping caption times")
        positions = dict(bottom=1-margin-half,top=margin+half,middle=.5)
        def density(y):
            radius = min(.49,max(lengths)/2/w)
            return max((np.mean(edge[int((y-half)*len(edge)):math.ceil((y+half)*len(edge)),
                                     int((.5-radius)*480):math.ceil((.5+radius)*480)])/255
                        for edge in edges),default=0)
        def penalty(y):
            return sum(10 for p in active if abs(y-p["y"])<half+p["half"])+sum(
                1 for x,b,bw,bh in boxes if b<y+half and b+bh>y-half and abs(x+bw/2-.5)<bw/2+max(lengths)/2/w)
        pos = c.get("position","auto")
        if pos=="auto":
            # Prefer conventional baselines but move away from existing lettering.
            for j in range(1,10):
                positions[f"band{j}"] = margin+half+j*(1-2*margin-2*half)/10
            pos = min(positions,key=lambda k:penalty(positions[k])+density(positions[k])
                      + (0 if k=="bottom" else .006 if k=="top" else .012))
        if density(positions[pos])>.065:
            report.append(f"Cue {i}: busy background, inspect existing lettering at {s}s")
        y = positions[pos]
        if penalty(y):
            report.append(f"Cue {i}: possible face/text collision at {s}s")
        placed.append(dict(start=s,end=e,y=y,half=half,title=c.get("title",False),position=pos))
        times = c.get("wordStarts")
        if times is not None and (len(times)!=len(words) or abs(times[0]-s)>.01 or
                any(b<=a for a,b in zip(times,times[1:]+[e]))):
            raise ValueError(f"Invalid wordStarts on cue {i}")
        animate = a.get("highlight") and not c.get("title")
        if not times:
            times = [s+(e-s)*j/len(words) for j in range(len(words))]
        for k in range(len(words) if animate else 1):
            line = "".join((r"\N" if j in breaks else " " if j else "")+
                (r"{\c&H40EFFF&}"+word+r"{\c&HFFFFFF&}" if animate and k==j else word)
                for j,word in enumerate(words))
            start,end = (times[k],(times+[e])[k+1]) if animate else (s,e)
            events.append(f"Dialogue: 0,{stamp(start)},{stamp(end)},Main,,0,0,0,,"
                          f"{{\\pos({w//2},{round(h*y)})\\fs{size}}}{line}")
    cap.release()
    (folder/"titles.ass").write_text(header+"\n".join(events),encoding="utf8")
    return dict(layoutWarnings=list(dict.fromkeys(report))[:100],positions=[p["position"] for p in placed[:200]])


def curve(clip,key,default,fps,duration):
    points = {0: clip.get(key,default)}
    for k in clip.get("keys",[]):
        if k["at"]>duration:
            raise ValueError("Key beyond clip end")
        if key in k:
            points[round(k["at"]*fps)] = k[key]
    keys = sorted(points)
    expr = str(points[keys[-1]])
    for left,right in reversed(list(zip(keys,keys[1:]))):
        expr = f"if(lt(on,{right}),{points[left]}+({points[right]}-{points[left]})*(on-{left})/{right-left},{expr})"
    return expr


def build(a, folder):
    source = probe(a["clips"][0]["file"])
    if not source["width"]:
        raise ValueError("First clip must have video")
    w,h = {"youtube":(1920,1080),"reels":(1080,1920),"square":(1080,1080),
           "source":(source["width"],source["height"])}[a.get("preset","source")]
    if ("width" in a) != ("height" in a):
        raise ValueError("Set both width and height")
    w,h = a.get("width",w),a.get("height",h)
    ratio = min(1,854/max(w,h)) if a.get("preview") else 1
    w,h = [max(2,round(n*ratio/2)*2) for n in (w,h)]
    fps = a.get("fps",30)
    args, graph = [], []
    def add(name,loop=False):
        idx = args.count("-i")
        if loop:
            args.extend(["-stream_loop","-1"])
        args.extend(["-protocol_whitelist","file","-i",local(name)])
        return idx
    def chain(src,filters,dst):
        graph.append(src+filters+"["+dst+"]")
        return "["+dst+"]"
    stereo = "aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo"
    total = prev = 0
    for i,c in enumerate(a["clips"]):
        info = probe(c["file"])
        idx = add(c["file"])
        start, end, speed = c.get("from",0), c.get("to",info["duration"]), c.get("speed",1)
        if not info["video"] or end>info["duration"]+.05 or end-start<speed/fps:
            raise ValueError(f"Invalid video range for clip {i+1}")
        duration = round((end-start)*fps/speed)/fps
        timing = f"trim=start={start}:end={end},setpts=(PTS-STARTPTS)/{speed},fps={fps}"
        # Preserve the whole source for animated reframing, then crop the target aspect.
        x,y,z = [curve(c,k,v,fps,duration) for k,v in (("x",.5),("y",.5),("zoom",1))]
        iw,ih = info["width"],info["height"]
        if "crop" in c:
            crop = c["crop"]
            if crop["x"]+crop["width"]>1 or crop["y"]+crop["height"]>1:
                raise ValueError("Crop outside source")
            left,top = int(iw*crop["x"]),int(ih*crop["y"])
            iw,ih = int(iw*crop["width"])//2*2,int(ih*crop["height"])//2*2
            if min(iw,ih)<2:
                raise ValueError("Crop too small")
            timing += f",crop={iw}:{ih}:{left}:{top}"
        scale = max(w/iw,h/ih)
        sw,sh = [math.ceil(n*scale/2)*2 for n in (iw,ih)]
        if sw*sh>40000000:
            raise ValueError("Excessive crop scale")
        picture = f"{timing},scale={sw}:{sh},setsar=1,format=yuv420p"
        # zoompan preserves the input aspect. Include the crop offset in the pan.
        picture += (f",zoompan=z='{z}':x='(iw-iw/zoom)*({x})':y='(ih-ih/zoom)*({y})'"
                    f":d=1:s={sw}x{sh}:fps={fps},crop={w}:{h}:"
                    f"'{x.replace('on','n')}*(iw-ow)':'{y.replace('on','n')}*(ih-oh)',"
                    f"tpad=stop_mode=clone:stop_duration=0.2,trim=duration={duration},settb=AVTB")
        vi = chain(f"[{idx}:v]",picture,f"v{i}")
        if info["audio"] and not c.get("mute") and not a.get("voiceFile"):
            # Even at 1x, atempo's overlap processing moves individual syllables.
            tempo = "" if speed == 1 else f"atempo={math.sqrt(speed)},atempo={math.sqrt(speed)},"
            ai = chain(f"[{idx}:a]",f"atrim=start={start}:end={end},asetpts=PTS-STARTPTS,{stereo},"
                       f"{tempo}volume={c.get('gainDb',0)}dB,"
                       f"apad,atrim=duration={duration}",f"a{i}")
        else:
            ai = chain("",f"anullsrc=r=48000:cl=stereo,atrim=duration={duration},{stereo}",f"a{i}")
        overlap = 0
        if c.get("transition"):
            overlap = round(c.get("overlap",.4)*fps)/fps
            if not i or not 0<overlap<min(prev,duration):
                raise ValueError("Transition must fit both adjacent clips")
            video = chain(video+vi,f"xfade=transition={c['transition']}:duration={overlap}:offset={total-overlap}",f"cut{i}")
            audio = chain(audio+ai,f"acrossfade=d={overlap}",f"mix{i}")
        elif i:
            video = chain(video+vi,"concat=n=2:v=1:a=0,settb=AVTB",f"cut{i}")
            audio = chain(audio+ai,"concat=n=2:v=0:a=1",f"mix{i}")
        else:
            video,audio = vi,ai
        total += duration-overlap
        prev = duration-overlap
    total = round(total,6)
    for i,l in enumerate(a.get("layers",[])):
        idx = add(l["file"])
        t,offset = l["start"],l.get("from",0)
        length = min(total-t,l.get("duration",total))
        meta = probe(l["file"])
        if not meta["width"] or length<=0 or (meta["duration"] and offset>=meta["duration"]):
            raise ValueError("Invalid overlay")
        width = max(2,round(w*l["width"]/2)*2)
        layer = chain(f"[{idx}:v]",f"trim=start={offset}:duration={length},setpts=PTS-STARTPTS+{t}/TB,"
                      f"scale={width}:-2,format=rgba,colorchannelmixer=aa={l.get('opacity',1)}",f"layer{i}")
        repeat = 0 if meta["duration"] else 1
        video = chain(video+layer,f"overlay=x=(W-w)*{l['x']}:y=(H-h)*{l['y']}:repeatlast={repeat}:"
                      f"enable='between(t,{t},{t+length})'",f"ov{i}")
    if a.get("voiceFile"):
        voice_duration = probe(a["voiceFile"])["duration"]
        if not a.get("allowVoiceTrim") and abs(voice_duration-total)>.1:
            raise ValueError(f"Voice stem is {voice_duration}s, timeline {total}s. Align or set allowVoiceTrim.")
        graph.append(audio+"anullsink")
        idx = add(a["voiceFile"])
        audio = chain(f"[{idx}:a]",f"{stereo},apad,atrim=duration={total}","voice")
    shift = a.get("dialogueShiftMs",0)
    if shift:
        move = f"adelay={shift}:all=1" if shift>0 else f"atrim=start={-shift/1000},asetpts=PTS-STARTPTS"
        audio = chain(audio,f"{move},apad,atrim=duration={total}","retimed")
    if a.get("denoise"):
        audio = chain(audio,"highpass=f=70,afftdn=nr=10","clean")
    beds = []
    for i,m in enumerate(a.get("music",[])):
        idx = add(m["file"],m.get("loop",False))
        t = m["start"]
        length = min(total-t,m.get("duration",total))
        if length<=0 or m.get("from",0)>=probe(m["file"])["duration"]:
            raise ValueError("Music outside timeline")
        fade = min(m.get("fade",.3),length/2)
        filters = (f"atrim=start={m.get('from',0)}:duration={length},asetpts=PTS-STARTPTS,{stereo},"
                   f"volume={m.get('gainDb',-16)}dB,apad,atrim=duration={length}")
        if fade:
            filters += f",afade=t=in:d={fade},afade=t=out:st={length-fade}:d={fade}"
        beds.append(chain(f"[{idx}:a]",filters+f",adelay={round(t*1000)}:all=1,apad,atrim=duration={total}",f"bg{i}"))
    if beds:
        bed = chain("".join(beds),f"amix=inputs={len(beds)}:normalize=0","bed")
        if a.get("duck",True):
            graph.append(audio+"asplit=2[dialogue][control]")
            bed = chain(bed+"[control]","sidechaincompress=threshold=0.03:ratio=6:attack=12:release=380","under")
            audio = "[dialogue]"
        audio = chain(audio+bed,"amix=inputs=2:normalize=0:duration=first","sum")
    # Below the 3-second loudnorm window, one transient can cap the gain
    # of the entire clip. Limit just those peaks at 192 kHz before resampling.
    target = a.get("lufs",-16)
    normalize = f"loudnorm=I={target}:TP=-1.8:LRA=11"
    if total < 3:
        ceiling = 10 ** (-1.8 / 20)
        normalize = (f"loudnorm=I={target}:TP=0:LRA=11,aresample=192000,"
                     f"alimiter=limit={ceiling}:attack=5:release=80:level=0:latency=1")
    audio = chain(audio, f"{normalize},aresample=48000,apad,atrim=duration={total}", "out")
    (folder/"filters.txt").write_text(";\n".join(graph))
    return args+["-filter_complex_script","filters.txt","-map",video,"-map",audio,"-t",str(total)],total


def render(a,folder):
    auto = None
    original_plan = a
    if a.get("voiceFile") and a.get("autoDialogue",True) and not a.get("dialogueShiftMs"):
        first = a["clips"][0]
        picture = first["file"]
        if len(a["clips"])>1 or first.get("from",0) or first.get("speed",1)!=1 or first.get("to"):
            plan,seconds = build(dict(a,voiceFile=None,music=[],denoise=False),folder)
            picture = str(folder/"timeline.mp4")
            ff(plan+["-c:v","libx264","-preset","ultrafast","-crf","20","-c:a","aac",picture],folder)
        wav = folder/"auto-dialogue.wav"
        try:
            auto = auto_dialogue(dict(a,file=picture),folder,wav)
            if auto["adjusted"]:
                a = dict(a,voiceFile=str(wav))
        except (ImportError,ValueError,RuntimeError,OSError) as exc:
            auto = dict(state="skipped",reason=str(exc)[-240:])
    args,duration = build(a,folder)
    dest = Path(a.get("folder",str(Path(a["clips"][0]["file"]).parent)))
    if not dest.is_absolute() or str(dest).startswith(("//","\\\\")):
        raise ValueError("Choose a local absolute folder")
    dest.mkdir(parents=True,exist_ok=True)
    stem = a.get("name","DHVANI")+("-preview" if a.get("preview") else "")+"-"+uuid.uuid4().hex[:10]
    output = dest/(stem+".mp4")
    plan = dest/(stem+".json")
    opts = ["-c:v","libx265" if a.get("codec")=="hevc" else "libx264",
            "-preset","veryfast" if a.get("preview") else "medium","-pix_fmt","yuv420p","-movflags","+faststart"]
    if a.get("codec")=="hevc":
        opts += ["-tag:v","hvc1"]
    opts += ["-b:v",str(a["bitrateKbps"])+"k"] if a.get("bitrateKbps") else ["-crf","24" if a.get("preview") else "18"]
    details = {}
    sound = ["-c:a","aac","-b:a","192k"]
    if a.get("captions"):
        intermediate = str(folder/"base.mp4")
        ff(args+["-c:v","libx264","-preset","veryfast","-crf","12",*sound,intermediate],folder)
        details = layout(a,intermediate,probe(intermediate),folder)
        args = ["-i",intermediate,"-vf","ass=titles.ass:shaping=complex"]
        sound = ["-c:a","copy"]
    ff(args+opts+sound+[str(output)],folder)
    saved = {k:v for k,v in original_plan.items() if k not in ("projectId","language")}
    with plan.open("x",encoding="utf8") as f:
        json.dump(saved,f,ensure_ascii=False,indent=2)
    qa = scan(str(output))
    if abs(qa["media"]["duration"]-duration)>.1:
        qa["review"].append("Unexpected duration")
    if "lufs" in qa and abs(qa["lufs"]-a.get("lufs",-16))>1:
        qa["review"].append("Loudness differs from requested target by more than 1 LU")
    if details.get("layoutWarnings"):
        qa["review"].extend(details["layoutWarnings"])
    return dict(path=str(output),plan=str(plan),expectedSeconds=duration,qa=qa,autoDialogue=auto,**details)


def auto_dialogue(a,folder,output):
    """Bounded-memory alignment for long exports. Protect phrases crossing block edges."""
    info,voice = probe(a["file"]),probe(a["voiceFile"])
    duration = voice["duration"]
    if not duration or not info["video"] or not voice["audio"]:
        raise ValueError("Missing picture or dialogue")
    rows,skipped = [],[]
    limit = a.get("maxSpeedPercent",110)
    raw = folder/"aligned.f32"
    with raw.open("wb") as stream:
        # Multiples of 40 ms preserve the speech and video analysis grid.
        for start in range(0,math.ceil(duration),60):
            span = min(60,duration-start)
            count = round(span*48000)
            if span<4 or start+span>info["duration"]+.1:
                # Keep unmatched tails and avoid cutting off the last syllable.
                available = math.floor((info["duration"]-start)*25)/25
            else:
                available = span
            block = min(span,available)
            if block>=4:
                opts = dict(a,start=start,duration=block,folder=str(folder))
                try:
                    data,items,reason = align_dub(opts,folder,stem_only=True)
                except ValueError as exc:
                    if str(exc) not in ("No usable speech in the selected stem","No clear speech variation"):
                        raise
                    block,reason,items = 0,str(exc),[]
                if reason:
                    skipped.append(dict(start=start,reason=reason))
                for item in items:
                    for field in ("startMs","endMs","windowStartMs","windowEndMs"):
                        if field in item:
                            item[field] += start*1000
                    item["line"]=len(rows)+1
                    rows.append(item)
                if block:
                    data[:round(block*48000)].astype(np.float32).tofile(stream)
            else:
                block = 0
                skipped.append(dict(start=start,reason="Short or unmatched tail"))
            if block<span:
                tail,_ = ff(["-ss",str(start+block),"-protocol_whitelist","file","-i",a["voiceFile"],
                             "-t",str(span-block),"-vn","-ac","1","-ar","48000","-f","f32le","-"])
                missing = count-round(block*48000)
                stream.write(tail[:missing*4].ljust(missing*4,b"\0"))
    changes = [r for r in rows if r["shiftMs"] or r["speedPercent"]!=100]
    if changes:
        ff(["-f","f32le","-ar","48000","-ac","1","-i",str(raw),"-c:a","pcm_s24le",str(output)])
    return dict(state="adjusted" if changes else "unchanged",checked=len(rows),adjusted=len(changes),
                peakSpeedPercent=max([100]+[r["speedPercent"] for r in rows]),maxSpeedPercent=limit,
                reviewCount=sum("review" in r for r in rows),skipped=skipped[:20],dialogues=rows[:200])


def main(mode,a):
    with tempfile.TemporaryDirectory(prefix="dhvani-video-") as temp:
        folder = Path(temp)
        if mode=="selftest":
            import uharfbuzz
            from fontTools.ttLib import TTFont
            media = probe(a["file"])
            picture = cv2.imdecode(np.frombuffer(frame(a["file"], 0), np.uint8), cv2.IMREAD_COLOR)
            landmarks(picture)
            audio, _ = ff(["-loglevel", "error", "-i", a["file"], "-t", "0.2", "-vn",
                           "-af", "atempo=1.1", "-f", "s16le", "-"])
            if not audio:
                raise RuntimeError("Bundled FFmpeg did not produce audio")
            return dict(ready=True, media=media)
        if mode=="auto":
            return auto_dialogue(a,folder,Path(a["voiceFile"]).parent/"auto-dialogue.wav")
        if mode=="align":
            return align_dub(a,folder)
        if mode=="lips":
            report = lip_sync(a,folder)
            if a.get("reference"):
                report["relativeTiming"] = reference_delay(a["file"],a["reference"],report["start"],
                                                            report["frameCount"]/25)
            return report
        if mode=="frames":
            return frames(a)
        if mode=="render":
            return render(a,folder)
        name = local(a["file"])
        result = scan(name)
        if a.get("captions"):
            result.update(layout(a,name,result["media"],folder))
        return result


if __name__=="__main__":
    try:
        print(json.dumps(main(sys.argv[1],json.load(sys.stdin)),ensure_ascii=False))
    except Exception as error:
        sys.exit(str(error))
