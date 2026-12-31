import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Mic, Play, Square, Upload } from 'lucide-react';
import { decodeAudioBlobUrl } from '../../services/audioService';
import { reportError } from '../../services/errorPopup';
import { clock } from './LinesView';
import { levelOf, usePlayer, Wave, type Side } from './player';

/** A sound being worked on, and what it was changed into. */
export interface Recording {
  file: File;
  result: { blob: Blob; label: string } | null;
}

/** File extension for an audio blob, from its MIME type. */
export const extensionOf = (blob: Blob) => (/webm/.test(blob.type) ? 'webm' : /mpeg|mp3/.test(blob.type) ? 'mp3' : /opus|ogg/.test(blob.type) ? 'opus' : /mp4|m4a/.test(blob.type) ? 'm4a' : 'wav');

/** The sound of a file as one channel, all of it. */
export const monoOf = async (blob: Blob): Promise<{ samples: Float32Array; rate: number }> => {
  const url = URL.createObjectURL(blob);
  try {
    const buffer = await decodeAudioBlobUrl(url);
    if (buffer.numberOfChannels === 1) return { samples: buffer.getChannelData(0), rate: buffer.sampleRate };
    const samples = new Float32Array(buffer.length);
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const channel = buffer.getChannelData(c);
      for (let i = 0; i < samples.length; i++) samples[i] += channel[i] / buffer.numberOfChannels;
    }
    return { samples, rate: buffer.sampleRate };
  } finally {
    URL.revokeObjectURL(url);
  }
};

const useSound = (blob: Blob | null) => {
  const [sound, setSound] = useState<{ blob: Blob; samples: Float32Array; rate: number } | null>(null);
  useEffect(() => {
    let gone = false;
    if (!blob) return setSound(null);
    monoOf(blob).then(
      (made) => !gone && setSound({ blob, ...made }),
      (err) => !gone && reportError(err, { title: 'This file could not be opened as sound' })
    );
    return () => {
      gone = true;
    };
  }, [blob]);
  return sound && sound.blob === blob ? sound : null;
};

/** Takes the microphone until it is stopped, or let go when this is no longer on screen. */
const useMicrophone = (onRecorded: (file: File) => void) => {
  const [seconds, setSeconds] = useState<number | null>(null);
  const now = useRef<{ recorder: MediaRecorder; stream: MediaStream; timer: number } | null>(null);
  const asked = useRef(0);
  const letGo = () => {
    asked.current++;
    const was = now.current;
    now.current = null;
    if (!was) return;
    clearInterval(was.timer);
    was.recorder.onstop = null;
    if (was.recorder.state !== 'inactive') was.recorder.stop();
    was.stream.getTracks().forEach((track) => track.stop());
  };
  useEffect(() => letGo, []);
  const start = async () => {
    const ask = ++asked.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Closed while the computer asked for the microphone.
      if (ask !== asked.current) return stream.getTracks().forEach((track) => track.stop());
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
      recorder.onstop = () => {
        const type = recorder.mimeType || chunks[0]?.type || 'audio/webm';
        letGo();
        setSeconds(null);
        const blob = new Blob(chunks, { type });
        if (blob.size > 0) onRecorded(new File([blob], `Recording ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).replace(':', '.')}.${extensionOf(blob)}`, { type }));
      };
      const began = Date.now();
      recorder.start();
      setSeconds(0);
      now.current = { recorder, stream, timer: window.setInterval(() => setSeconds((Date.now() - began) / 1000), 200) };
    } catch (err) {
      if (ask === asked.current) reportError(err, { title: 'The microphone could not be opened' });
    }
  };
  return { seconds, start: () => void start(), stop: () => now.current?.recorder.stop() };
};

const Lane: React.FC<{ title: string; name: string; side: Side | null; tone: 'before' | 'after'; heard: boolean; player: ReturnType<typeof usePlayer>; onHear: () => void }> = ({ title, name, side, tone, heard, player, onHear }) => {
  const on = heard && player.playing;
  return (
    <div className={`grid grid-cols-[30px_7.5rem_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5 rounded-[10px] bg-slate-950/60 border ${heard ? 'border-slate-700' : 'border-edge'}`}>
      <button
        type="button"
        disabled={!side}
        aria-label={`${on ? 'Stop' : 'Play'} ${title}`}
        onClick={() => {
          // The other one is playing: this one from the same moment.
          if (!heard) onHear();
          if (heard || !player.playing) player.toggle();
        }}
        className={`w-[30px] h-[30px] rounded-full grid place-items-center cursor-default disabled:opacity-40 ${on ? 'bg-indigo-500 text-white' : 'bg-slate-800 text-slate-100 hover:bg-slate-700'}`}
      >
        {on ? <Square className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current" />}
      </button>
      <span className="min-w-0 text-left">
        <span className="block text-[13px] font-semibold text-slate-100">{title}</span>
        <span className="block text-[12px] text-slate-500 truncate" title={name}>{name}</span>
      </span>
      {side ? <Wave side={side} at={player.at} seconds={player.seconds} tone={tone} onSeek={player.seek} label={`Place in ${title}`} className="h-10" /> : <Loader2 className="w-4 h-4 animate-spin text-slate-500" />}
      <span className="text-[12px] text-slate-500 tabular-nums">{side ? clock(side.samples.length / side.rate) : ''}</span>
    </div>
  );
};

/** A recording, a file, or a dub that has no synced lines: changed whole, and heard before and after. */
export const RecordingView: React.FC<{
  recording: Recording | null;
  /** Sets the sound to work on; absent for the project's own dub. */
  onFile?: (file: File | null) => void;
  /** Its length, once known. */
  onSeconds: (seconds: number | null) => void;
  onRecording: (on: boolean) => void;
  busy: string | null;
}> = ({ recording, onFile, onSeconds, onRecording, busy }) => {
  const microphone = useMicrophone((file) => onFile?.(file));
  const before = useSound(recording?.file ?? null);
  const after = useSound(recording?.result?.blob ?? null);
  const [which, setWhich] = useState<'before' | 'after'>('before');
  useEffect(() => setWhich(recording?.result ? 'after' : 'before'), [recording?.result]);
  const beforeSide = useMemo<Side | null>(() => before && { samples: before.samples, rate: before.rate, gain: 1 }, [before]);
  // As loud as each other, so the louder one doesn't seem the better one. Only heard so: the file is as it came.
  const afterSide = useMemo<Side | null>(() => {
    if (!after || !before) return null;
    const is = levelOf(after.samples);
    const gain = is > 0 ? levelOf(before.samples) / is : 1;
    return { samples: after.samples, rate: after.rate, gain: Math.max(0.1, Math.min(4, gain || 1)) };
  }, [after, before]);
  const player = usePlayer(beforeSide, afterSide, which);
  const seconds = beforeSide ? beforeSide.samples.length / beforeSide.rate : null;
  const say = useRef({ onSeconds, onRecording });
  say.current = { onSeconds, onRecording };
  useEffect(() => say.current.onSeconds(seconds), [seconds]);
  const isRecording = microphone.seconds !== null;
  useEffect(() => {
    say.current.onRecording(isRecording);
    return () => say.current.onRecording(false);
  }, [isRecording]);

  const button = 'h-9 px-4 inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950/60 hover:bg-slate-800 text-[13px] font-medium text-slate-100 cursor-default focus-within:border-indigo-500';
  return (
    <div className="h-full min-h-0 overflow-y-auto grid place-items-center p-6">
      {!recording ? (
        <div className="flex flex-col items-center gap-4 text-center">
          <h3 className="text-[16px] font-semibold text-slate-100 tabular-nums">{isRecording ? clock(microphone.seconds ?? 0) : 'Record, or choose a file'}</h3>
          <div className="flex gap-2.5">
            <button type="button" onClick={isRecording ? microphone.stop : microphone.start} className={isRecording ? `${button} border-rose-400/60 text-rose-200` : `${button} bg-indigo-600 hover:bg-indigo-500 border-transparent`}>
              {isRecording ? <Square className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-4 h-4" />}
              {isRecording ? 'Stop' : 'Record'}
            </button>
            {!isRecording && (
              <label className={button}>
                <Upload className="w-4 h-4" /> Choose a file
                <input
                  type="file"
                  accept="audio/*,video/*"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) onFile?.(file);
                  }}
                />
              </label>
            )}
          </div>
        </div>
      ) : (
        <div className="w-full max-w-[46rem] flex flex-col gap-2.5">
          <Lane title="Before" name={recording.file.name} side={beforeSide} tone="before" heard={which === 'before'} player={player} onHear={() => setWhich('before')} />
          {/* Its place is there before it is: coming in, it moved the first one up */}
          <div className={recording.result ? undefined : 'invisible'} inert={!recording.result}>
            <Lane title="After" name={recording.result?.label ?? ''} side={recording.result ? afterSide : null} tone="after" heard={which === 'after'} player={player} onHear={() => setWhich('after')} />
          </div>
          <div className="h-9 flex items-center justify-center">
            {busy ? (
              <span role="status" className="flex items-center gap-2 text-[13px] text-slate-300">
                <Loader2 className="w-4 h-4 animate-spin text-indigo-300" /> {busy}
              </span>
            ) : (
              onFile && (
                <button type="button" onClick={() => onFile(null)} className="h-8 px-3 rounded-lg text-[12.5px] text-slate-400 hover:bg-white/5 hover:text-slate-100 cursor-default">
                  Another recording
                </button>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
};
