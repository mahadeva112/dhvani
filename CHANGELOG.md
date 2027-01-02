# Changelog

All notable changes to DHVANI are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres
to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Camera files as they come

- **ProRes, DNxHR, MXF, MPEG-2 and other videos the page cannot show** were refused ("cannot play here"), or came as a black V1. Dhvani now makes a light copy and edits with it: it says how much is made, puts the clip where you dropped it, and every viewer, film strip, still and tracker goes by the copy. **The MP4 and DaVinci export are made from the file itself**, at its full size (`services/playFile.ts`, `services/readPlayable.ts`).
- **ProRes 4444 with clear parts keeps them:** its copy is a see-through WebM.
- The MP4 is made from the file itself, at the size and in the shape it is shown in: filmed upright, or with wide pixels (XDCAM, HDV), too. MXF and MPEG files also open as a project's own video.
- You can go on working while a copy is made: what you drop in the Media bin goes on coming when you look elsewhere, and a clip on its way to the timeline waits in the bin when Video edit is closed first.
- Such a copy is made before any other, also with "Light copies by themselves" off, as there is nothing else to show. It is kept on this computer, so the project opens with it again.
- Remove a thing and Enlarge need the file's own pixels, so they still do not take such a file.

### MP4s with a green screen or a mask are made many times quicker

- Two seconds of green screen in a five-second 1080p film took 19 seconds to make; now 3. An oval mask, 9 and now 2.5. Crops that move, wipes and the iris are quicker too. The picture is the same: the sums are worked out once, or on one line, instead of for every pixel (`server/lib/quickMask.js`).

### HDR films

- **Export › Format has HDR · H.265 HLG and HDR10 · H.265 PQ.** A video filmed in HDR keeps its light instead of being brought to ordinary colours. Ordinary clips, pictures, texts and captions go in as bright as they are on an ordinary screen, their white at 203 nits. The viewer goes on showing ordinary colours.
- **From a camera's log too:** where a look has its Camera set, its light goes straight to HDR, and the rest of the look works on that. The camera has to be in the first node, on the whole picture.
- A green screen works in an HDR film, except on a video that was itself filmed in HDR: the export says so.
- What is drawn on a stretch of an HDR video by Motion's effects or drawn masks is in ordinary colours there.
- AI apps: `format` on `dhvani_app_export_video`.

### More cameras, more bits

- **Color › Camera has nine more logs:** Apple Log, ARRI LogC4, Blackmagic Film (Gen 5), Canon C-Log 2, DJI D-Log, Fujifilm F-Log and F-Log2, Nikon N-Log, RED Log3G10. DJI's D-Log M is not among them, as DJI never published it.
- **In a 10-bit film (H.265 10-bit, ProRes, DNxHR, AV1, HDR) a clip over V1 keeps its own 10 bits.** Turned, masked, faded or keyframed ones are still in 8.

### Numbered pictures as one video

- **A render's PNGs, a film's EXR, DPX or TIFF frames** dropped in the Media bin become one video at the project's frame rate, clear parts kept, a missing number held. Numbered photographs are asked about first: one video, or separate pictures. A single EXR, DPX or TIFF comes in as a picture.

### Backwards without a wait

- J plays backwards at 28 pictures a second with four clips over V1, where it was 20: light copies have a key frame twice as often. Copies made before stay as they are.

### The MP4 against the viewer

- **A clip could stand one frame behind in the viewer,** and one with keyframes could come one frame early in the MP4, at some start times and not at others (a start worked out as 1.5999999 s). Both now show the very frame.
- `npm run same-picture` puts 18 things (clips moved, masked, cropped, multiplied, green screen, looks, a title, ProRes) on a timeline in the real app, takes the viewer's picture of each, makes the MP4 and compares the two (`bench/same-picture.mjs`).

### AI apps finish a reel without a click

- **Captions cut into phrases** (`dhvani_app_captions` cut, join, split): an AI app gives the phrases, the words stay the same (only punctuation may differ), and each is timed on the dub's own words (`services/agentCaptions.ts`).
- **A place for some captions only** (action look): by number or by stretches of the timeline, ending with their shot if asked, so none flashes on the next picture.
- **The shots of the video** (`dhvani_app_shots`): where they change, how many people each shows and where their faces are, and where a picture is two, one over the other, with the place for a caption just over the seam (`services/agentShots.ts`, `services/reelLook.ts`).
- **Laughter and applause of the original** (`dhvani_app_reactions`): found between the words by loudness, laid under the dub as clips of the original, and taken off again.
- **A retake says which other lines it moved**, and `keepPlaces` puts them back where there is room (`services/agentLines.ts`).
- One prompt that makes a whole reel: `docs/reel-prompt.md`.

### The picture and the playhead go together

- **The playhead ran on and the video stood on one frame,** for seconds, after a jump or a cut in V1. In a big video, or one with few key frames, a jump is decoded from the last key frame on. Such videos now get a **light copy by themselves** while you work (720 lines, a key frame every half second), V1's first and then the clips', and every viewer plays from it. The MP4, DaVinci, transcription, the waveform and noise measuring still use the original. Viewer › ⋯ has "Light copies by themselves" and "Play the light copies"; the Media bin shows one being made (`services/lightCopies.ts`).
- **Play and every jump started half a second to two seconds late** in such a video, as its sound waited for the picture too. The copy has the same sound, packet for packet, and the player takes it from there.
- While there is no copy yet: a jump that lands late is caught up by playing fast for a moment instead of jumping again and again, and a cut in V1 waits for its next piece instead of decoding it twice (`services/videoFollow.ts`).
- A picture with clear parts is never copied, none is made with under 8 GB free, and the copies take 10 GB at most: the ones used longest ago go first. The Proxy button is gone, as they make themselves.

### A video that did not open is opened again

- **A video exported again, moved or deleted on disk while its project was open** left "This video's format can't play here" in its place until the project was opened again. Dhvani now opens it from the copy it keeps, by itself, within a second; clips on the tracks too (`components/useOpenAgain.ts`).
- With no copy to open, it says that the file could not be read, with **Try again**; Play tries it again too. A file damaged in one place says so, and plays on from another. The log says when a picture was opened again.

### A line cut with V1 keeps its number

- **Deleting more than half of a sentence from V1** left the rest of it playing, but the line counted as gone: it went last, so it and the next line changed numbers, and its original turned grey. A line now stays as long as a part of it is said, where that part is (`services/v1Arrange.ts`).
- **The head of a sentence deleted, or V1 deleted with Link off,** changed the numbers too, and a line cut at its head read as late. Both are right now.
- "Use original" on such a line plays only what V1 still has of its sentence.
- Words deleted from V1 no longer come back in the dub when some other edge of V1 is dragged; an edge dragged back out brings back just what V1 says again, captions too.
- A project cut before keeps the numbers it has until that cut is undone and made again.

### Your end slide, by itself

- **The slide a video closes on is put in your language by itself.** Give your end slide once in Video edit › Media
  (9:16, 3:4, 1:1 and 16:9 together; each goes to its own shape), and after every Dub & sync it goes over the
  original's own: from the same moment and as long, so a reel stays as long as its original. How the original ends is
  found in its last seconds, on your computer, with no AI and no credits.
- **It goes with the dub.** When the last line runs over, the slide waits for it on the talk's last picture, and still
  ends with the original; on a wide video at least 5 seconds stay for YouTube's end screen.
- **The voice is never cut off.** Where something is said over the slide, it stays until the last word. V1's Out goes to
  the slide's end, also with V1 cut or an In set, and is back where it was when the slide goes.
- **A moving logo at the end, or a slide that is talked over, is never covered by itself**, and a video with no end slide
  gets none: Media › End slide says what it found, with one button to cover it or add yours after the end.
- **It goes along** when a part of V1 before it is taken out, and with the dub language: a project dubbed again in another
  one gets that one's slide.
- **Or as long as you say.** Length, under the slides, has a box for reels (tall and square) and one for wide videos:
  type 7 or 6.3, and every such slide is that long from the next dub on, in every language and in Dub many. Empty, it
  is as long as the original's. The open video takes it at once; finished ones stay as they are.
- **In the Inspector**: as long as the original's, as all reels (or wide videos), or your own seconds for this video
  only, typed or by half a second, and what is heard with it. A video slide a little shorter or longer is sped or
  slowed to fit; much shorter, its last picture stays.
- **Dub many and the dubs AI apps ask for** have it in their MP4 as well. The picture is made again for it, one MP4 at a
  time; Leave this one out stops that at once. Where the slide could not go on, the dub says why.

### The player never stays stuck after a drag

- **A jump that fails no longer stops the player for good.** Dragging the playhead quickly could make a jump in the original's sound fail ("demuxer seek failed"). That sound is the player's clock, so Space then did nothing until the page was loaded again. The sound is now opened again and plays on from the same place (`services/mediaRevive.ts`); the videos on V1 and the tracks do the same. Each time is written in the log, and a file that keeps failing stops the player rather than showing it as playing.

### Audio edit: full screen, and the lines put away

- **Ctrl + F in Audio edit** shows the video in full screen, with the dub's line on it, and Ctrl + F or Esc goes back, as in Video edit. It works with the video put away or in a window of its own too; with no video, Audio edit itself fills the screen.
- **The list of lines and the Mixer start put away**, so the tracks have their room. Both are put away once for everyone with this update; Lines and Mixer at the top bring them back, and then they stay. The video and the meters are kept as they were set; the meters stand beside the lines or the video, so with neither shown they wait for one.

### Who speaks on the dub track

- **The dub track's head is one quiet line again**, "280 Clips · 5 speakers", in Edit timing and Video edit. The speakers came out over "280 Clips" under the pointer; they are in a list now that opens from that line, with their full names, lines, solo and mute, the clips' colours and a track for each speaker. A muted or soloed speaker is told on the line.

### Translation styles of the user's own

- **Translation style** holds the user's own styles, one dub language each: rules, a sample script, sentences and words. Rules are read from the scripts they corrected (`POST /api/translation/styles/rules`, the one call that uses the translation engine), each with a line of theirs as the example; one they write, change or switch off is never replaced. They are kept in `own-styles.json`; a style's sample, sentences and words are in `sample-scripts.json` and `learned-lines.json` under its id, and the language's own stay as they were for the styles that come with the app.
- **One window for what were three.** The sample script and Learned from your scripts are tabs of it, and Script & translation has one card.
- **A project says which style it is written in** (`x-dhvani-memory`), for every translation mode, the words it says and the rewordings in Review. Work with no project open, such as Dub many, takes the one last put in use for the language.
- **After an export** Dhvani asks once whether the corrected lines go into the style. A style is shared as a `.dhvanipreset` file.
- A script of the user's own now teaches what they changed in it since, with its first wording.

### ElevenLabs' Audio effects

- **Audio effects** in Text to speech: Distance (Near, Medium, Far), Filter, Space and Noise, one of each at most, from ElevenLabs' own list (`GET /api/elevenlabs/audio-effects`). They cost no extra credits. A read in a Space is stereo and keeps its ring; one with a Noise is kept as it was made.
- **Distance and Filter on the dub**, set in Dub settings, Voice and delivery or Voice settings, and used for its lines, its one read and its retakes. Space and Noise sound past the words, so cutting and moving lines would break them: a dub does not take those. ElevenLabs does not say what its three distances are as numbers; 0.25, 0.6 and 1 are used.

### Nothing moves by itself

- **What comes, goes or changes by itself no longer moves what is beside it**, in the whole app: saving, messages, counts, spinners in buttons, an AI app at work, notices in Review and over the page. `npm run no-shift` makes each of them happen on the bench pages and tells what moved; `bench/crawl-shifts.mjs` presses every button of a page and does the same.

### Video edit nearer to DaVinci Studio, step 3: the rest of the colours

- **Color Warper**, beside the wheels: a net over all the colours, with the picture's own lying in it. Pull a knot and the colours round it go along, the rest and the greys stay; Shift takes a whole colour, from weak to strong. Pick on the picture finds the knot of what you click, and one line of the net is where skin of every shade lies.
- **RGB Mixer**, beside it: what red, green and blue are each made of, with the brightness kept if you like, or one black and white picture out of the three.
- **Film look** (Effects, on a look or a clip): halation, the red glow film has round lamps and windows; bloom, a soft glow in its own colour; grain with a size; and the vignette. 35 mm, 16 mm and Dreamy are places to start from.
- **Noise** in place of Denoise: over time (each pixel with itself in up to nine frames, where nothing moves), in the picture (not over an edge) and colour specks, each by its own slider. Set it from the picture measures the frame and sets them. The preview now shows it, by the same sums as the MP4; before, only the MP4 had it. A project with the old Denoise keeps it.
- AI apps can use all four (dhvani_app_looks): a colour brought to another by its two names, the Mixer, the film look and noise.

### Fixed

- **A 10-bit video (many phones, better cameras) came out dark and grey in the MP4** as soon as a look was on it.
- **H.265 10-bit came out green** when an NVIDIA or Intel card made it, and AV1 by a card in the same way.
- The scopes stopped one step short of the last change of a look.
- **A film look on a clip could stop the whole export** when the clip's picture had also been drawn on (a mask, an effect) and its file was larger than 3,840 pixels or of an odd size.

### Video edit nearer to DaVinci Studio, step 5: AI on this computer

- **Voice only**, in Audio, Mix, Clean up, for any track: a small network on this computer keeps the voice and takes out the rest, such as a crowd, traffic, a keyboard or music behind it. It guards against losing words: where the network is sure of a voice and still turns it down, the sound as it was is kept. The MP4 is what you hear. AI apps set it as `voiceClean`.
- **Find by what is seen**: type what you look for in the search of Video edit's Library ("a man at a blackboard") and the moments that show it come up, from the video and from the files in Media; press one to go there. It says so when nothing clearly shows it. One download of 120 MB the first time, at your press; then it works on this computer without the internet. Words in another language are put in English first by the text model of your settings, at a press. AI apps have it as `dhvani_app_find_moments`.
- **Remove a thing**, in AI tools, Fix the picture: draw a box round a microphone, a cable, a logo or a passer-by and it goes from the video. What is behind it is put together from the frames that show it, in each frame's own light, and only what no frame shows is made up, once, so nothing flickers. It can stand in the scene, move about by itself, or sit on the picture. The new video lies on V1 over the old one: delete it, or undo, and the thing is there again. One download of 208 MB the first time, at your press; then it works on this computer.
- **Enlarge**, beside it: a stretch of a small video, or a picked picture, twice as large with its fine detail drawn in, in the file's own colours. It says beforehand about how long it takes: a frame of 640 x 360 is some 3 seconds on an ordinary graphics card, so it is for pictures and short stretches. One download of 8 MB the first time.

### Video edit nearer to DaVinci Studio, step 5: AI

- **A text can stand in the scene** (camera tracker). Position › Stick to a thing › Stand in the scene, or Lay on a floor or wall: draw a box where it should be, and Dhvani works out how the camera moved, on this computer. The text stays at that place as the camera goes by, leaning as the floor or the wall does, in the preview and the MP4. For shots of up to 40 seconds, on a tripod too.
- **Multicam follows who speaks.** Multicam › Follow who speaks finds whose camera is whose (by the cameras' own microphones, else by whose mouth moves), then makes the shots for the whole video from the script: a moment before the words, no cut for a "yes", no shot too short to see, everybody in sight when two talk at once, and away for a moment in a long speech. Change whose camera is whose, the shortest shot and the rest, and see the shots at once; Add cuts puts them on a track of their own. V1 itself is one of the cameras now.
- **DNxHR and AV1** in Export: DNxHR in a MOV for Avid and television (High has 10 bits), AV1 in an MP4 for the smallest file.

### Video edit nearer to DaVinci Studio, step 4: sound

- **Match the room.** A dub is recorded dry; the original was said in a hall, a room, a garden. Audio › Mix › Dub › Match the original hears both and makes the dub sound as if said there: its tone, how long the place rings, and its hush, each a slider of its own. Nothing is sent anywhere and nothing is on until asked for. For a voice on a sound track too, and by the lines round the playhead when the place changes.
- **A strip for every sound track** in the Mixer and on the Sound page, with its own pan, clean-up, EQ and compressor.
- **Buses.** A track goes to Music, to the Dub, or to a bus of your own (its menu, or Goes to in its Level): one fader, EQ and dip for all that is sent there.
- **Volume lines on tracks** (Alt + V; on the Sound page from the start): press the line over a track to put a point there and drag it. For the dub and the original too. **W** in the Mixer draws it by hand: move the fader while it plays. A sound track's line is in every file its clips go into, DaVinci Resolve too.
- **Fit music to a length.** Right-click a song › Fit music to a length: shorter or longer, joined on its beats where the music is most alike, with its own beginning and end. Hear the join, or take another version. Nothing is stretched.
- AI apps can match the room, use buses and volume lines (dhvani_app_sound) and fit music (dhvani_app_track_clips).

### Fixed

- **A line could stay silent, or lose its last words, when one continuous read came back cut short.** Sync finds the lines the read does not say in full and voices them on their own; a line with no sound at all is voiced again too.
- **A dub came out 3 dB too quiet in the MP4** as soon as any setting of Audio › Mix was used (an EQ, a clean-up, a limiter): it played at its right level in the app only.
- **Stereo music was folded to one channel** in the MP4 and in Dub + tracks. It stays stereo.
- A clip's volume line is kept when its timeline is nested into another.
- **The app could open without reaching its engine** when another program held its usual port: the port it took instead could be one the window refuses to call. It now takes only ports that work.

### Video edit nearer to DaVinci Studio, step 3: colour

- **A look can be a graph of nodes**, over the Inspector on the Color page. Alt + S puts a node after the picked one, Alt + P beside it (what the two change adds up), Alt + L over it, Alt + O for what is outside its colour or window; D turns one off, and lines are drawn from a node's right side. The wheels, curves, a picked colour and a window all work on the node picked. A window on a node can be tracked.
- **Log and HDR wheels** beside Primaries. Log: shadow, midtone, highlight and offset, with where the one becomes the other. HDR: black, dark, shadow, light, highlight and specular by stops of light, each with its own range and soft edge, and a Global wheel. On a clip's own look too.
- **Gallery**: Keep this shot keeps the picture with its colours, for every project on this computer. Double-click a still to put its colours on the shot at the playhead; one click lays it beside the shot, with a line to drag.
- **Scopes**: Parade, Waveform, Vectorscope and Histogram, two at a time.
- **Camera**: footage filmed in S-Log3, V-Log, C-Log3 or LogC3 comes out in normal colours.
- **What is seen is what the MP4 has.** Looks with a LUT, Log, HDR or nodes are drawn on the graphics card with the very tables the MP4 is made with; the preview only came near them before. All nodes together can be saved as a .cube LUT for DaVinci Resolve and others.
- **A saved picture (PNG) has every look on it**, with windows, curves and LUTs. It had only the simplest part of one look.
- AI apps can set Log, HDR, the camera and nodes (dhvani_app_looks).

### Video edit nearer to DaVinci Studio, step 2: the timeline

- **Other files on V1.** Drop a video or a picture on V1, or drag a clip down from V2: it lies over the video there, or fills an empty stretch of it. The video is only covered: move the clip and its picture is back, and the dub, the captions and the original's sound are never touched. Clips on V1 trim, cut, fade and dissolve as on V2, and share one sound track.
- **Click a track's number, and new video goes there** (V1, V2…): Insert, Overwrite, and what is added from the Library or the bin. **Insert on V1** opens the video at the playhead and moves everything after it on, the dub and captions with it; **Shift + Delete** closes it up again. One step to undo.
- **Your own shortcuts.** Shortcuts › Your keys: a keyboard that shows what every key does, any key for any of 66 commands, and the keys of Premiere Pro or Final Cut Pro at once. Tooltips and menus show your keys.
- **Beat marks.** Right-click a music track › Beat marks on the ruler: its beats, the ones that open a bar longer, and the magnet holds clips there. Nothing is marked where there is no steady beat.
- **Smart bins of your own.** Media › ⋯ › New smart bin: files that fit your rules (kind, name, length, size, shape, used or not, age…), kept for every project on this computer.
- Fit to Fill puts a clip into a gap of V1 on V1 itself. In DaVinci Resolve the other files on V1 come in on V2, over V1, and the tracks above are one higher.
- A fade of V1 keeps its 10 bits in a 10-bit H.265 or ProRes file (it was worked out in 8).

### Flow: the sentence first, the pauses after

- **Flow, a new way to translate**, beside Natural, Fast, Full and 3-Step Script. Each sentence is written whole, as people say it, and checked for its meaning; the translator is not told where the speaker stopped. Only then are the pauses fitted into the finished words, and no word changes for them.
- **A pause goes where a thought is whole**, as near as it can to its moment: after a finished idea, a clause, the one being spoken of, or a word or two said for weight ("जीवन ‖ बस यही है"). A second read then listens for silences that tear a thought, and those move or go.
- **A stop to look for a word** ("uh", or a word said twice) gets no pause. The line shows ‖ on the Timeline with why, and a click puts the pause in.
- **A line with no good place for its pause** shows ‖ in amber. Where the video itself stops between two lines in the middle of a thought, the line says Check pause.
- The words said at a moment can differ from the original's more than in Natural: the sentence keeps the dub language's order. It makes two or three more short calls to the translation model for every ten sentences.

### Pauses are right before the dub, not cut in after it

- **The original's pauses go into the dub lines by themselves on Review**, a few seconds after the script is there or a line is changed: no button, no word changed. With Timeline on, each line is split where the dub will pause, and that can be corrected before anything is voiced. They were worked out then before too, but stayed out of sight until Dub & sync.
- **A line whose word order has no place for a pause shows ‖ in amber** on the Timeline, with why. Click it to look again, or reword the line. A look that failed (no connection) no longer counts as "no place".
- **Lines already dubbed are left as they are**, so no line waits for Sync or is voiced again for a mark nobody asked for. Mark pauses still marks one when pressed.
- **Lines with delivery tags pause where the speaker did.** With Expression Natural, or tags placed by hand, the voice got the tags but none of the measured pauses. It gets both now, in Sync, Match pace and pauses and retakes. A line dubbed before keeps its read until its words or voice change, it is retaken, or Sync from scratch. One read is as it was.
- **Sync keeps the pauses the voice makes at the right words.** Match source pauses went by how far through the line a pause falls, so one in the right place could be cut down to a word gap when the translation's order moved it, and the words after it came in early. Where a line has its pauses marked, it goes by the words now. Cut at the original's pauses also finds a pause after a word that dies away slowly, with no comma there.
- **Lines stay on time when two people talk quickly.** Fit on Sync measured the least silence at a speaker change from the middle one of the original's, so in a quick exchange every line that ran long pushed the next speaker's off time. It goes by the quicker changes now, as it does between one speaker's lines; a slower change still keeps its share of the original's pause.
- **Best sync no longer passes over good settings**, and Sync asks ElevenLabs for word times it already has far less often. ElevenLabs lists the spaces between words as words, so a pause cut out there looked like a cut through a word, and the line's times were thrown away.
- **Short pauses are no longer lost in the transcript.** ElevenLabs often lets a word's end run on into the silence after it, so a pause of 0.4 s could read as 0.25 s and be passed over. Each word's end now comes back to where the word stops being heard. Over music or loud noise it stays where it was. Counts for videos transcribed from now on.

### 3D titles with the light of a film

- **Surroundings** for 3D letters and shapes, in Motion's 3D tab under Main light: Studio, Stage, Fire, Moonlight, Day, Sunset or Night. What is all round lights the letters as real metal, paint, stone or glass and shows in what shines; corners and the insides of letters take less light, and the floor's shadow and mirror are sharp at the foot and softer further off. 3D models get Stage, Fire and Moonlight too.
- **Smooth sides and edges**: the pixel steps of a letter's outline no longer show as ribs on its sides, and thin strokes have no line down their middle.
- **Cinema Glow**, a new effect: only what is bright glows, as through a lens, with a tight core and a wide, faint veil, and it never burns out. **Streak** draws a long line of light from the brightest spots. It also goes on a video.
- **Motion blur is smooth however fast something moves**: it takes as many moments of the shutter as the movement needs (8 to 36), added up as light. Eight showed as separate copies in a title that flies in. A number of samples set by hand stays.
- New 3D titles and finishes use the new light. **3D titles in projects made before look as they did**, until Surroundings is picked for them.
- 3D letters that come in one by one, or change size, are measured once instead of at every frame.
- Removed: Glow's **Threshold**, which did nothing.

### Video edit nearer to DaVinci Studio, step 1: smoother, and pages of its own for Color and Sound

- **60 pictures a second with clips over V1.** Chrome slows the whole page to 30 when two videos play in sight, however small. A clip on V2 and up now plays hidden and is drawn on a canvas; the longest wait between two pictures went from 67 ms to 17.
- **Heavy parts are made ready by themselves** while nothing is done: a person cut out, a steadied or smoothed clip, a look on the person. A line on the ruler says where: red still to be made, blue plays from its file. Nothing of it goes into the project, and the MP4 is always made from the originals. The viewer's ⋯ turns it off.
- **The playhead is heard while it is dragged**, on the ruler, under the picture and a frame at a time: the dub, the original and the music as they are mixed there. Shift + S or the headphones turn it off. In Audio edit too.
- **A meter always beside the timeline**: left, right, the loudness of the last three seconds, and a light when it goes over 0 dB. The mixer's bars move at every frame.
- **Color is a page of its own**: the picture stays large, the wheels, curves and scopes under it, and V1 shot by shot in the timeline's place. A grade added there covers the shot. Timeline shows the timeline there too.
- **Audio › Mix is a page of its own**: clean up, EQ, compressor and loudness side by side, the picture beside them, and under them the sound's tracks with the mixer. Esc goes back from both, and a button gives the narrow panel again.
- **A lighter Inspector**: names and rows over a thin line, no boxes; sliders filled to where they stand.
- **H.265 10-bit** in Export. Looks are worked out in 12 bits for it and for ProRes, so a graded sky has no steps.
- **Light copies of the bin's big videos are kept** when Dhvani closes, and any project with the same file has them.

### Video edit: the main video fades, and every track is in sight

- **V1 fades in from black and out to it.** Drag the white handle in a top corner of the video, or of any piece of it, inwards; or set **Fade in** and **Fade out** in the Inspector. Double-click a handle for no fade. Clips over it and the sound stay as they are, and the MP4, single frames and DaVinci get the same fade. A fade goes with its piece when that is moved, trimmed or cut, and In and Out fade where the MP4 starts and ends.
- **The fade handles are easier to find** on V2 and up too: faint on every clip, clear under the pointer, with the seconds beside them while they are dragged.
- **Every track is in sight when Video edit opens.** The timeline takes the height its tracks need while the picture keeps about half the window; with less room all tracks get a little smaller together. It stayed at one small height before, which cut V1 in half and hid V2.
- **What you size by hand stays**: a track's height, the border over the timeline and the divider between the picture's and the sound's tracks, which is now remembered with the project. **Fit tracks** puts all of it back.
- Thin tracks show their whole wave and their names uncut, and **Original clips** takes one line until there is one.
- AI apps: `dhvani_app_v1_pieces` has `fade`, and reads each piece's fades.

### The top bar's menus open in front

- Fixed: in Audio edit the project list and the logo's **Restart now** opened behind the timeline. The top bar now lies over the page on every step, so what opens from it does too.
- **Voice and delivery** and **Check the dub** open over the top bar, and a timeline menu that opens upwards stops below it.

### Voice commas: short lines last as long as the original

- **A line the voice would read in under 85% of the original's time gets commas only the voice hears**, before anything is voiced. The voice stops there, and Sync cuts the line at the stop and spreads it over the original's time. They go where the original speaker pauses, then at phrase ends (Indian languages), and never more than the line has time for. The script, the subtitles and the exports have none, and no word changes.
- **Worked out in the app**, with no model, no wait and no second read, for Line by line, One read and Dub many. One read used to give the voice none of the original's pauses.
- **Review shows them on the open line** ("2 voice commas"): click between two words to add or remove one, or go back to Auto or None. A hand change after a dub voices that line alone at the next Sync.
- Lines already dubbed keep the read they have until their words or voice change. **Commas before the dub** in Sync settings, Line ends early, turns it off.

### Sync settings: seven pages, and the best settings by themselves

- **A new project always starts on Auto.** Before each dub Sync measures that video and picks the settings, at no cost. It used to copy the last project's settings, and settings changed by hand there turned Auto off without a word. Projects not dubbed yet that only had such a copy go to Auto once, after the update; the last settings made by hand are kept under My presets.
- **Settings Best sync finds no longer turn Auto off**, and the next Sync of that dub keeps them.
- **Better defaults, measured on 19 real dubs (671 lines)**: a line that needs room may shrink its pauses further, and a cut at the original's pause may open 0.7 s. 485 lines start in time instead of 457, and 106 run long instead of 124. **Short dub** no longer pushes every line after a long one late.
- **The window has seven pages, by what goes wrong with a line**, with an example line that follows the settings. Everything the old window had is in it; the longer explanation of a setting opens from the ⓘ beside its name. Settings that do nothing with the others as they are are dimmed, with what they need: Best of 3 takes and Read faster need Line by line, and a few work only with Chunk sync off.
- New: **Line ends early** (pauses open further where the original pauses, and Auto-fix's retakes read a short line with commas there, asked first), **A line may run into a long pause by**, **Longest unfinished sentence**, and **rules of their own for each speaker**.
- Fixed: a line on time that ended a little into a protected pause was flagged as starting late.

### A project opens where you left it

- **The playhead stays with its project**, also after Dhvani is closed or reloaded, in Review, Dub, Audio edit and Video edit. It went back to 0:00.
- **Review's list comes back too**: to the line at the playhead when a project is opened, and scrolled as you left it after another step or view.
- Fixed: Play started from 0:00 when the project's file was replaced while it was open (its smaller copy was ready), and when the project already open was picked again.

### Lines end where phrases do

- **A new transcript is cut where a phrase ends** instead of where a line is full.
- **A translated sentence is spread evenly over its lines**: only the line breaks move, onto a mark or a known phrase end; no word changes. `dhvani_app_balance_lines` follows the same rule.

### Sound tracks: pick one by its name, Delete takes it away

- **A click on a sound track's name picks the track**, in Audio edit and in Video edit; Ctrl or Shift + click picks several. Delete takes them away: at once when they are empty, after asking when clips are on them. Undo brings everything back. A clip or text picked before stays where it is.
- **More in a track's right-click menu**: Duplicate track, a colour (its edge and its clips), a height (S, M, L) and **Delete all empty tracks**. The Original's name has a menu too.
- The dub and the Original are never deleted this way, nor is a locked track: Dhvani says why.

### Tried on a real dub: transitions, own titles and the MP4

- **A transition of both pictures holds the shot before the cut** in the MP4 at any frame rate. In a 25 fps video it held the first frame of the next one, so both sides showed the same shot. The same for a clip that comes in right on the cut.
- **A title of your own keeps its size on a picture of another shape.** One made at 16:9 was a third of its size on a 9:16 video; now its words are as large, and low on the left stays low on the left.
- **AI apps' titles know a tall video's shape** when no frame ratio is picked: a lower third is laid for it, not for 16:9.
- **The MP4 is made as fast behind other windows**: pictures of animated titles are made by workers, so they no longer wait for a page that is not in view.
- **The first play is as smooth as the next**: transitions, 3D models and effects are made ready while nothing plays.
- A motion with no words has its name on the AI's track instead of an empty “”.

### Review: real lengths, better guesses, a steady timeline

- **A line already voiced has its real length.** With the same words, cues, voice and speed as in the last Sync it is no longer guessed; its tooltip says "as the voice read it", and its words stand where they were heard.
- **Other lines are guessed better.** Each Sync teaches how long the voice takes over each word. On 1,422 real Hindi lines, those guessed within 10% went from 57% to 64% in a project dubbed before, and to 62% in a new one. Numbers in digits and % count as they are said, and pauses are no longer taken too short.
- Fixed: the timeline flickered while it scrolled. The wave stood at the wrong place for a frame at every redraw, a quick scroll showed bare lanes, and the dub's words changed size near the ends of the track.

### Motion: curved ways, shapes into shapes, springs, 3D models, and titles that hear the dub

- **A layer flies round a bend.** Layer › Path makes one smooth way through a position's keyframes; its round handles are pulled on the picture, a dot stands for every frame, and the layer can turn to face the way it goes, at one speed all along.
- **A shape turns into another.** Shape has thirteen ready ones; pick one now and another later, and the first melts into it, whatever their points.
- **Spring and Bounce** among the eases, with how many swings and how strong. Every ease is now a small curve to pick, and the graph is drawn against time.
- **Several layers at once** (Ctrl + click): one after another with a gap and an order, all quicker or slower, and one layer's motion given to the rest.
- **An SVG logo comes in as layers**, gradients, groups and styles too, each part to move and recolour, under one that carries them all. It says what it had to leave out, and can be kept as one picture.
- **With the music and the voice.** The music and the words that are said show over the layers. A layer can beat with the music or the voice, and a click on a word brings the picked layer in on it. When the dub or the music moves, the title moves with it.
- **3D models.** A .glb file (Blender, Sketchfab, a product scan) comes in as a layer: turned, sized and keyed as any other, with its own animations, four surroundings (studio, day, sunset, night), a main, a second and an edge light, and its shadow and mirror picture on a floor. It is kept in the project; big pictures in it are made smaller by themselves. Draco, Meshopt and KTX2 packing are not opened, and it says so.
- **Eight advanced transitions** drawn from both pictures: Cube, Ripple, Swirl, Blocks, Burn, Ink, Broken glass and Stretch push, on V1's cuts and between clips alike, each with its own settings in the Inspector. The shot that is not playing is held still while they pass.
- **AI apps make new transitions**: `dhvani_app_effects` takes `vec4 transition(vec2 uv)` with both pictures, shows it at six moments and keeps it under Effects › Transitions › Made with AI.
- **AI apps do all of it too**, with the same steps, and `dhvani_app_comp_sound` tells them every word's second and the beats.
- **Spline is a real curve editor.** Every keyframed setting of the layer is drawn as its value over time, or its speed. Drag a keyframe in time and value (Shift: one way only), pull the ease's handles, double-click to add one, right-click to take one off, Ctrl + wheel to look closer.
- **Your own animations as ready titles.** Keep in My animations puts a motion in Titles › Mine, for every project. Its words, fonts and colours are rows in the Inspector, so it is used again without opening Motion. In Motion › Motion › In Video edit you choose what is shown there, name it, join two colours into one, or add any number or a layer to show and hide; a right-click on a setting does it too. A longer clip can hold the middle, with the way in and out at their own pace.
- **AI apps keep and use them too**: `dhvani_app_my_animations` lists, reads, keeps and changes them, and `dhvani_app_add_comp` puts one on the picture with your words. They are files in Dhvani's own folder now, not in the window; those kept before come along by themselves.
- **A finer look for the whole Motion page**: nodes with icons, clips with every keyframe on them, a play bar with the layer's keyframes, sliders filled to where they stand, thin grey scroll bars.
- **A shape's parts are rows**, each with its settings and colours, instead of code. History names each step.
- Fixed: Motion opened on an empty first frame; the second viewer drew a layer without what it hangs on; the ruler's times were uneven and a keyframe at 0 was cut in half; Delete took the layer off when a keyframe was picked, and only one of several layers; Space did nothing after a slider was used, nor Play at the end; Ctrl + D undid with Caps Lock on; a double-click on a motion in the picture opened an empty text box over it (it opens Motion now, as on the timeline). In an MP4 the last frame of an effect on V1 could go without it, in a video whose frames lie between the MP4's.
- Fixed: dragging a keyframe or a layer on a keyframe no longer loses its ease, and a font that comes with Dhvani is no longer marked as having no Bangla or Hindi letters before it has loaded.

### Changing voices from AI apps

- **`dhvani_app_undo` takes back a voice change an AI app made**, an effect and the old voice put back too. It said they were not made by an AI app.
- **A voice's name, or an id the account does not have, is refused** by `dhvani_app_set_voices`, `dhvani_dub_start` and the voice changer, with the voices it may mean. `dhvani_app_set_voices` answered "Voices set" to anything.
- **The credits of a voice change count what is really sent.** A line under 1.5 seconds goes with some of the speech around it, which ElevenLabs is paid for: one could cost more than twice what was shown. The Voice changer window shows the same number.
- **A voice change that fails no longer uses up the credit limit.** Only lines that came back count.
- The result says which lines were not changed and why, apart from those to listen to.
- `back` and `keep` on a line that was never changed say so. The settings are listed with their ranges, and `seed` takes a number.

### Font lists have Dhvani's own fonts

- **The fonts that come with Dhvani are listed on every computer.** Montserrat, which the Clean lower thirds use, was marked "not on this computer" and left the list once another font was picked.

### Nine animated lower thirds

- **Titles › Lower thirds has nine Clean ones**: plate, ribbon, underline, frame, slant, tag, slant grey, chip and stripe. A line draws up with a flash running through it, a first plate opens with the name cut out of it, a second follows with the name on it, and the role slides out from under. The way out is the way in backwards.
- **Name, role, tag, font, size and colours are set in the Inspector.** The plates are as wide as the words, a name too long for the picture is made smaller, and Indian letters are set to clear the plate's edges. Each is made of plain layers and opens in Motion.
- **A clip of any length keeps the way in at its start and the way out at its end**: only the still middle is stretched (`fixedEnds` in a comp).
- A comp can carry settings of its own for the Inspector (`controls`), and expressions have `sourceRectAtTime()`, as in After Effects.
- AI apps add one with `dhvani_app_add_text` and a `clean-*` preset, and change its words with `dhvani_app_edit_text`.
- Montserrat comes with Dhvani (SIL Open Font License), so they look the same on every computer.
- **Blurred letters in motion comps draw many times faster** where the canvas has no graphics card: the filter is worked out round each letter, not over the whole picture. The picture is the same to the pixel.

### AI apps make animations from nothing

- **`dhvani_app_new_project` starts an empty project**: a shape (16:9, 9:16, 1:1, 4:5) or a size, how long, and a colour. An AI app no longer needs a video file to put an animation on.
- **A picture or logo in a motion comp is given as a file** (`image: {file, w, h}`), as are GIFs and short videos. A picture used to be cut off after 200,000 letters of its data, so only a very small one showed. Answers name the picture and no longer send it back as text.
- **A guide to making animations** that every AI app can read (`dhvani_app_comp_presets` with `guide: true`), and the command `/dhvani-animate` in Claude. `docs/ai-apps-animation-prompt.md` has a prompt to paste.
- An image layer with no picture is named in the answer; it used to show nothing without a word.

### Joined letters stay whole when they move

- **অ্যানিমেশন, অ্যাপ and other words with a vowel and a ya-phala** were drawn in two pieces in motion comps, with the hasant showing. Joined letters in Kannada (ಪ್ರೀ) and Punjabi (ਪ੍ਰੇ), and Tamil's க்ஷ and ஸ்ரீ, broke the same way. Captions that come in letter by letter had the same fault.
- Tamil letters with a pulli (ம்) now move one by one in texts on the picture, as they stand.

### The timeline from afar: passages, not a barcode

- **Zoomed out on a long dub, lines too narrow to tell apart are drawn joined into passages**, in one quiet colour a track, on the Dub page, in Audio edit and in Video edit, captions too. An hour of 532 lines shows as some 26 clips. Zooming in opens them, and each line's own colour comes back a little at a time.
- **Only the drawing joins.** No line's time, words or cuts change. A line with no voice and a break of music stay open as gaps.
- The wave has two layers from afar: the loudest pale, the average bright.
- **From afar a click picks the one line under the pointer, and it lights up; a drag moves nothing.** Lines are trimmed and dragged once they stand by themselves. Several picked together still move from afar.
- The Dub page's lines are clips in their colours, as in the editors, and its scroll bar is plain.
- Zooming a long dub in and out draws faster: one picture a track instead of one for every line.

### Track heads: no words over each other

- **A track's level stays on one line.** "-24.5 dB" broke in two, pushed the name down and put it over "1 Clip".

### The timeline stays smooth while you edit

- **An edit no longer holds the window still.** Each one saved the project two or three times, and each save wrote the whole undo history again. Old steps are now written once, and an edit's saves are joined into one. On an hour-long project with a thousand steps, deleting a clip held the window for about 640 ms; now about 70.
- The Export subtitles window no longer cuts every subtitle again on each edit while it is closed.
- **Zooming on a whole dub** lays the page out once a step, not once for each clip.
- **Video edit, zoomed out and playing**, draws about 45 frames a second where it drew 16: the captions' hatching is no longer drawn again on every frame.
- A project saved by this version opens in an older Dhvani without its undo steps; everything else is there.

### Retake: the words first, every take against the slot

- **The line's words are the biggest thing in the window**, with no box around them. The thin line under them shows how much of the slot they fill, and turns amber when they run past it.
- **Whole line or Picked words**: a switch at the top shows one at a time. The take in the dub and the box to edit used to show the same words twice. What is typed in one is kept while the other is open.
- **Every take is drawn as its own wave on one time scale**, with one line through them all where the slot ends. While a take plays, its wave shows how far it is.
- **A take in other words shows only the words that differ**, not the whole line again. Words it leaves out are struck through.
- **The Retake button stays at the foot of the window** with the takes and characters it will use, and takes being voiced have their rows in the list at once.
- Stability, Read, Voice and Takes stand in even rows, all in view. Who says the line, its voice and its lock are in the title. The help sentences show on hover.

### Review's timeline: the list's numbers, and every word to read

- **A line on the timeline has the number of its cue in the list above**: 129, or 129–130 where two cues are one line. It had Sync's own line number, which stands nowhere in the list (81 for cue 129); that one is in the line's tooltip.
- **A line too long for its room keeps its words inside it.** The last of them used to lie under the next line. What runs over is red and empty, and the next line's words start after it.

### Review: nothing over the timeline

- **The bar over the timeline is gone; its tools stand beside the scroll bar.** Three icons say what shows (Pauses, Fit, Line numbers) with no menu to open, then the zoom, then following the playhead and the hints. The script gets the room.
- **How much is on view ("23 s") opens a list**: 10 seconds, 30 seconds, 1 minute or the whole track. It takes the place of the Fit button, whose name also meant how a dub fits.
- The line playing is lit in its column and named under the video, so it isn't written a third time. With the video box hidden the bar stays, for Split, Undo, the speed and the Timeline switch.
- The hints say how lines are cut and joined now, and stay inside a short window.

### Review: pauses told by the silence itself

- **How long the speaker stops is written in the silence**, on the wave where nothing is said. The row of blue and yellow triangles is gone.
- **The dub shows what happens there by its shape**: two clips where Sync cuts, a small notch top and bottom where it cuts only if the voice pauses too, a faint line where it reads on. No dashes.
- **Point at one of these places for a card with the choice: Auto, Cut or Don't cut.** Cut starts the rest of the line where the speaker starts again. Leaving a cut out used to be a hidden double-click. S on the place is Cut.
- The yellow triangles under a line, where the voice's lips close, are gone from the lanes; how many match is still in the line's Sync fit.
- **Moving a line no longer selects the words** under the pointer, and dragging over an empty part of the timeline doesn't either.

### Audio edit and Video edit: the wave in the line's colour

- **A clip is a deep shade of its line's colour, with the wave in the colour itself.** The wave was nearly white, and on a loud original it covered most of the clip, so white was seen before the line.
- **The four line colours are blue, rose, teal and apricot**, all equally light to the eye. Teal and apricot take the place of lavender and sand, in every list and lane that has line colours.
- Music and other sounds from files are a quiet grey, so only the lines have colour; captions take the deep shade of their line. A clip of the original laid on the dub is violet, which no line has.
- Clips are coloured by line from the start. DaVinci green is still in ⋯ › Clip colours, and stays where it was picked.

### Review: scissors between the words, and one view

- **Point between two words of a dub line and scissors come out right there**, in the text, with the two words lit. Only the scissors, or S, cut. Before, a dot stood at every gap and a click near any of them cut the line, so picking a line could cut it.
- **A cut has a button that joins it again**: point at the gap. It is there whether Pauses is shown or not.
- A small notch on the line's edge marks the places a cut sounds best: after a comma, or where the original speaker pauses.
- **Wave and Blocks are gone; the timeline is Bars only.** It already has the original's wave, its words and the dub's words together.

### Review's timeline: a column for each line

- **In Wave, Blocks and Bars each line stands on one faint column of its colour**, as long as the original speaks: its wave, its original words and its dub. A dub shorter than that leaves the column empty at its end, a longer one sticks out, so how it fits is seen without reading a number. The solid and dashed boxes are gone.
- **The number is there once, and the seconds only when you point at a line or it is the one being heard** (the dub's over the original's). What runs past its room is red with Fit on.
- **Bars**: the original's words are plain under its wave, and a short phrase uses the pause after it, so it is no longer written tiny. Mark pauses is a small ‖ beside the dub, not over its words.
- **Wave**: the original's voice stands on a line and the dub hangs under it, in thick round bars, as it is still a guess.
- **Blocks**: both scripts at a size you can read, no word squeezed. Between them a small mark is the time each word takes, the original's above and the dub's below; a word and its mark light together as it is said or pointed at.
- The line being heard stands in a white light. Zoomed far out the lanes show columns only; zoom in to read. Moving, stretching, cutting and typing in a line work as before.

### What you delete goes quiet at once

- **A deleted line stops the moment you press Delete, at every speed.** At 0.75×, 1.25× and 1.5× the timeline played the dub's saved file, so a line you had deleted, moved or muted was still heard the old way until a new file was ready. Now it plays the lines themselves at any speed, with the voice's pitch kept.
- **The dub's file is ready much sooner on a long project.** One edit in a two-hour dub of 1,471 lines took 87 seconds to reach the file, and ten in a row 160; now both take about 6. The first after Dhvani starts takes longer. The file itself is the same, sample for sample.
- **Closing Audio edit no longer brings a deleted line back for a while**: the lines play on until the new file is ready.
- **Delete works on what you see picked.** With a stretch of the Original picked, Delete used to take a line of the dub, a clip or a text picked before it. Now nothing else goes, and Dhvani says the original's sound stays whole there.
- **A deleted piece of the video leaves nothing drawn on the Original track.** The line's green clip used to reach on over the empty stretch.
- The hint under Audio edit's timeline no longer runs into "Playing live · saving…".

### Review: long and short told by a small mark

- **With Fit on, a small dot after the line in Cues, and a thin line under its words in Script, says how it fits its time**: red too long, amber just fits, blue ends early, none when it fits. The notes under the lines in Cues ("Too long by 0.8 s") and the counts beside the paragraphs in Script are gone, and Script now shows lines that end early too.
- **By how much** shows when the pointer rests on the line. A line kept as it is loses its mark. The rows keep one height whether Fit is on or off.
- **In Script, the line being heard stands in a white light**, in both columns. It was amber with an amber line under it, too close to the amber of a line that just fits.

### Back to where you were listening, beside the magnet

- **← and ▾ are plain icons in the row of tools now, beside Snap**, in Audio edit and Video edit. Nothing comes out over the ruler any more; where ← goes back to shows when the pointer rests on it.
- In a narrow window Audio edit's tools no longer run under the Play buttons.

### Sadhguru keeps the voice you pick for him

- **Pick a voice for Sadhguru once, and every new file dubbed into that language starts with it**, whatever language its sound is in. Each dub language has its own. It is listed in Tools and settings › Memory, where it can be turned off or forgotten; Dub many uses it too.
- **Voices are picked by who speaks only when you press Auto cast.** A new file used to be cast by itself: one of the account's other Sadhguru voices came in, or another man's when Dhvani was not sure it heard him. Now it starts with the voices you keep and nothing else, and the Cast says who still needs one. A voice you picked in the project stays when you press it.
- **Dub & sync does not start while a speaker has no voice.** The Cast window opens and says who: pick one for each, or press Auto cast, then Dub & sync from there. Before, Dhvani picked voices for them on its own. AI apps are told who has none, to ask you.
- **A project keeps its main voice** when another project is opened in between.
- **Auto cast gives him a voice of the dub language** when you keep none: a Tamil dub no longer starts in a Nepali one. In a language he has no voice for, it is a general clone of him.
- **A child is given a child's voice, and a crowd a crowd's.** "Lover Boy", "Girl Next Door" and "Children's Storyteller" are grown-ups, and a voice is no crowd for having "people" in its name.

### Voices ElevenLabs is taking away

- **Nineteen of ElevenLabs' own voices (Roger, Sarah, George, Brian, Lily and others) stop after 31 December 2026.** Dhvani says so wherever one is shown: in Cast, beside the main voice and beside each speaker.
- **See … instead** in Cast opens the voice ElevenLabs suggests, to hear before you pick it. It is not the same voice, so nothing is changed for you.
- **Auto cast takes one of these only when there is no other.** In Cast they stand after the voices that stay.
- After that day, a line that cannot be read for this reason says so, and names the suggested voice.

### Texts, clips and masks that stick to a moving thing

- **Pick a text, then Position › Stick to a thing › Pick a thing, and draw a box round the thing.** The text goes with it and grows and shrinks with it; Turn too turns it as well. When the thing is hidden for a moment, it is found again after. Dragged somewhere else, the text stays stuck from there.
- **Lie flat on it**, for a sign, a screen or a page: the text lies on it as if printed there and leans as it does. If the thing is at an angle already, drag the four yellow corners onto its own.
- **Clips on V2 and up, masks and the Window in Color** go with things the same way.

### Masks as in After Effects

- **Ellipse, Rectangle and Pen, with curves**, drawn on the picture and changed by their points. On clips of V2 and up, and on the video itself (V1), where black, a colour or a picture shows outside them.
- **Several masks on one picture**: Add, Subtract, Intersect, Difference. Each has a soft edge, expansion and opacity, and keyframes on those and on its shape.
- **DaVinci Resolve gets them.** A masked clip goes as see-through video, already cut out: its size, place and fades can be changed there, its speed, colours and effects in Dhvani. Such files are large, about 190 MB for 6 seconds at 720p. V1's own masks go only while the Frame is the shape of the video, and the export says when they do not.
- **AI apps can do all of this**: stick a text or a mask to a thing, lay it flat, and draw masks on clips and on V1.

### MP4

- **Colours stay as they are in the video.** On Windows, an HD MP4 with a clip, a zoom, a glitch or a look on it had reds leaning to orange and darker greens. MP4s made before can be made again.
- **An MP4 with Motion effects on the video no longer stops halfway.** Its frames counted in a limit meant for other work.

### Back to where you were listening

- **A wrong key or click no longer loses your place on a long track.** In Audio edit and Video edit, **Alt + ←** or the ← beside the large timecode goes back to where you were listening, and plays on if it was playing. Alt + → goes forward again.
- **Moved far away, the timeline says so**: "Back to 12:29" shows beside the timecode for a few seconds. The ← stays after that, and a small mark on the scroll bar shows where it goes.
- **▾ beside it lists the last 20 places**, by day: the time, the line said there and how long you listened. Picking an older one keeps the others.
- **It starts at the beginning of the sentence** you were hearing; stopped somewhere, it is that exact spot.
- Each project keeps its own on this computer, also after Dhvani is closed. A place passed through in under two seconds is not kept, so two wrong keys in a row still lead back.

### The scroll bar under the tracks only scrolls

- **Drag it anywhere, its ends too, and the timeline moves along; the zoom stays as it is.** On a long dub its small thumb was mostly the two ends that zoomed. The same in Audio edit and Video edit. Zoom is on Ctrl + scroll, = and −, the slider and Shift + Z, as before.

### Several projects open, and work copied from one to another

- **Copy in one project, paste in another.** Ctrl + C on clips, texts and looks in Video edit, open the other project, Ctrl + V: they land at the playhead with the gaps between them and all their settings. A clip brings its sound and its file. One Undo takes it all off. Copying from one timeline of a project to another works the same way.
- **A line of the dub is a sound in the other project**, its own take, as loud as it was. Its words and voice stay where it was made: the Inspector names that project and opens it, to retake the line there.
- **A caption can be copied too.** It is pasted as a text that looks like it, a little higher than the captions.
- **The project's name lists the open projects first**, with the page and time each was left at, or how far its dub is. **Ctrl + `** goes to the one before and back. The × takes one off the list; it stays in Your projects.
- **A project you go back to is as you left it**: the same page, playhead and zoom, and the same things picked. Before, Video edit closed and the playhead went to the start.
- **Opening another project from Audio edit no longer stops the page** when that one has fewer lines.

### Effects on the video itself

- **Motion's effects now go on the video, not only on titles over it**: all of it as old tape, a warp that grows, a glow, a mosaic, and every effect an AI app made for you. They go on a stretch of V1 or on a clip of V2 and up.
- **They are in the Inspector, under Effects › Motion effects**, and in the Library as Motion effect. Up to eight, one drawn on the other, each with its own switch, sliders and keyframes.
- **AI apps can put them on**, on V1 for a stretch or on one clip, and look at the frames to check them. One that does not exist, or a setting it does not have, is said, not left out without a word.
- **The preview shows them live, and the MP4 has the same.** Where drawing them is slow, the preview draws smaller while it plays and whole again when you stop. An MP4 with effects takes longer to make, and stops and says why when one cannot be drawn.
- **A cut goes through them unseen**: the second half goes on where the first was.
- DaVinci Resolve gets those clips without them; the export says which.

### Frames for AI apps

- **A frame asked for at the very start of a video frame is that one.** In files whose picture runs a few thousandths late, such as many WebMs, it was the one before.

### Effects made with AI

- **Ask an AI app for an effect Dhvani does not have, and it makes it**: a lens flare, a light leak, old tape, fire on the edge of the letters. It writes the effect, sees how it looks and how long it takes to draw, puts it right, and keeps it under a name.
- **They are in Motion's Library, under Effects**, for every project. Click one for the picked layer or drag it onto a layer; its strength, colours and places are in the Inspector, with keyframes and expressions like any other. Right-click a card to delete it.
- **A title carries its effect with it.** The project looks the same on another computer, and stays as it is when the kept effect is changed or deleted.
- **What an effect may do is held to its picture.** It runs on the graphics card, with no way to files, the network or the project, and code that would never end or take too long is refused before it runs. One that fails turns nothing else off.
- **An MP4 is not made without it.** On a computer that cannot draw an effect, the export stops and says which one and why.

### The plain zip works with AI apps

- **Claude, Codex, Antigravity and Cursor can start Dhvani's tools from the zip bundle** (`dhvani-x.y.z.zip`). Files they need were left out of it, so they stopped at once. The Windows, Mac and Linux apps always had them.
- **A file for expression tags was missing there too**, and is in now.
- **Motion titles from an AI app need Node.js 22.18 or newer in the zip.** With an older one the AI app is told so; everything else works from Node.js 20.

### Auto-fix no longer freezes the window

- **Auto-fix works beside you, not in front of you.** On a long dub it held the whole window still, 39 seconds on one of 1,471 lines. It now runs in the background: its button shows it is at work, and you can go on editing. A line you change meanwhile stays as you made it, and nothing moves under a line you are dragging.
- **It is done much sooner.** Each try measures only the lines it touches, not the whole dub. What it changes is the same as before.
- **An export, or an AI app's next command, waits for it**, so neither gets the dub half done.

### The right format for each kind of video

- **A format says which videos it is for.** The Formats window has a new line, For which videos, such as "question and answer reels". Formats saved before are as they were, with the line empty.
- **Chat in Video edit knows your formats.** Say "make this a Satsang reel", in any language, and it goes on the video; give the title's words in quotes and they go in too. Say only what kind of reel it is, and Chat takes the one format that is for it, and says which. When none or several could be meant, it puts nothing on and asks you.
- **Nothing of it stays until you press Keep.** Undo all, or the × beside the format, takes it off whole. Saving a format is still done on the Format page.
- **Claude, Codex and other AI apps pick a format the same way**, and can save and change what it is for.

### Motion: the first code expression

- **The first `js:` expression no longer fails on a slow or busy computer.** Each one has 20 ms, and the first also paid for its engine starting, which could take all of it. The engine now starts before anything is timed. The limit is the same, and code that never ends is still stopped.

### A sentence is never cut in the middle

- **A long pause no longer cuts a sentence in two.** Natural and Full translated the part before and the part after apart when the speaker was quiet for more than 2.5 seconds, and neither made sense on its own. The sentence is now written whole, across up to 10 seconds of silence, and the voice still stops where the speaker did. A transcript with no full stops is still parted at such a pause.
- **A full stop the transcription put in the wrong place is passed over.** "If you do not know. How to handle your own mind." is one sentence, and it is translated as one. Natural and Full read the talk for such stops before they write, in one short call. Fast only passes over the ones a small letter follows. Your transcript itself is not changed.
- **An SRT file translated through an AI app is written by whole sentences too**, like a dub in the app, and cut onto its subtitles after. Its times stay as they were, and so does the style around a subtitle, like italics or its place on the screen.

### AI apps see the picture

- **An AI app can look at the project it is editing.** It asks for up to eight moments and gets them as pictures, made by the MP4's own maker: texts, motion titles, clips, transitions, looks and captions, as the MP4 will have them. Until now it had to export an MP4 first to see its own work. With each picture it hears which caption, texts and clips are on screen then. Stabilise is not in these pictures.
- **It knows what Motion can do.** Solid 3D letters in marble, glass, wood or metal, fire, smoke, water, sparks and confetti, bending and pinning, the camera with its depth of field, and code for a setting were all there, but AI apps were never told. Each now has its settings and an example that works as it stands.
- **What Dhvani does not know is said.** An effect, a setting or a material that does not exist used to be left out without a word; the AI app now hears its name and what there is instead.
- **A motion title from an AI app can take a tall picture's shape**, so it is not small in a 9:16 video.

### The best sync, found by itself

- **An AI app can now find the best sync settings for a dub.** Ask Claude for the best sync: it tries many settings on the voice you already have, measures every cue inside every line, and keeps the closest. No line is voiced and no word is changed. If the dub does not come out better, the one before comes back.
- **The sync report looks inside the lines.** A line could count as in sync by its first word while its last part was seconds away from the speaker. Those lines are listed now, with how far off each part is.
- **Sentences end where their lines do.** An AI app can divide the script over the lines again, word for word the same, so the dub finds its place after each sentence.
- **A line's words are timed once.** Syncing again with other settings no longer pays ElevenLabs to time the same voice again, also after a restart.

### Playing never stays stuck

- **When the computer's sound stops answering inside the app, Dhvani starts it again by itself** and plays on from the same place, after about two seconds. Play used to show as on while the time stood at 0:00 and no video played in any project, until the page was loaded again. The problem report now says when it happened.

### A voice you pick stays

- **Dub & sync and Auto cast never change a voice you picked**, whatever language it was made for, and on Sadhguru too. Dub & sync used to change a Sadhguru voice of another Indian language for the dub language's own, even one just picked by hand. Speakers you picked nothing for still get a voice by themselves.
- **Each project keeps the main voice you picked in it** and brings it back when you open it. Picking one in another project no longer changes it here.
- **Keep for a speaker**, in the Cast window: a voice that is already there, but that you did not pick yourself, can be made yours with one press.
- **A speaker you set to Man or Woman gets such a voice**, also when the original was heard as the other.

### Fit to the voice's speed: always there

- **A translation made before a voice is picked is held to its time too.** It is sized for the speed voices usually have in that language. Until now it had no length to keep to, and the dub came out with lines too long for their place. The switch on the Translate card used to hide until the voice was measured; it is always there now, on unless you turn it off, and it is in the Re-translate window too.
- **A line still too long goes back once more to be said shorter**, in Natural and Full. A shorter line that loses meaning is not kept.
- **What still runs long may play up to 1.15× faster**, pitch kept, when Auto-fix runs after Sync. It was 1.08×. A stretch limit you picked yourself in Sync settings stays, and no line is slowed down more than before.
- **Time first and Meaning first are one now**, with nothing to pick. Each line stays in its time and keeps every idea, and uses the silence after it when there is some, leaving a breath before the next line.
- **Off, none of this happens**: lines keep their natural length. A script you pasted is never reworded either way.

### Cleaner words in a translation

- **No letters of another language inside a word.** A model now and then slips a Hindi letter into a Bengali word, or the other way round. The app puts it right by itself, sends a whole word in the wrong script back once, and marks the line in Review if one still stays.
- **"Introvert" and "extrovert" are said in English**, as people say them, not with a written word like অন্তর্মুখী, in all 12 dub languages. The written word stays where the speaker means turning inward, or where your own style asks for it.

### Hindi, written one way

- **A Hindi translation always says "वो"**, never "वह" or "वे", and writes borrowed words without the dot: जरूरत, सिर्फ, खास. ड़ and ढ़ keep theirs (लड़का, पढ़ना). It holds in Natural, Fast, Full and 3-Step Script and in every style: the prompts ask for it, and the app makes sure of it after. No other language changes.
- **Check grammar, Check meaning and flow, and a line said shorter or longer** keep to it in a script written that way. A script you pasted, or a Step 3 you wrote yourself, keeps its own spelling.

### Audio edit: lines, video and Mixer on one page

- **The lines and the video sit over the timeline.** Every line shows its original and dub words side by side; the words are underlined as they are said. A click goes to a line, a double-click plays it. Lines, Meters, Video and Mixer each open and close from the top row, and the bar between the two halves drags.
- **Mixer opens from its button**, with a fader, mute, solo and meter for the original, the dub, each speaker and each audio track, and the level of everything together.
- **The page fills the window.** Speakers' tracks share the height evenly; when there are more tracks than fit they scroll, with the ruler and the original kept in sight.

### Review: Fit on a button

- **How each line fits its time shows only when Fit is on** (the timer icon over the list, in Cues and Script). Too long, tight and ends early used to be marked all the time in Script, and in Cues a guess came up under the lines and went as soon as the real fit was worked out. With Fit off no line has a coloured edge or a row of its own for its fit; its buttons still come on hover. Off at first; the choice is kept.

### Menus that open smoothly

- **Dropdowns, dates, colours, the project list, View and Hints in Review, and the panels that open from a button** grow out of their button and fade out when closed. They used to appear at once: the motion they asked for was never in the app.
- **Sync report is beside Sync again**, as a quiet button, with its amber dot when something needs a look. Over the timeline there is only Audio edit and Video edit.

### An AI app's work, shown where it happens

- **Its own track in Video edit**, under the dub: dashed for what it will do, filled for what it did, solid for a question. One line over the timeline says what it does and why, with Pause and Stop. Outside Video edit the same is in the small panel.
- **Every change can be put back alone**, or all in one step; one you changed since is left as it is. Hold: before shows the picture as it was (the sound stays), Show each goes through them, Keep clears the track. A whole new dub is gone back to from the history.
- **Two new tools for AI apps**: `dhvani_app_plan` shows the steps before they are done, and one you take out is not done; `dhvani_app_ask` asks you with buttons over the timeline while other work goes on.
- **An MP4 for an AI app is made without the Export window**, so you can work on. Its line shows one true percentage and no longer says finished while the file is still being made; Stop ends it.

### Chat in Video edit

- **Say what should be on the video, and it is made there.** Chat is the first page of the rail, with the Inspector open beside it. One sentence can ask for several things: a new picture, a slow zoom, words on top. They go on the line at the playhead, or on the line or time you name.
- **Pictures are changed by saying so**, by sending the picture itself to the picture model. Every change is a version to go back to; Compare shows before and after either side of a line; Mark a place limits the change to it; a picture of your own can be given to go by. The video's own frame can be changed too, and lies over the video as a still.
- **Nothing is in the project until Keep.** Drafts are dashed on the timeline and can be changed in the Inspector or taken back one by one. Keep is one step to undo. Drafts not kept are gone when Dhvani is closed.
- **What could not be done is said**, and the face and body of people in a picture are never changed.

### AI apps

- **Nearly everything in Dhvani can now be done from Claude, Codex, Antigravity and Cursor.** Twenty-one new tools: V1's pieces and effects, EQ, compressor and master, Fit to Fill and Replace, takes of a clip, backwards, render in place, timelines and nested timelines, cutting by words, pauses and filler words, Story, My style, Memory, Say it, the voice changer, Check grammar, the original transcript as a file, Learned from your scripts, a dub from a YouTube or Drive link, ClickUp, the archive, and a project's name. Deleting a project stays yours to do.
- **Looks and Screen text do more there too**: a look on only the person or only the background, sharpen, vignette, grain and blur, Smooth Cut, and finding the words in the picture without opening its page first.
- **A command is never done twice.** After many commands in a minute, an answer could be turned away, and the window did the same edit again.
- **The first command after the window is reloaded is answered at once**, not ten seconds later.
- **A cut on V1 no longer shortens it** when its pieces were moved past the end of the video.

### Meaning, natural flow and pauses

- **Check meaning and flow**, beside Check grammar in Review, for any script in any dub language, whoever wrote it. It reads each line against the original and shows what was lost or changed, sentences built in the original's word order, and pauses that fall inside a phrase. A fix is offered only after a second read found it says exactly what the original says; nothing changes until you accept it. It uses your text model, and runs only when you ask.
- **Pauses inside a phrase are found for free**, in all twelve Indian dub languages: between a word and its ending, a possessor and what it has, a day and its month. The fix moves words to the line beside it and changes none.
- **QA says what nobody checked.** Meaning and natural flow are Not checked until every line was read as it is now, and an edited line goes back to it. What the translation itself was still unsure of is listed there too.
- **AI apps are told as well.** They can run the same check, and QA and Dub & sync tell them how many lines nobody has read against the original.

### Your projects

- **The project worked on last is on top.** The list goes by the date each row shows; before, it went by the date the project was made. The Newest first button turns it the other way round until the window is closed.

### Review

- **The Script view is one document.** Select across lines and paragraphs, cut, copy, paste, delete and drag, as in any document; before, every sentence was a box of its own. Words stay on their own line's time unless you move them.
- **Move a line before or after another.** Drag it, cut and paste it between two others, or Alt + Shift + ↑ / ↓. The lines it passes move over, so none is left without words. Next to another speaker's lines nothing moves over: the words go only into the line you drop them in.
- **Undo takes back a cut, a paste or a move in one step**, and the caret goes to what came back.
- **The bar of signs under the script is gone.** Right-click has cut, copy, paste, move, play from this line and the on-screen keyboard; the keys are under Shortcuts.

### Problem report

- **It tells of video now.** A video that does not open, stands still while the sound plays, or stutters is written in the problem report, with its codec and size and whether the file could be read. The file's name is left out.
- **What decodes video on the computer.** The graphics card, its driver, and for H.264, HEVC, VP9 and AV1 whether the graphics card or the processor plays it.

### Sound

- **Music is never turned down by itself.** Lower it while the dub speaks was on in every project; it is now a switch on the Music and the Original, off until you turn it on. Projects saved with it on open with it off, unless its amount was set by hand.
- **One loud moment no longer lowers the whole dub.** A dub in one voice that peaks over 0 dB is kept as loud as it was set, in a 32-bit float WAV, as a dub in several voices already was.

### Dub many

- **Several files into several languages, start to finish.** Under the drop area on the first page, and in Tools and settings. Files go down, languages across; untick what is not wanted, see the credits and the time, and start once.
- **It works by itself.** Each file is transcribed once, whatever the number of languages. Voices are picked by who speaks, Sadhguru always in Sadhguru's voice, or pick the men's and women's voices yourself. Then the translation, Dub & sync, Auto-fix, a last check, and the MP4, WAV, SRT and project file in a folder beside the source.
- **Nothing over your credit limit.** A dub that would pass it is not voiced; raise the limit and it goes on.
- **Stop for my check**, if you like: each translation waits to be read and changed before it is voiced.
- **To hear.** Only the lines Dhvani is not sure of, original and dub side by side: say it sounds right, or have it read again in the same words. No word is ever changed.
- **From Claude, Codex, Antigravity and Cursor too.** Name the files or a folder and the languages in one message: the app shows the credits and the time, asks once, and Dhvani makes them all, also when the chat is closed. Several AI apps can ask at the same time, each with its own settings and limit.
- **One that stops does not hold up the others**, and it goes on after a pause or a restart without paying again for lines already voiced. Close the window and it works on; the header shows how far it is.

### Export

- **One Export window with its tabs at the top.** Video, DaVinci, Subtitles, Dub audio, Cut list, Project and Queue slide from one to another, and the window grows or shrinks to each. Before, every tab was a window of its own: the screen blinked and the window jumped at each click.
- **What you typed or picked stays.** A file name, a preset or a setting is kept while you look at another tab, until the window closes. An MP4 being made goes on, with a ring on its tab, and the other tabs can be used meanwhile.
- **Subtitles has the tabs too**, and is still as large as the screen lets it.
- **The pages are laid out anew.** Video shows its presets, picture, sound and save settings at once instead of one long form, with a small still of the video. Every format of the script is on the Project page itself.
- **Keys:** Ctrl + 1 to 7 opens a tab, the left and right arrows go along them, Esc closes the window (it asks first while a file is being made).
- **Set up the archive opens over the Export window.** It opened behind it.

### Voice changer

- **Every line of the dub, with its words.** Pick a voice for each speaker at the left, tick the lines to change, or try one line first. The cost in credits shows before anything is sent.
- **Before and After from the same moment.** Change between them while a line plays (B), as loud as each other. Space plays, the up and down arrows go through the lines.
- **ElevenLabs' Voice Changer v2**, new in December: closer to the voice and to the reading, at the same price, with Accent and Melody. The older one is in the list beside the window's name.
- **To check.** Lines that came back much longer or shorter, or with a word missing (it says which), are listed on their own: keep them, change them again or put the old voice back, one at a time.
- **Changing a line again starts from the voice it was dubbed in**, not from the changed one, so nothing is lost by trying other settings.
- **Effects go on lines too**, and keep their length: Deeper made the dub 22% longer and Brighter 18% shorter. Whisper and Robot are made anew, and an effect no longer clears Audio edit. They are free.
- **Less is stretched.** A line that came back a hair longer or shorter is fitted in the quiet at its end. A very short line is sent with the speech around it, so it sounds like the rest.
- **One line that fails no longer stops the others**, a busy ElevenLabs is asked again, and lines already changed go into the dub while the rest are made. The whole run is one Undo.
- **Recordings and videos over 5 minutes work**, changed in parts cut where it is quiet. A changed recording can become a project of its own; it no longer takes the place of the open project's sound.
- **Fixed:** a result from one project offered in another; no way back to the dub after another file; the microphone left on after the window closed; the dub's own voice picked from the start; a count of every line when only one was changed.

### First page

- **Start a dub from a YouTube or Google Drive link.** Paste it under "Drop audio or video here" (or press Ctrl + V anywhere on the page, or drag it in). Dhvani shows the video, downloads it, and transcribes it when "Transcribe when it is in" is on. YouTube comes in 4K, 1080p, 720p or as sound only, always with the video's original sound, not an auto-dub.
- **Drive files come as they were uploaded**, when they are shared with "Anyone with the link". A folder's link lists its videos to pick from.
- **A download that is cut short goes on from where it was.** You can open another project while it runs; the new one opens when you come back to the first page.
- **Nothing to install for links.** The part that reads YouTube is downloaded once, by itself, for videos from ClickUp tasks too.

### Video edit

- **An animation goes on every caption you picked.** With the whole SRT picked (Ctrl + A, a box dragged over it, or Pick every caption), an effect or a caption style went on the last caption alone. Now it goes on all the picked ones, and the Library says how many before you click. Several texts picked together work the same way.
- **Click Captions at the left of the ST1 track to pick them all.** An effect dropped between two captions on the track goes on every caption too.
- **After Ctrl + A, a click on one caption, text or clip picks just that one.** The click did nothing while the dub was picked with it.

### Voices

- **One Cast window for every speaker.** Click a speaker's voice, All voices in the Cast, or Change in Dub settings: the speakers at the left, and at the right every voice there is, yours and ElevenLabs' library together (over 29,000). Nothing is left out: voices that speak the dub language and are of the speaker's gender only come first. The small list that opened under a voice, with 9 of 1,070 voices in it, is gone. Order by best for the speaker, most used or newest; filter by language, man or woman, age, style and where they are, each with its count. The arrow keys go down the list and play each sample. After a pick, the next speaker without a voice opens.
- **Text to speech, Voice changer and Voice settings list every voice too**, in the same window. With several speakers, the voice changer shows them all at the left and who each is changed into.
- **A voice another speaker has comes later in the list**, so two do not end up sounding alike by accident.
- **Voice search finds every voice.** "Indian voices only" was on from the start and hid the rest from a search without saying so: 120 of 228 Sadhguru voices on one account. A search now looks through all of them and puts Indian ones first, and says how many matches the other filters hide.
- **Search ElevenLabs' public library too.** Its voices are in the same list as yours. Play one, then Add and use puts it on your ElevenLabs account.
- **Search understands what you type.** A language ("hindi" found 136 voices, now every one that speaks it), man or woman, age and style together, in English, Bengali or Hindi: "hindi মহিলা calm". Names are found by their sound (sadguru), in another script (সদগুরু) and with a slip of the keyboard. Paste a voice ID or an ElevenLabs link to go straight to it.
- **The voice list loads in about half the time**, and a search does not wait for it.

### Transcribe

- **No language menu beside Transcribe audio.** The spoken language is always detected from the sound. The menu kept the last language picked in any project, and changing it after adding a file did nothing, so an English video could be transcribed as Assamese.
- **Someone who speaks only once is their own speaker.** A questioner who asks for 4 seconds before an 8-minute answer was counted as the person answering, though ElevenLabs had told them apart. Now only a few stray words are folded into the speaker around them.

### Voices

- **Dub & sync picks the voices still missing.** A speaker with no voice is heard first and gets a man's, woman's, child's or crowd's voice, from your last dubs in that language when there is one. Before, they were read in the main voice. A voice you picked stays, and so does a speaker you handed back to the main voice.
- **Man or woman is told without the AI model too.** When the model cannot be reached or its budget is spent, the height of the voice says which, on this computer.
- **Voices follow the dub language.** A Sadhguru voice made for another Indian language, or a voice Dhvani picked before you changed the language, is picked anew before the first dub.

### Export subtitles

- **A large window again.** Settings, subtitles and the video stand side by side, as before 22 December, and Export's list at the left is now one small Other exports menu at the top. On a full-HD screen about 15 subtitles show at once, not 2 or 3, and an upright video is four times as tall. The video's column is as wide as its shape needs, so the words get the rest.
- **The settings are arranged anew** and all show at once, with no scrolling on a full-HD screen: Preset, Lines, Timing and Text, one setting a row. Each preset is a small picture of its lines, and your own are under Saved with their save, import and export. Click a number to type it. What a setting does shows when the pointer rests on it, and a reading speed limit so low that nearly every subtitle is marked turns amber and says so.
- **A Settings button** puts the settings away for more room and is remembered. On a small window they start put away.
- **The settings are no longer cut off half way down.** In the Export window their list stopped at half its height, with nothing below it.
- **Rows are straight on Compact spacing.** A subtitle's times sat a few pixels below its words.
- Save to, the filters and the buttons at the foot each share a row with what was beside them, so more subtitles fit.

### Icons

- **Every icon is sharp.** On Compact spacing icons came out at part of a pixel (11.2 px), so their lines blurred. Each one now has a whole size at every spacing, and its lines are fitted to the screen's pixels.
- **A calmer, fuller look.** Icons have a thin clean line with a soft inside of the same colour, deeper on what is picked.
- **New marks on the left of Video edit and Motion.** Media, Titles, Effects, Captions, Color, Audio, AI tools and Motion are drawn anew, and the Inspector's Effects and Color tabs use the same ones.

### Updates

- **One restart always opens the newest version (Windows).** While an update waits for a restart, Dhvani keeps looking, every half hour instead of every four hours. A newer version gets ready quietly, takes the waiting one's place, and the one never opened is deleted. Restart now looks one last time: if something newer just came out, it gets that first, with a button to open the ready version or go on working instead.
- **No empty update offers.** A new version is offered only once the file for this computer is in the release, so a Mac no longer hears of an update it cannot download yet.
- **A click on the desktop icon no longer counts against an update.** Three clicks while Dhvani was open and an update waited made the next start stay on the old version.
- **Old versions in use are left whole.** A version folder an AI app still runs Dhvani's server from is no longer half deleted; it goes at a later start.

### Review

- **A large player.** The video beside the script takes its own shape: an upright one fills the column from top to bottom with no black sides, and the script gets the width it does not need; a wide one gets about half the page. The line being said has a place of its own under the picture, in both languages, larger where there is room, and the picture stays still as the lines change. Drag ↔ to resize it, double-click to go back.

### Dub & sync

- **Subtitles no longer lose words a copied piece says.** When part of a line was copied (Alt + drag or paste) and its own piece taken away, its words were missing from the .srt, the captions and the DaVinci export. They are there now, at the copy's time; a copy that only repeats the line still adds nothing.
- **A retake's new words go everywhere.** Using a take in other words now also changes subtitles edited by hand, and a copy retaken on its own changes the script too. Only the words that changed change: the other rows and anything edited by hand stay, and one Undo takes it all back. The original's transcript is never touched.
- **Dub & sync starts the dub at once.** The window that listed lines too long for their place, and looked for shorter wordings before anything was voiced, is gone. Auto-fix brings lines in after the dub, as before, and no word is changed.
- The backend log keeps one line per sync with how many lines came out in sync.
- **Auto-fix runs by itself after Sync.** It is on unless turned off in Sync settings, costs no credit, changes no word, and one Undo takes it back. It does not run after Sync changed lines only, where no other line may move. Its own changes no longer count as hand edits, so Sync again doesn't ask about them.
- **One late line no longer makes the next ones late.** Auto-fix places lines that run into each other as one run, shortens the ones that overrun a little (a line may now be stretched up to 8%, was 5%), and lets a line pushed off its time go all the way back to it. Lines that fitted before still fit.

### Video edit

- **Cut the video by its script.** A Script panel, first on the left of Video edit, shows what is said as text. Drag over words and press Delete, and V1 is cut there; the same on a word already cut puts it back. A cut is an ordinary cut-out piece of V1: it shows on the timeline, playback jumps over it, one Undo takes it back, and the MP4 and DaVinci leave it out. Nothing on the timeline moves.
- **Original or Dub.** The words to cut by are the dub's, as the MP4 says them, or the original speaker's. Cutting by the original says how many words of the dub would go with it.
- **Pauses and filler words with one button.** Pauses cuts every stretch where nobody speaks, longer than you set, and leaves a little beside each word; the quiet before the first word and after the last stays. Filler words finds um, uh, "you know" and the like in the original voice, each kind can be left in, and one said while the dub talks is left alone.
- **An MP4 with hundreds of cuts.** With about 200 pieces cut out of V1 the MP4 could not be started on Windows, and past 500 the rest were quietly left in, in DaVinci too. Now all of them are cut, and a video with many cuts is joined faster.
- **Nothing lies over the steps in the top bar.** What In, Out and V1's cuts keep, the button to keep the whole video, and how many captions are left out moved to the line at the foot of Video edit, beside the MP4's length. In every step, when the bar's right side needs more room the steps move left for it instead of being covered.
- **A calmer top bar on Video edit.** It keeps the project, the steps, Undo, Redo, ⋯, Archive, Tools and Export. New dub is in the project name's menu, the languages and length show when the pointer rests on the name, and the balance is a dot that turns amber or red as it runs low; a click opens it as before. Running work, errors, missing setup and lines changed since the last sync are still written out.
- **A tidy Texts page.** Text looks and your own presets each sit under their own head, with the same list of kinds as Titles and Effects. The words you type at the top show in every card and go with the one you click, and pointing at a card shows it on the picture. Cards can be dragged onto the timeline, and there is one Lottie button.
- **Motion titles live in Motion only.** The 3D, animated and glitch titles were in Titles too; they are now only in Motion's own Library, and the ones you keep are there under Mine. A new title opens on the ready ones, and the one you click takes its place. A motion title takes the picture's own shape, so it fills a tall video, and adding a title no longer jumps to another page.
- **A motion title shows as soon as it is added.** Picked while paused, a motion title or Lottie was drawn at its first frame, which is often empty, so a click on a 3D title seemed to do nothing. It now shows from the moment it is in.
- **The mouse wheel moves the timeline again.** Zoomed in, the wheel over the ruler, the clips or the sound goes back and forth in time, as in Audio edit. Over the track names it moves the tracks up and down.
- **Icons.** Titles has an Icons page with 5,654 icons (1,373 of them filled too), found by typing in English, Bangla or Hindi. Click one for the playhead, drag it onto the timeline, or put it beside the picked text, where it comes in with the words. An icon has its own colours, line thickness, size, plate, shadow and glow, takes every text animation, and can be drawn on like a pen. An .svg of your own works the same way.
- **AI apps can do all of it.** An AI app connected to Dhvani can build an animation layer by layer for a text or for every caption, put on any of the ready ones, find icons by name, and place one on its own or beside the words.
- **Draw on in the Animation builder.** A new layer that draws letters or an icon like a pen, then fills them in.
- **Build your own text animation.** A text's Animation tab (and All captions) has an Animation builder: a way in, a movement while it shows and a way out, each made of layers. A layer moves one thing (opacity, place, near and far, size, width, height, turn, 3D turn, slant, blur, glow, colour) from one value to another; drag its bar for its time, pick or bend its curve, or let every letter get its own value by chance. Letters, words, lines or the whole text go in turn, from the start, the end, the middle or the edges. Joined letters (ক্ষ, न्ति) stay whole. My presets keeps it for any project.
- **243 new text animations**, all open to change. Effects has three new kinds: Ways in (120), Ways out (92) and Emphasis (31). One of each can be on together, on texts and on captions, and one click opens its layers in the builder.
- **Smoother moving text in the MP4.** Many pictures of an animated text or caption were held twice as long as they should be, so it moved in small jerks; now every step is its own picture. A text turned in 3D has clean edges, not saw-toothed ones.
- **Copy animation copies the whole graphic.** Not only the words: the bars, lines, discs, rings, logo and particles of a reference's lower third or title card come apart into layers, each moving as it does there, and go on the timeline with a clear background in your own words. Compare it side by side, by a wipe or by the difference; change any layer's motion, curve, colour, size or place; put it as one clip or a track for each layer.
- **SRT switch on the timeline.** ST1 has a named on/off switch, a single line can be turned off with a right-click, and a subtitle moves up, hides or stays where a copied animation lies over it. The .srt file is never changed.
- **Animated titles move in the preview.** A motion title stood still in the preview until something else on the picture changed, and in clips made for DaVinci; now each of its frames is drawn.
- **"Exact" in Copy animation is measured.** It always said 99%; now it says how alike it really plays, and a bar passing behind a title is no longer taken for the title moving.
- **One page, one rail.** The seven tabs at the bottom are gone. Media, Titles, Effects, Captions, Color, Audio and AI tools open from the rail at the left; a second click puts the panel away. Opening a panel no longer changes the timeline.
- **Effects are one tree, as in DaVinci's Effects Library.** Text animations, Clip effects and Transitions open to their own kinds at the left, and what they hold is a list of thin rows (or cards, with the button in the panel's head). Each small picture shows the moment that tells its animation apart. In a narrow panel the tree is one dropdown.
- **Effects pictures read at a glance.** No animation's small picture is blank or cut off any more, and ones that show their way out (Fall Off, Blast Out) are pictured leaving. Choices in the Inspector (Leave like, Mood) are never cut to a letter, the Animation list is grouped by kind, and Video edit's scroll bars are thin and grey.
- **A clean Media bin.** One bar over the files: what shows (a kind or a bin), sort, cards or a list, more, and Import. A file is its picture, its name and one quiet line; bins, keywords, relink, add to the end and remove are in its right-click menu or its ⋯. The search also finds files by keyword and bin, and Esc closes right-click menus.
- **Effects for clips are in the Library.** Click Green screen, Glitch, Camera shake, Stabilise and the rest, or drop them on a clip, and their settings open in the Inspector.
- **Color wheels.** Lift, Gamma, Gain and Offset are wheels. Wide opens the wheels, curves and scopes side by side under the picture.
- **Inspector tabs regrouped.** A clip has Video, Effects, Transition and File; a text has Text and Style apart; a look has Look, Curves, Nodes and Window. The sound's settings are all under Audio.
- Layouts, panels on another display and the cut list (EDL) are in the top bar's ⋯; Source viewer and Multicam are in the Viewer's ⋯.
- Favourites are gone from the Library.
- A title made in Motion opens from Motion in the rail, or by a double-click or right-click on its bar. The button inside its Text settings is gone.

### Audio edit's playhead

- **Scrolling back no longer jumps forward.** Once the playhead met the right edge, the timeline sprang on a page by itself, even when stopped, so the lines before it could not be reached by scrolling. It now stays where you put it; only playing over the edge turns the page.
- **Zooming while playing keeps the playhead in sight.** Ctrl + wheel then zooms about the playhead, not the pointer, and the timeline goes on following it. The same in Video edit.

### Sound in Video edit

- **Every track has its own sound.** Audio › Mix opens on Dub, Original, Music or Master. Each track has a level and left to right, Clean up (noise, hum, echo, de-ess, low cut, gate), a five-point EQ and a compressor. **Listen and set** hears the track and sets Clean up to suit it. Everything starts off.
- **What plays is what the MP4 gets.** The preview and the MP4 run the same sums, dips under the dub, limiter and automation included. **Without** plays every track as it came, to compare.
- **Loudness while it plays.** The Mixer and Master show LUFS for the whole, the last three seconds and the peak.
- **Wide** lays the mixer and the picked track's settings side by side under the picture.
- Sound settings of earlier projects move over: level, high-pass and gate to the dub, EQ and compressor to the master.

### Effects on the video itself

- **V1 has its own effects.** Pick V1 (or put the playhead where no clip is over it) and click Green screen, Glitch, Motion blur, Camera shake, Stabilise or Speed ramp. They go on one V1 piece or on the whole video.
- **Behind V1's green screen** goes a colour or a picture of yours.
- **A speed ramp on V1 keeps its length**, so the dub, captions and clips stay where they are.
- **Color on one clip.** A clip's new Color tab gives it a look, wheels and curves of its own, which move, cut and copy with it.
- Motion blur and Camera shake for V1 moved from its Video tab to its Effects tab.

### More in Video edit

- **Colour.** Hue curves change one colour without the others. A window can be an oval or drawn by hand, soft at its edge, and grade what is inside or outside it. Auto balance takes a colour cast out, and Match gives a shot the colours of the one before it or of the playhead's frame.
- **Play backwards** on a clip, its sound too. Off again puts the file back.
- **Slow motion** can blend its frames or make new ones between them (in the MP4; it takes much longer).
- **Match frame** (F) opens the frame at the playhead in its own file; **Find in Media** shows a clip's file in the bin.
- **Subclip** in the Source viewer keeps In to Out in the bin as a clip of its own.
- **HDR videos** come out in normal colours instead of grey. Project › Output can leave them as they are.
- **A volume line on the dub's lines**, as added sounds had: pick a line, Alt + click the yellow line for a point, and drag it.
- **Record a voice-over.** The microphone button counts 3, 2, 1, plays from the playhead with the words over the picture, and puts the recording on a track of its own, where it was said. Nothing is done to the sound. Change voice sends it to the Voice changer.
- **Sound effects.** Audio has a page of ready ones (whooshes, hits, risers, clicks, bells), and makes others from a description with ElevenLabs credits; the cost shows before you press Make it.
- **Several timelines in one project.** Click the timeline's name over the picture: New, Duplicate, Rename, Delete. The dub, the captions' words and the Media bin are the same in all; clips, texts, looks, sounds and the mix are each timeline's own.
- **Bring in XML or EDL** from Premiere, Resolve or Final Cut as a new timeline. Its clips find their files by name.
- **Multicam: Sync by sound** finds each camera's offset by itself, and says when it is not sure.

### When something stops working

- **Exit no longer stops a video before you answer.** File > Exit (Ctrl+Q, Cmd+Q) stopped Dhvani's engine before asking whether to keep making the videos in the render queue, so "Keep making them" lost the video anyway and nothing worked until Dhvani was opened again. Now nothing stops until you agree and every project has finished saving. Leaving while Dhvani is still starting no longer shows "Dhvani could not start".
- **One part that fails no longer blanks the app.** The panel, the timeline or the page says it stopped, and opens again with one click; the rest goes on. In the desktop app, a window whose page dies opens again by itself.

### Steps and Export

- **Video edit is a step of its own** in the bar at the top, after Dub (Ctrl + 4). Dub and Review are one click away from it.
- **One Export button and window** on Dub and Video edit: the MP4, DaVinci Resolve, subtitles, the dub's audio, the cut list, the project and the render queue, in one list.
- The dubbed page's Edit is now called Audio edit.

### Motion

- **Fusion is now Motion**, in the same frame as Video edit: the kinds down the left, the Viewer, the Inspector and the timeline under them. Motion in the left rail makes a new title or opens the one at the playhead; double-click one on the timeline to open it; Done, Esc or the Video edit step goes back.
- **The Library shows each finish, effect, light and particle** as it looks, and one search finds them all.
- **The Inspector has tabs for what the picked layer has**: Text, Layer, 3D, Effects and Motion. Changed settings are lit and go back with one click; a number changes when dragged.
- One drag is one Undo.
- **Laid out as DaVinci's Fusion page**: a strip of tools under the picture, Nodes at the left (each layer a chain that merges into MediaOut) and Keyframes at the right; Color and Spline open in the same places. Settings have a slider, a box to type in and a keyframe mark at the right; right-click one for its expression.
- **The video shows behind the title**, playing with it, so what Motion shows is what the video gets. A new title takes the picture's own shape (9:16 too) and its place.
- **3D text**: the light's colour, the sides' own colour, fonts from the list, more than one line, and the anchor's depth.
- **Keyframes in one straight column, as DaVinci's Inspector**: every row ends in ◆ and then ↺, and a section's head has both for all of it. The same in Video edit, for clips, V1 and texts: a text's keyframes are now in its own Transform rows, and the boxes of these rows can be typed in.
- The playhead's line in Video edit runs unbroken from the ruler to the last track.
- **Two viewers**: the picked node at the left, the finished picture at the right. Nodes are dragged where you want them; a wire pulled from a node's right edge makes a layer another one's matte, or puts it in order at a Merge.
- **21 finishes**: gold, chrome, brushed steel and brass, glitter, clear and green glass, white and black marble, sandstone, teak and more, with a round or straight-cut edge. A second light, an edge light, and a floor with a shadow and a mirror picture.
- **12 ready 3D titles**, the same in Hindi, Bangla and every other script: Glass, Gold on a mirror, Marble, Carved wood, Stone, Gold glitter, Light sweep, Warm and cool, Letters turn in, Letters drop, Words fly in, Name on a bar.
- 3D text fixes: a thin dark line between a letter's face and its side is gone; letters moved, spread or grown by an animator are no longer cut off; a directional light now comes from where it is placed; a layer made 3D gets its Z settings; the box round a text fits it; long lines whose letters turn one by one draw several times faster.
- Keep in My animations asks for its name in the window, so it works in the desktop app too.
- Home, End and Shift + Z no longer move the timeline behind Motion.

## [1.6.9] - 2026-12-21

### Video Edit and Motion Studio

- Save three workspace layouts, move the Library and Inspector to another display, search keywords and relink media in batches.
- Generate session proxies, cache upcoming motion frames while paused and use hardware decoding for supported proxy jobs.
- Nest compound clips, roll edits and switch multicam angles with number keys.
- Track planar camera motion and rectangular colour windows, mix Fusion branches and apply parallel colour corrections.
- Export with noise reduction, multiband compression and recorded gain automation. Queue multiple presets or export single-track CMX edit lists.
- Windows direct exports can process the dub with one trusted VST3 effect at its default settings. This optional feature requires a separate Python environment with Pedalboard.

### Optional Windows audio host

Run these commands in PowerShell with Python installed to set up the optional host.

```powershell
$hostDir = Join-Path $env:LOCALAPPDATA 'DHVANI\audio-host'
python -m venv $hostDir
& "$hostDir\Scripts\python.exe" -m pip install --only-binary=:all: pedalboard==0.9.26
```

Only load plug-ins you trust. Effects run as native code under your Windows account.

## [1.6.8] - 2026-12-21

### Video Edit and Motion Studio

- Edit with source and timeline viewers, media bins, relinking, multicam picture cuts and a compound clip timeline.
- Build 3D titles with lighting, particles, masks and keyframes. Connect and merge effect branches in Fusion.
- Use GPU effects on supported devices and cache motion frames during preview.
- Stack colour grades and isolate hues. Monitor dub gain, EQ and compression, then apply gain automation on export.
- Open Deliver from Video Edit to select an export preset or queue a render.

### Video edit

- **Library and Inspector run full height, as in DaVinci Resolve.** A button in each panel's head runs it down beside the timeline, or back above it; the choice is kept.

### Timeline

- **The timeline follows the playhead off the edge.** During play, a playhead that runs off the right edge turns the page, as in DaVinci Resolve. This now happens even after a scroll or zoom by hand.

### Video edit

- **Video and audio tracks scroll separately.** Drag the divider to give either side more room. Double-click it to restore an even split. Video tracks grow upward and audio tracks grow downward.

### Updates

- **A slow update download moves to a fresh connection.** When the speed falls below 3 MB/s, or far below the best this download has shown, or nothing arrives for 20 s, DHVANI drops the connection and carries on from the bytes already saved, instead of starting over. A restart is no longer needed to speed it up. The log notes each fresh connection and the download's average speed.

### Video edit

- **Regenerate in the dub language.** Right-click a clip and choose **Regenerate in <language>…** (for the main video, right-click V1's name and choose **…at the playhead**, then drag the box over the part). DHVANI cuts it into shots, reads what each one shows and the words written in it, with those words in the dub language. **Regenerate** makes each shot again with the video model from its own first frame, on the track above; the old video stays under it. **Shots…** opens a window with the old and new shot side by side, **Again** and **Use the original** per shot, how to make it, and who writes the words (DHVANI over the shot, or the model). Subtitles burned into the video are found apart and left out, since the dub has its own captions; one click marks a word as a subtitle or as part of the picture. New shots are silent, so the old sound plays on. Everything is saved with the project.
- The track height panel shows whole: wide enough for its text, and above the time ruler.

### API settings

- Image generation and Video generation show live gateway status, response times and searchable models. Use **Try it** to generate and preview an image, video or animation with its saved settings.

### Review

- **The video beside the transcript.** Before there is a script, a project with a video shows it small on the left, playing on the transcript's clock, with the line being said under it; a click on a line plays from there. The transcript sits in the middle and Get the script on the right.
- **Translate and Paste script stand out.** Each has its own coloured card and a large button, so both are in view without scrolling.
- **Paste script keeps cues aligned.** The original and the matched script stay in fixed columns, or stack on narrow screens. Longer lines expand for editing, and the match and apply buttons stay within reach.
- **Play on the video.** With the video beside the lines, play, pause, skip and speed are on the picture itself, and the bottom play bar is gone. The picture is bigger, and under it shows only the line being said.
- **Edit buttons in the lines toolbar.** Split, Undo, Redo, History and Back to the first translation sit as icons at the right of the lines toolbar, with the Timeline switch and ? after them; hover for names and keys. Undo names the edit it will undo. The ? lists the play keys too.
- With the Timeline off, nothing sits under the lines; turning it on brings back the lanes only.
- **Edit a line where it is.** A click on a dub line starts editing it in place, framed by a thin blue line that takes no room; a click outside ends it. **Edit it myself** puts the caret at the line's end instead of opening a box under it.
- **Stacked lines by default.** The Cues view opens Stacked (speaker on the left, time, dub line and original under each other), on every computer once after this update. One line picked after it is kept.
- **No note under a line.** The sentence under a line being reworded, used or kept is gone; its pill and ⓘ still show the fit. A long line kept after asking for a fuller wording no longer says the dub goes quiet for 0.0 s.
- Shorter, Longer and Same length say only "Shorter wording", "Longer wording" or "Same length wording" on hover, here and in Takes.
- **Playheads move evenly.** While playing, every playhead moves smoothly instead of in small jerks.

### Source & voice

- **Speakers is 1 or Automatic.** 2, 3 and 4+ are gone, and Detect is now called Automatic: ElevenLabs counts the speakers. A count saved before is no longer sent.

### Video edit

- **Generate on the timeline.** Double-click an empty spot on any video track (or press Shift + G, or click Generate) and a dashed box holds that spot. Drag the box or its edges to set the exact place and length, then write what to show in the small form on it: an image or a video, a video optionally starting from V1's frame there or from a picture of yours. Keep editing while it is made, several at once; the clip lands in its box. A still fills the picture's shape (reel or landscape) and plays exactly the box's length; a longer video is trimmed to it. On a generated clip, ↻ makes a new take in its place and the take number flips between them.
- **Generate boxes and takes are kept with the project.** Boxes, failed ones and Visual Director suggestions included, and every take of a generated clip come back when the project opens again, and go in the .dhvani file. A box that was being made when Video edit closed comes back with Try again.
- **Clear generation errors.** A failed box says what went wrong in plain words (model not found, key refused, quota, safety check, gateway unreachable, too slow) and what to do, with the gateway's own message under Details and a Copy button. The form lists the image model and the video model on their own lines, and each take says which model made it.
- **Pictures on added clips.** Clips on V2, V3 and up show stills along them like V1, each the frame that plays there; trimming the start slides them along. They follow View (Filmstrip, Head and tail, Name only).
- **DaVinci export with Resolve open.** When Resolve holds a file of the last export, the export goes to a new folder beside it and says so, instead of failing with "open in another app".
- **Video tracks like DaVinci.** Add as many videos as you like on V2, V3 and up; a higher track covers a lower one. Drag a clip up or down to change track (above the top one makes a new track), drag its edges to trim its in and out points, and cut every clip under the playhead with the scissors. Each track can be turned off (eye). **Linked** keeps a clip's own sound moving, trimming and cutting with it.
- **DaVinci export brings the video clips.** Each clip goes on its own V track from its in point, its file copied once; their sound goes on tracks under the dub where Dhvani plays it, at its level. Clips on a turned-off track, and muted sound, go in turned off. Before, clips on V2 were left out.
- The MP4 lays every shown track's clips over the video, bottom track first, from their in points.
- The Video edit timeline toolbar shows icons only; names and shortcuts show on hover.
- The timeline opens in Compact view. Use **View** to show text overlays, sync links, the speaker overview, the script, or clip details. Dhvani remembers the settings.
- **Fit** leaves a little room on the timeline after the last audio or video clip. The space is also visible when you scroll to the end while zoomed in.
- Use Ctrl+F to toggle the Program preview in full screen and Esc to exit.
- Drop a video file onto the timeline to place its picture on V2 and its sound on a separate audio track at the same time. Mute that track with M to silence it in the preview and MP4 export.

### Changed

- **Review translation popup.** In **Script & translation**, pick Natural, Fast or Full and use
  **Re-translate to [language]**. Natural is selected by default for each project. Use
  **Paste script** to open the script alignment editor.
- **Translation mode.** Select Natural, Fast or Full and start it with **Translate to
  [language]**. Natural is selected by default when the transcript is ready.
- **Fast translation.** Use transcript context and the saved translation style to write whole
  sentences in spoken language. Hindi name spelling and meaning checks and Bengali checks for
  common literal phrasing retry only the affected sentences. Longer runs show the latest
  translated batch as a preview.
- **Export for DaVinci, timeline first (Mock B).** The window opens on the timeline as Resolve
  will show it: a timecode ruler with the lines to check flagged, ST1 subtitles, V1 video, a
  track per speaker with each line in place, and the guide (muted). Under it, Picture, Sound
  and Text group the settings, and After export picks Files only, Open Resolve or New project
  in Resolve (the one click, remembered apart from opening Resolve). A one-click export shows
  its steps and what Resolve made in place of the settings. The folder sits in the footer.

### Fixed

- **Export for DaVinci: the original once, and silent.** Resolve's FCPXML import ignores
  `srcEnable` and brings in every stream an asset declares, so the original came in twice (an
  extra picture on V1 under the real one on V2) and its own sound played on A1 under the dub. The
  original's picture and its sound are now separate assets of the same file: the picture on V1,
  the dub from A1, the guide sound last and turned off, as the export window's preview shows.
- **Free Resolve one click: subtitles at the start.** With no subtitle track yet, Resolve's
  AppendToTimeline makes one and ignores the start frame, so the subtitles landed after the
  video. The DHVANI script now adds the track first, and checks that the first subtitle sits at
  the SRT's own time before it reports them on the timeline (otherwise they stay in the Media
  Pool and DHVANI says so).

### Added

- **Open in DaVinci, one click, for the free Resolve (Windows, beta).** With "Open DaVinci
  Resolve" on, Export for DaVinci puts a "DHVANI" script in Resolve's Workspace › Scripts menu
  and runs it. Free Resolve takes no outside scripts, but one run from that menu gets the full
  scripting API (Resolve 21.2), so it does what Studio's one click does: saves the open
  project, makes a new one at the timeline's frame rate and size, imports the timeline and its
  media, puts the subtitles on a subtitle track, opens the Edit page and saves. When Resolve
  shows the Project Manager, DHVANI makes the project there first. If the menu press does not
  reach Resolve, DHVANI says to choose Workspace › Scripts › DHVANI there; the export waits.

- **Translation examples in every dub language.** Each of the 12 dub languages now has its own
  worked examples in the translation prompt: a line kept in English word order cue by cue, and
  the same line said the way a native speaker would, then split over the cues by their length.
  Only the language being translated into is sent, also to the fixes of a full translation.
  Before, every language saw the Hindi and Bengali examples. The Tamil examples are in spoken
  Tamil and say so, so the dub sounds spoken rather than read out of a book.
- **Translation speed settings.** **Thinking** (a dropdown: low, medium or high) and
  **Batches at once** (1 to 8) under **Translation speed** in the setup screen, or
  `TRANSLATION_EFFORT` (also `model`, to leave it to the model) and `TRANSLATION_PARALLEL`. The
  defaults, low thinking and 5 batches, translate much faster; the meaning check of a full
  translation thinks one step more. A gateway that rejects the thinking setting is asked again
  without it.

- **Save the synced dub as MP3.** The synced dub is rendered as lossless WAV, so it always
  downloaded as WAV, even with an MP3 **Audio quality** picked (that only sets the format the
  lines are voiced in). **Synced dub** now has an **MP3** button beside **WAV**: a 320 kbps copy
  at the dub's own sample rate, nothing resampled. The dub itself stays WAV.
- **Export and import a project.** In the Projects window, the export button on a project saves
  it as one `.dhvani` file: the source video or audio, transcript and translation, dub, every
  take, Edit timing edits, speaker tracks, undo history and sign-offs. **Import project** opens
  that file as a new project, on this computer or another, and dubbing carries on from where it
  was without voicing anything again.
- **Undo voice change.** Replacing the dub with the voice changer's **Whole file** mode turns it
  into one file, so Edit timing was disabled until the next Sync. The dub from before is now kept
  with its lines and edits, and **Undo voice change** beside Edit timing puts it back (the new
  voice is dropped). A new Sync clears it.
- **Audio quality, on the Dub step.** Dubs are now voiced as **WAV 48 kHz** by default, instead
  of always MP3 44.1 kHz 128 kbps. If your ElevenLabs plan doesn't allow a format, the dub is
  voiced in MP3 192 kbps, then 128 kbps, and a note says why. The refusal comes before anything
  is voiced, so it costs no credits.
- **Timing protection, in Sync settings.** **Warn** (the default) reports lines that start late,
  as before. **Strict** holds every line within **Latest a line may start**; a line that still
  cannot fit is placed as early as it can go and flagged with what to do. Sync never fails over
  timing.
- **Protect long pauses.** Off by default. Pauses longer than the chosen length (1.2 s to start
  with) are kept clear: lines are not grouped across them, a long line does not borrow them, and
  silence that long inside a line is not shortened. A line too long to finish before one is
  flagged.
- **Breath reduction.** **Remove breaths** now has a slider, so breaths can be softened rather
  than silenced. At 100% the dub is exactly as before.
- **Verify actual word timing.** Off by default. Each line's spoken words are measured with
  ElevenLabs alignment and compared with the original's cue boundaries and line endings; the
  results list what to review. It only checks: the dub comes out the same with it on or off. It
  adds one alignment request per line and needs an ElevenLabs key, also for Cartesia dubs.
- **Fit to this video uses each speaker's own speaking rate** from the previous dub, when that
  speaker has at least five usable lines, and says how many lines used a measured rate.

- **Match source audio, under Enhance emotion.** A new sub-option, on by default, for Eleven v3
  and v4 dubs in one voice. Before voicing, the model listens to the original speaker and tags
  the dub where their delivery shifts: "[explaining, calm, slow]", "[sentence-build pause]",
  "[concluding, firm, falling pitch]". The tags come from the performance score in
  `prompts/Performance_Tags_Prompt.txt`. It tags only what the speaker actually did, with no added
  drama. Every word stays as written, and a line whose tags would change a word is voiced as
  written. Pauses the speaker took are kept, so the dub can run a little longer. Turn the
  sub-option off to go back to cues guessed from the script alone. The LLM gateway can now send
  audio to the model over the OpenAI protocol too.

- **Fit to this video, in Sync settings.** Under Line joins, **Measure the original** reads the
  original speaker's pauses from the word timings: inside a phrase, between lines and at a
  speaker change. It also works out how much longer the dub runs. From these it proposes the
  grouping, the gaps, how far a long line's pauses may be shortened, and the review flag, each
  with the reason, e.g. "At a speaker change the original leaves about 420 ms." Nothing changes
  until you press **Apply**, and the groups it set are marked *measured*. Line edges, breaths and
  the settings that change the audio are never touched.

- **Match the original pace, in Sync.** An opt-in setting in Sync settings, off by default. Sync
  measures how long each dub line takes against how long the original speaker took. It then
  voices that line again at the speed that makes the two match, so a fast speaker's lines are
  dubbed fast and a slow speaker's slowly. Each speaker gets their usual speed, and **Follow each
  line** sets how far a line moves from that toward its own pace (70% by default). Only lines
  whose speed changes are voiced again, never stretched. The report shows each speaker's speed
  and the speed of every line worth a listen. This needs a model that follows the speed setting:
  Multilingual v2, Turbo or Flash on ElevenLabs, or Sonic 3 on Cartesia.

- **Split and join cues on the Review step.** Play to where a cue should end and press **S**, or
  click a word in the Original column and press **S** (or Ctrl+Enter): the cut lands on the
  measured word gap, and the dub text breaks at the nearest comma or full stop. A bar under the
  waveform then shows the cut: drag it on the waveform (it snaps to word gaps), or **Alt+← / →**
  moves it one word, **H** plays the original either
  side of it, clicking between two dub words moves where the dub text breaks, and **Re-translate
  halves** translates each half on its own. **M** joins a cue with the next, and **Ctrl+Z** undoes
  a split or join. A cut with no pause in it is still voiced as one line by Sync.

- **Take a script to another computer.** The script's row under Downloads in the Final dub saves
  it with every line's time, speaker and original; its arrow offers the dialogue, timecoded,
  bilingual and spreadsheet versions too, so every script format is saved from one place. On the
  other computer, **Paste script → Open file** (or pasting the file's text) puts each line back on
  the cue at its time. If that computer's transcript cut the audio into the same cues, each line
  goes back to its cue. If the cues differ, lines that fall inside a cue join it whole, and only a
  line that runs over several cues is split between them by meaning. Audio of another length is
  reported, and the script is then matched to the English as before. Dhvani's text exports
  (dialogue, timecoded, bilingual) can be pasted back too: their header, cue numbers, timings and
  speaker names no longer end up in the script.
- **An Expert estimate in the Sync preview, beside the Quick one.** A **Quick | Expert** switch on
  the Sync preview (Final dub and Sync) picks how long each dub line is expected to take. Quick is
  the estimate as before: characters at the voice's rate. Expert counts syllables, which suits
  Indian scripts, where one syllable can be several characters and a word's last "a" is often not
  said; adds the pauses its commas and full stops ask for; and shows a fast-to-slow range under each
  line. It also marks where the lips close (p, b, m, and प फ ब भ म in Indian scripts): ▼ on the
  original, from its word timings, and ▲ on the dub, with a count of how many match. In Expert the
  dub lane can also be a **Rythmo** band: the dub's words on the timeline, each squeezed or stretched
  to the time it takes, red once past its slot. A picked line shows its syllables word by word, how
  many to cut or how much room is left, and its own band. The syllable rate comes from the same
  measured rate, so over the whole dub both estimates agree; only how the time is shared between
  lines differs. The pick, and Bars or Rythmo, are remembered.
- **Three suggestions for a line, read in context.** In Review and the Final dub, suggesting a
  shorter or fuller wording for one line now offers three of different kinds (closest to the dub,
  most natural spoken, a different sentence shape), each checked against the original line's
  meaning; pick one, then edit it. The text model now works out what the original line means first,
  and reads it with the two dub lines either side and its speaker. **Suggest for all** still gives
  each line one wording.
- **Each track has its own level in the Final dub and Sync players.** Beside each lane, and beside
  the lanes in Edit timing, a strip gives the original and the dub a **M**ute, a **S**olo, a fader
  from −∞ to +6 dB (double-click for 0 dB) and a level meter. Solo replaces the Original / Dub / Both
  buttons: solo one track to hear only it, press again to hear both. The levels are for listening
  only; the dub files, renders and downloads are unchanged. Levels, mutes and the solo are
  remembered across restarts.
- **Review shows each line's length and lets you size the text.** Every Review view (Cues, Cards,
  Spotlight, Script) now shows the character count under both the original line and the
  translation, and the translation's count updates as you type. Document shows each column's total.
  **−** and **+** in the Review toolbar make the script smaller or larger (12 to 22 px), and clicking
  the size between them resets it. The size is remembered, and text now starts at 15 px instead of
  12 to 13 px.
- **Edit timing: fix a synced dub's lines by hand.** After Sync, **Edit timing** in the Sync step's
  player turns its lanes into an editor under the original. As in REAPER and DaVinci Resolve, no
  tool has to be picked: where a drag starts on a line says what it does, and the cursor and a hint
  show it first. Drag the middle to move a line (Shift: push the lines after it along), an edge to
  trim it, Alt + an edge to stretch it (pitch kept), Alt + the middle to slip the audio inside, a
  top corner to fade it and the top edge up or down to turn it up or down. **Snap** (N) catches the
  original's lines, other lines and the playhead (a moved line's first word snaps to its original
  line's start); **Ripple** pushes later lines along on every move; **Blade** (B) cuts where you
  click. **Split** (S) at the pointer or the playhead, **Join** (G), **Align to original** (A),
  **Mute** (M), **Lock** (L), nudges of 10 ms or 100 ms (`,` `.`), Undo / Redo and a history to
  step back to.
  An overview of the whole dub, sync links, the script under each line and a start-drift lane show
  how every line lands as you edit; the report, the download and the player follow once the edit is
  rendered. Every line you edit is locked: **Sync again** places the others around it and leaves it
  where you put it, as long as it comes back as the same take. A line you leave alone is copied in
  exactly as Sync placed it, so **Reset all edits** is the synced dub again, sample for sample; speed,
  level and fades change only on the lines you set them on. The lines are kept with the project, so
  edits work after a restart. Dubs synced before this release need **Sync again** to be edited.
- **Your projects: every dub is kept until you delete it.** **New dub** no longer deletes the dub
  you were on; it starts a new project beside it. A **Projects** menu in the header lists your recent
  projects to switch between, rename or delete, and **See all projects** opens the full list (what
  was the Batch queue), with **Clear all history**. A project's file, translation and dub are only
  removed when you delete it or clear all history, each after a confirmation. Projects are listed
  newest first, show when they were last worked on, and the app reopens the one you had open.
  Opening a project lands on the step you last had it on, or as far as it has got: a file not yet
  transcribed opens on **Source & voice** (it used to open on Review with empty cues), and is listed
  as not started.
- **Dubs with several speakers, one voice each.** Turn on **More than one person speaks** in Dub
  setup and ElevenLabs labels who says each line (optionally told how many speakers there are). The
  Review step then shows who speaks when, filters cues by speaker, lets you rename speakers or merge
  one into another, hand any cue to another speaker, and flags labels that look like slips (a short
  switch between two lines of one speaker, or a speaker who says almost nothing) with **Make it …**
  and **Keep**. In Final dub a **Cast** card gives each speaker their own voice, from ElevenLabs or
  Cartesia; anyone without one is read by the main voice. Each speaker is voiced as one read, told
  only their own lines either side, so voices never pick up each other's delivery. Sync keeps the
  overlaps where people talk at once in the original instead of pushing lines back. Every line is
  kept exactly as voiced; **Even out speakers** (off by default) gives one gain per speaker. Where
  speakers overlap, the mix is kept as summed in 32-bit float so nothing clips, or, if you choose,
  lowered as a whole by a stated amount. Both dubs come with one stem per speaker to download, all
  the same length. The QA check no longer blocks on two speakers overlapping.
- **A new version announces itself once.** When the desktop app finds a newer release, a notice in
  the corner says so, with **See what's new** and **Later**. Each version shows it once; the header's
  Update button stays as before.
- **Updates show their progress while they install.** **Restart and install** used to close DHVANI
  with nothing on screen until the new version opened. Now the app shows the install steps for a
  moment before it closes, a small **Updating DHVANI** window stays on top while the installer runs
  (Windows, in-app updates only), and once the new version opens a message in the corner confirms
  it, once.
- **Final dub shows each line's sync fit.** The Final script now times every dub line against its
  source sentence, the same estimate the Sync preview makes: a badge (**+0.6 s over**, **Ends 1.4 s
  early**, **Tight** or **Fits**), a bar against the slot, and a **Sync fit** strip with the counts and
  a **Lines to fix** filter. The software picks the direction from the source sentence, so a line
  offers **Suggest a shorter line** or **Suggest a fuller line**, never both, with the length to aim
  for; fitting lines show nothing to do. **Suggest for all** asks for every open line its own way.
  Nothing is voiced and no ElevenLabs characters are used; Sync voices the new wording.
- **Final dub shows the Sync preview, and you can trim a line to the length you want.** The same
  counts and Original / Dub timeline as the Sync step now sit above the Final script. Click a dub
  bar and drag its end (or use the arrow keys) to the length the line should take: a readout shows
  the seconds and the characters they hold, the trim snaps to the end of the original speech, and
  it never runs past the next line. That line's suggestion then aims for your length
  (**Suggest a 2.6 s line**), shorter or fuller as the trim needs. Trims are saved with the project,
  the Sync step's suggestions use them too, and **Reset trim** goes back to the length from the
  slot. Only the length is trimmed: Sync still starts every line where its sentence starts.
- **The speaking rate no longer drifts as you edit.** A dub now saves how many characters it was
  voiced from, so editing lines afterwards no longer moves every other line's estimate.

- **Sync suggests a fuller line when a dub line ends early.** The Sync preview already offered a
  shorter wording for lines too long for their slot; it now also flags lines likely to end well
  before the original speaker stops (under 60% of their speech and at least 1 s left quiet) under
  **Fill out lines that end early**, and offers **Suggest a fuller line**: the same meaning, said in
  full, restoring what the translation dropped, never new content or filler. The timeline shows the
  quiet stretch as a dashed box. As with shorter lines, nothing changes until you press **Use this line**.
  Sync itself does the same from the real voiced clips: a new **Suggest fuller lines** setting (on by
  default) sits under **Suggest shorter lines**, the report counts **Lines that end early**, and each
  one under **Worth a listen** gets a suggested fuller line with **Try another** and an estimate of
  whether it now fills the original speech.
- **Every suggested line is checked against the source line's meaning before you see it.** Shorter and
  fuller wordings alike go to a second, strict text-model check that compares them with the original
  line: every idea, negation, condition, tense, name and number must be kept, and nothing added. A
  wording that fails gets one repair, told exactly what changed; if that fails too, no suggestion is
  shown, and Sync says how many were held back. An unreadable check counts as a failure.
- **Update button in the desktop app.** When a newer release is published on GitHub, a blue
  **Update to 1.x.x** button appears in the header. It opens a window with the release notes,
  **Download and install** with a progress bar, then **Restart and install** (held back while a dub or
  sync runs) or **Install when I close**. **Tools → Check for updates** checks on demand; DHVANI also
  checks when it opens and every four hours, and never downloads without being asked. The installed
  Windows app and the Linux AppImage install updates themselves; portable copies and macOS builds are
  sent to the Releases page. Only published releases are offered, never drafts.
- **Cartesia as a second voice engine.** ElevenLabs stays the default. Switch to Cartesia under
  **API settings → Transcription and voice**, or with the **ElevenLabs | Cartesia** switch in the
  voice picker (without a Cartesia key yet, it opens API settings on Cartesia so you can paste one). Only one engine is on at a time: switching to
  Cartesia shows only Cartesia voices and dubs with Cartesia, and switching back turns Cartesia off.
  Each engine remembers the last voice picked on it, and the header shows the engine that is on
  (the ElevenLabs allowance is hidden while Cartesia speaks). Cartesia dubs (`sonic-3.6` by default, which speaks Hindi, Tamil, Telugu,
  Bengali, Odia and the other Indian languages). Long scripts are voiced in passages and joined like
  an ElevenLabs dub, with the same progress bar and Cancel button. The Voice changer can clone a
  voice on Cartesia from one clip, and **API settings** can switch transcription to Cartesia Ink,
  whose word timestamps set cue edges exactly as ElevenLabs' do. Cartesia retired its voice changer
  in August 2026, so changing a recording's voice still needs an ElevenLabs voice.

- **The synced timeline shows how every line landed.** Sync's Original / Dub view now draws a
  line from each original line's start to its dub line's start (upright when in sync, slanted when
  early or late, coloured by how far off), numbers the lines in both lanes, shows both waveforms,
  outlines where each original line is, hatches the part of a dub line that runs into the next
  line, and charts each line's start error against the tolerance so drift that builds up line after
  line is plain to see. Hover a line for its times, offset and overrun; when long lines push the dub
  late, a note says so.
- **The Final dub preview names the line being heard.** The line under the playhead is ringed on
  both lanes and spelled out under the timeline (**Now #12**), and the Final script highlights it
  and keeps it in view while playing.

### Changed

- **Export for DaVinci window redesigned.** Export contents in three columns, Start timecode /
  Frame rate / Audio tracks in one row, a timeline preview (hover a flag for the line's
  problem), Save to with its options, and "Open DaVinci Resolve after export" beside one
  Export package button. The steps by hand show after an export, and also when Resolve's own
  import did not finish. Subtitles are off when the synced dub has none.

- **Edit timing: Snap stops a moved line at the next one, and a cut trims like DaVinci.** With
  Snap on, a moved line (or a keyboard nudge) stops against the next line of the same speaker
  instead of playing over it, and jumps into the next gap it fits once that is nearer; several
  picked lines stop at the first line any of them meets. Snap off moves over lines as before.
  At a cut between two parts, each side now trims its own part and only the middle (±3 px)
  rolls the cut; Shift trims in the middle too. The edges show DaVinci Resolve's bracket
  cursors (◂], [▸, ◂][▸) at 28 px.
- **Full translation also sends back lines that leave the voice silent.** Before, its length
  check only sent back cues that ran long. Now a cue far under its time (30% and at least 4
  syllables) that also says less than its own English, because part of it moved to the next
  cue or was left out, goes back too, to bring its words home. A short English line said
  slowly ("Nowhere.") is left alone. A fix is still kept only when it fits better than before.
- **Translation prompt.** The parts that are the same for every batch come first and the batch
  itself last, so a model that caches a prompt start can reuse it. The Sadhguru style now says
  plainly that the order of thoughts is kept between sentences, while inside a sentence the
  language's own word order is used. Its Hindi example no longer adds an "and" the English does
  not have. A project or browser that saved the Sadhguru or Natural Spoken style unedited moves
  to the new text; an edited style is kept as it is.
- **Timelines play in pages, as in DaVinci Resolve.** The waveform holds still while playing and
  the playhead walks across it; past the right edge, the next page starts where the last one
  ended. Before, the timeline glided under a playhead parked part way across.
- **Edit timing gives the lanes more room.** The panel under the lanes with the picked line and
  the history is gone. The picked line's start, speed, gain and fades now sit in one row above
  the lanes. Scroll over a value, or press ↑ ↓, to change it (Shift: 10 steps), and double-click
  its name to set it back to its default. A value you changed is lit. **Right-click a line**
  (or Shift + F10) for everything it can do, each with its shortcut. **Double-click a line**
  (or F2) to set its start, speed, gain and fades in a box over it. **History** is a menu beside
  Undo and Redo, and **Shortcuts** (or `?`) lists every key and how editing works.
- **Locked lines stay exactly where you put them.** Sync again used to let a locked line give a
  little to the lines around it. It is now held at its position, and moves only when the lines
  before it need the room; it is then flagged in the results with how far it moved. A project
  with locked lines can come out slightly differently the next time it is synced.
- **A locked line can be retaken.** Selecting words on a locked line in Edit timing and retaking
  them no longer asks you to unlock it first; the lock follows the new take.
- **Sync settings belong to each project**, and can be saved as named presets under **My sync
  presets**, which also imports and exports them.
- **Lip-sync is called Close-up.** The ±80 ms precision is **Close-up timing** and the tightest
  join preset **Close-up (tight joins)**, because neither checks mouth movements.

- **One Export subtitles button on Sync.** The .vtt and Subtitle settings buttons under the
  subtitle card are now one **Export subtitles** button, which opens the settings (now titled
  Export subtitles) to check the subtitles and then download the .srt or .vtt. The subtitle card
  still downloads in one click. Export subtitles now remembers its **Language** and **Timed to**
  choices as well as the style, and the card downloads with all of them: its name and line show the
  language and timing it will use.
- **Translation uses Natural Conversational by default.** It now heads the style list as the
  recommended style, in place of Sadhguru 3-Step Dubbing. A style you picked yourself in the
  Translation style dialog is kept.
- **Review says how a line paces in words, not cps.** The cue list, Cards, Spotlight, the player's
  caption and the Review panel's "Needs attention" no longer show characters-per-second figures:
  each line reads **Natural**, **Tight** or **Too fast**, with its pacing bar, and a QA finding says
  "Cue 2 is too fast for its 3.2s slot". The QA settings still set the limit in cps.
- **Adding a file no longer starts transcribing it, and a transcription can be cancelled.** A new
  file is only added: its waveform and length show, and nothing goes to ElevenLabs until you press
  **Transcribe audio**, so the language and speakers can be set first. While it runs, **Cancel
  transcription** stops it at once, in the app and on the server: ffmpeg is stopped, the request to
  ElevenLabs is dropped and never retried, nothing after it (translation) runs, and the uploaded
  file is deleted. The project stays as it was; a cancelled **Transcribe again** keeps the
  transcript you had. Once the audio has reached ElevenLabs, ElevenLabs may still count it.
- **Steps open one at a time.** All four steps stay in the header as they look today, and a step
  not reached yet can't be opened (hover it to see why): **Review** opens once the audio is
  transcribed, **Final dub** once there is a script (translated or your own), and **Sync** once
  there is a dub. While a step's work runs (transcribing, translating, dubbing), the steps after it
  can't be opened until it finishes. The buttons on each page that lead on follow the same rule, and a project reopens on
  the furthest step it has reached.
- **Review's mini player is a slim bar that never covers a cue.** Once the full player scrolls out
  of sight, play, previous / next cue, the cue and time, the waveform and a way back to the full
  player sit in one 40 px bar along the bottom of the window, in place of the card in the corner
  that hid the cue text under it. The page keeps that much room below its end, so the last cues
  scroll clear of the bar.
- **Each line keeps one colour, and the waveforms are no longer covered.** In Final dub, the Sync
  preview and the **Sync to the original** report, every line has its own colour, the same in the
  Original and dub lanes, the line lists and the links between them, so a line can be followed from
  step to step. The waveform is drawn bright over a light tint of that colour instead of faintly
  under solid or striped bars. How a line fits or landed shows as a dot by its number; a line that
  runs past its slot or into the next line has a thin strip under it in place of the stripes. The
  Sync preview's Original lane now shows the original's waveform, and the report's Original lane
  says where the original ends.
- **The Sync step's player shows line colours too.** Its Original and Synced lanes draw each line in
  its colour, with links between them showing where each line moved to in the synced dub.
- **Sync timelines open on the whole track, and zoom in for detail.** The Sync preview's timeline
  and the **Sync to the original** report used to show 30 seconds at a time. Both now open on the
  whole track. To see a part up close, use the **Zoom in** / **Zoom out** buttons, Ctrl + scroll (or
  a trackpad pinch) over the lanes, or drag across the times above them; **Whole track** goes back.
  Zoomed in, the scroll bar and following the playhead work as before. The preview's timeline now
  has the same time ruler as the report's.
- **Updates install faster.** The desktop app no longer ships about 4,300 files it never used (the
  UI's libraries are already bundled into it), so each update has far fewer files to delete, write
  and virus-scan.
- **Natural syncs closer, with fewer pause cuts.** A line that runs long now uses more of the pause
  after it before any silence inside it is taken out: the dub keeps at least 30% of the original
  pause between lines (was 50%), never less than 180 ms, and 250 ms where the speaker changes (was
  300 ms). Lines are grouped, voiced, trimmed and rendered as before. If you picked Natural (or any
  preset) before, Sync uses the new values; Custom settings are kept as they are.
- **Sync starts with line suggestions off.** **Suggest shorter lines** and **Suggest fuller lines**
  are now unchecked by default; turn them on when you want them.
- **Sync is its own step.** The steps are now **Source & voice → Review → Final dub → Sync**. The
  Sync panel moved out of Final dub into step 4. The results (line counts, the Original/Dub timeline and
  **Worth a listen**) fill the main column, and a right-hand panel holds Precision, **Suggest shorter
  lines**, **Even out loudness**, the Sync / Sync again / Cancel button and, once synced, the synced
  dub (.wav) and subtitles timed to it (.srt). A small player at the top plays the lines you
  **Listen** to. Once a dub exists, Final dub shows a **Continue to sync** strip where the panel used
  to be. The header marks each step done, current, next or locked (with the reason on hover), shows
  how many lines changed since the last sync, and shows sync progress while you work on other steps.
  Sync is available whenever there are cues, as before. Review and Final dub are otherwise unchanged.
- **Subtitles come from Sync, after a sync.** The .srt, .vtt and Subtitle settings moved from Final dub
  to step 4's right-hand panel, and appear once the dub is synced, timed to the synced dub: each cue
  sits exactly where Sync placed its line (files end in `_synced`). Subtitle settings gains a **Synced
  dub** timing, chosen by default, next to Original speech and The dub.
- **A preview before you sync.** Before the first sync, step 4 estimates which lines will fit the time
  the original gives them, with nothing voiced and no ElevenLabs characters used. It groups lines and
  works out each line's time exactly as Sync does. How long each dub line takes is estimated from its
  length and the voice's speaking rate, measured from your Final dub (or a typical rate, marked rough,
  when there is no dub yet). The Original/Dub timeline shows the estimate striped, with the part that
  should run past its slot in yellow. **Shorten before you sync** lists the lines likely too long:
  **Suggest a shorter line** asks your text model for one (**Try another** asks for a different one),
  or **Edit it myself**. Either way you see the new estimate as you type, and nothing reaches the script
  until **Use this line**, which can be undone. Changing Precision updates the preview; once a dub is
  synced, the real results take its place.
- **Sync timelines scroll and play.** Under the preview's and the report's Original/Dub timeline, a
  scroll bar covers the whole dub. Drag it, click to jump, use the arrow, Page and Home / End keys, or
  swipe sideways on the lanes. It marks every line to check and where playback is. A play / pause
  button and the clock sit right under the graph. Tight lines now show an amber edge instead of a
  ring, and their row is a proper Show / Hide toggle. The playhead, the scroll bar's playback mark and
  the clock follow the audio every frame, as on the Final dub step, instead of stepping a few times a
  second.
- **Hindi is the default dub language, and the voice picker suggests Indian voices.** A new install
  starts on Hindi; an install still on the old Bengali default moves to Hindi once, and picking
  Bengali again afterwards sticks. The voice picker opens on an **Indian** filter — voices with an
  Indian accent or an Indian language on ElevenLabs, plus your own clones named for one ("Hindi dub
  2") — with voices that speak the dub language listed first and tagged with it. Click **Indian** to
  see the whole library; the choice is remembered. While it is on, the accent chips list Indian accents
  (Standard, Indian, Gujarati, Marathi, …) instead of American, British or Latin American.

- **Settings entered in the app now take precedence over `.env`.** DHVANI is installed per person,
  and each person has their own keys, gateway host and models. Previously an environment variable
  won and the setup screen went read-only over it — so a build shared with a colleague kept running
  on whoever's `.env` shipped inside it, and the screen could only report that, not fix it. The
  environment now *seeds* an install that has never been configured; anything saved from **API
  Settings** is written to this computer's own config file and takes over from there. Set
  `ALLOW_KEY_SETUP=false` to make the environment the last word instead.
- **Edit timing's hint no longer moves the timeline.** The hint beside the tools changed length as
  the pointer moved and wrapped onto a row of its own, so the timeline jumped up and down. It now
  stays on one line at a fixed height and says in a few words what a drag does where you point,
  with nothing shown otherwise. **Shortcuts** (?) has the whole guide.

### Removed

- **The 3-Step translation style**, its pipeline and its per-language Step 1-3 prompt files. On a
  52-line test talk it left 28-48 lines untranslated in Hindi, Bengali, Marathi and Tamil, while
  the one-pass Sadhguru style translated every line. A project saved on 3-Step moves to the
  default style.
- **Cue sheet .csv and Data .json downloads** are gone from Final dub.

### Fixed

- **Kannada translation sounds spoken again.** Its examples were in written Kannada, so a
  translation mixed written and spoken forms, sometimes in one line. They are now in spoken
  Kannada, about as long as the line they replace, and say so. English words Kannada speakers
  say in English stay English in Kannada letters (ಕೆಮಿಸ್ಟ್ರಿ, not the textbook ರಸಾಯನಶಾಸ್ತ್ರ),
  and a fourth example shows a cue kept full when a phrase moves out of it.
- **Line-by-line voice change no longer hits the local request limit.** Each changed line also
  fetched its clip, so a long dub sent ~180 requests a minute against the 120 cap and stopped
  part way. Clip fetches and Edit timing renders stay on this computer and no longer count; the
  paid voice-change requests still do.
- **A pasted script keeps its lines when it is matched to the English.** **By meaning** used to read
  a pasted script as one run of words and ignore its line breaks, so one wrong cut moved words into
  the wrong cues and left later cues unmatched. Now it first matches whole lines to cues, and cuts a
  line by meaning only where it runs over several cues, over just those cues. Words never leave
  their line. Plain text with as many lines as cues now picks **One line per cue** by itself. With
  one line too many or too few, **One line per cue** pairs lines with cues by length, so only the
  cues next to the gap move; they are marked to check, and the note names them. When the script
  seems to cover only part of the video, the dialog shows the cues it was placed over; change them
  and press **Match again** if that's wrong.
- **Matching a pasted script is fast again.** 1.3.82 cut each line that runs over several cues in
  a call of its own, so a long script waited on dozens of calls. Those lines are now cut a few to a
  call, four calls at a time, and lines are matched up to 50 cues to a call: a 40-cue test script
  took 50 s instead of 148 s, with the same cuts. A cut a word or two from a line break now lands on
  the line break.
- **The players no longer make an out-of-sync dub look synced.** The Final dub and Sync players
  drew each lane over its own length, so a 0:59 dub and a 0:47 original both filled the width and an
  11 s drift looked like none. Both lanes now share one timeline as long as the longer track: the
  shorter one ends early with "Original ends 0:47", and the links between the lanes slant as far
  as each line moved. In Both, the clock's total is the longer track.
- **"Synced" no longer reads as "in sync".** The Sync badge is green only when every line is in
  sync; otherwise it is amber and says what is off, such as "Synced · 9 lines too long · worst line
  off by 11.4 s". The Sync step's player shows the same badge.
- **Sync no longer cuts off the end of a line, or clicks there.** A line the voice stopped
  mid-word, still loud, used to go into the dub as it was, ending on an audible click. Sync now
  spots such a take and voices the line again with another seed, up to two more times, and uses the
  first take that finishes its last word. A line still cut off after that is listed under **Worth a
  listen**, so you can retake or reword it. A take you locked in Edit timing is kept as it is.
  Two changes make cut-off takes rarer. Sync no longer splits a sentence across two lines: a cue
  whose sentence isn't over takes the next cue, past the grouping gap (up to 1.2 s) and past the
  longest line (up to 30 s). And each line is voiced ending in a full stop, or a danda in Bengali,
  Hindi, Marathi, Nepali, Assamese and Odia, so the voice finishes it.
- **Review's Previous / Next buttons work, and stay in reach.** While the playhead rested inside a
  cue, the list snapped straight back to that cue's page, so Next and Previous looked dead. Now the
  list moves only when playback reaches a new cue. The paging bar stays pinned to the bottom of the
  list, and Spotlight's Previous / Next bar stays pinned to the top, so neither scrolls away on a
  long page. A new page opens at its first cue, and clicking a cue in the player spotlights the right
  cue when a filter is on.
- **Sync no longer replaces the dub.** Syncing used to overwrite the Final dub, so the unsynced dub
  was gone. Now the synced dub is its own file: the Final dub step keeps playing the dub, and the
  Sync step plays the synced dub. Its player shows the whole original with the whole synced dub
  under it, one waveform each, as the Final dub step does, and the line view below names its lanes
  **Original** and **Synced**. Download
  and the voice changer use the file of the step you are on, a new dub keeps the synced one, and a
  batch export carries both (`_dubbed` and `_synced`).
- **The dub and the synced dub come back after a reload.** They were saved but nothing reopened
  them, so a reloaded session had no dub to play. Now both play again, and a job reloaded while it
  was dubbing or syncing no longer shows as still working. A session saved before this fix shows its
  synced dub in the Sync step, since the dub that sync replaced was already gone.
- **Playheads always match what you hear.** Every waveform and timeline now moves its playhead on
  the frame being drawn, from the audio's own position, and never re-renders the page to do it:
  - Switching Original / Dub / Both is one step, so the playhead's clock and the audio can no
    longer disagree; the Listen buttons no longer play the wrong track.
  - In **Both**, the dub is kept locked to the original instead of drifting.
  - Pauses from the system or media keys, a track ending, and a new dub arriving now update the
    player instead of leaving it showing play.
  - Each lane and waveform is drawn on its own track's length, and waveforms line up with the audio
    over long files (they drifted by up to 1.6 s an hour on 44.1 kHz devices).
  - While an unsynced dub plays, cue highlights and jumps follow the dub; the sync previews hide
    their playhead instead of guessing, since an unsynced dub's lines don't sit on the original's
    timeline.
  - Long scripts no longer make the playhead stutter.
  - A new dub no longer shows the previous dub's waveform while it loads.

- **The Sync step plays the track you picked.** The Sync preview's play button and timeline switched
  back to **Original**, and **Listen** on a synced line switched to **Both**, whatever was picked in
  Listen to. They now play **Original**, **Dub** or **Both** as chosen; on an unsynced dub, a click on
  the preview timeline lands on the same line in the dub. **▶ Original** on a line still plays the
  original.

- **Dubs sound spoken, not read aloud.** Three causes:
  - Translation was briefed as subtitles, so it came back as written language. It is now briefed as
    a dub to be spoken: everyday spoken vocabulary rather than bookish words, the speaker's own
    rhythm, and punctuation for the ear. The chosen style preset still sets the tone.
  - Eleven v3 reads plain text evenly. Before a v3 dub, the text model now adds delivery cues —
    sparse audio tags such as `[thoughtful]` or `[chuckles]`, and speech punctuation such as "…" —
    as the Enhance button on the ElevenLabs website does. The words themselves are checked to be
    unchanged; if the model altered any, or is unavailable, the passage is spoken as written.
  - A voice's saved settings are usually tuned for older models, and their stability put v3 in its
    "Robust" mode, which ElevenLabs describes as similar to v2 and less responsive. A dub on the
    voice's own settings now uses v3's "Natural" mode; a stability you set yourself is kept.

- **Long dubs play as one continuous read, without cuts or voice changes between sections.** A long
  script is generated in passages, and the passages' MP3 files were appended byte for byte. Each
  generation carries its own edge silence — Eleven v3 leaves almost none, so one sentence ran
  straight into the next — plus its own encoder padding and level, and v3 passages had no link to
  one another at all. Now:
  - passages are decoded and joined as audio: the silence at each join is replaced by a pause
    matching the script (sentence, breath or paragraph), the joins are faded so they cannot click,
    and every passage is brought to the same speech loudness;
  - every passage of a dub shares one seed, so the voice is sampled the same way throughout;
  - on models that support it (Multilingual v2, Flash, Turbo) each passage is stitched to the audio
    before it with ElevenLabs request stitching, so voice and intonation carry across the join;
  - Eleven v3, which cannot stitch, is generated in passages of up to 3000 characters instead of
    1000, so a dub has a third as many joins.

  Smooth joins need ffmpeg (bundled with DHVANI); without it passages are appended as before.

- **Dubs no longer start or stop abruptly.** ElevenLabs often begins a generation on the first
  syllable and ends it on the last one (Eleven v3 left about 0.05 s either side), so a dub sounded
  cut off. Every dub now has a fixed 0.3 s lead-in and 1.2 s run-out of silence, whatever the take
  left, and the final word keeps its full decay.

- **Dubbed voices sound like they do on the ElevenLabs website, not robotic.** Four causes, all fixed:
  - Every dub forced one fixed set of voice settings, including a slowed-down speed of 0.9 that made
    voices drawl. A dub now uses the voice's own ElevenLabs settings, as the website does, and the
    Voice Settings sliders show them. Moving a slider stores a custom override for that voice;
    **Reset to this voice's own settings** clears it, and picking another voice clears it too.
    Settings saved by earlier versions are not carried over, because they were the old forced values.
  - Subtitle cues were joined with blank lines, so ElevenLabs treated each on-screen fragment as its
    own paragraph and paused mid-sentence. Cues are now rejoined into flowing sentences, with a line
    break only where a sentence ends at a real pause in the original audio.
  - A long script went to ElevenLabs as one request, and quality drifted over the length of the
    audio. It is now generated in passages of up to 1,000 characters, each given the text before
    and after it so the intonation carries across, then joined into one file.
  - Step 3 said "ElevenLabs v3" whatever model was chosen; it now names the model actually used.
- **Eleven v3 is in the built-in model list and is now the default voice model** (it was Eleven
  Multilingual v2). A model already picked in Voice Settings, or set with `ELEVENLABS_TTS_MODEL`,
  is kept. v3 ignores the Speaking Speed setting.

### Added

- **QA & sign-off cockpit.** A fifth review layout in Step 2, beside Studio Cards and Cue Sheet
  Table. Eleven automated checks run over the cue list — timestamp integrity, cue ordering, timing
  provenance, translation coverage, reading speed, cue duration and length, do-not-translate terms,
  house renderings, leftover Latin text, numerals, and speaker labelling — and each flagged cue is
  listed with its timecode, its source and target text, and the offending fragment highlighted.
  A house-rendering violation comes with a one-click correction; a blocking finding can instead be
  waived, which records who waived it, when, and why. Nothing is judged silently: a check with
  nothing to compare against reports as "not run" rather than as a pass.

  Above it sits a **sign-off chain** — automated QA, then a language lead, then brand and
  compliance — kept per job and per target language, because the same master dubbed into two
  languages is two approvals. Each human stage unlocks only when the one before it is clear, and
  correcting the script after a signature withdraws that signature with the reason recorded. If a
  rule is tightened after everyone has signed, the file reads as *signed but stale* rather than
  cleared, and the signatures can be withdrawn and given again.

  Locked terminology lives with it: a **do-not-translate** rule for names and programme titles that
  must survive translation, and a **house rendering** rule naming the approved word and the ones the
  language lead has rejected. Terms are stored on this computer and apply to every job.

  The review ribbon and the Step 2 footer both carry the blocking count, so a dub is never started
  in ignorance of an outstanding issue — it can still be started, which stays the reviewer's call.

- **The API & Translation Engine dialog fits on one screen.** The three cards — ElevenLabs, Google
  Gemini and your own gateway — sit side by side with the gateway spanning both rows, so the
  Detected panel fills the space beside it instead of leaving a dead strip. The endpoint sections
  start folded, with a badge on the summary when they hold a non-default value, and the gateway's
  own fields stack on the card's width rather than the window's. It no longer scrolls at 1024×768
  and up; previously the body needed 1337px against 712px available, most of it blank.
- **Endpoints and model names are editable in the app**, under an *Endpoint & models* disclosure in
  each provider card: ElevenLabs base URL, transcription model and voice model; Gemini base URL,
  translation models and speech model. They save to the same per-machine config as the keys, take
  effect immediately with no restart, and each row shows where its live value came from. Exposed on
  `GET /api/settings` as `server.values` / `server.origins`.
- **`ELEVENLABS_BASE_URL` and `GEMINI_BASE_URL`**, for a proxy, mirror or regional endpoint. An
  ElevenLabs base URL entered as a bare host gets `/v1` appended; a path typed deliberately is left
  alone.
- Saving an endpoint or model now validates it together with the key it belongs to — against the
  stored key when no new one was typed — so a good key against a mistyped host is caught at setup
  rather than on the first upload. A Gemini model list is checked by using it, and the model that
  answered is saved first so the next translation does not start with a failed round-trip.
- **Self-hosted LLM gateway support for translation.** Point DHVANI at your own LiteLLM, vLLM,
  OpenRouter, one-api, Portkey or LocalAI server instead of calling Google directly, via
  `LLM_GATEWAY_URL` / `LLM_GATEWAY_KEY` or the setup screen. Both the OpenAI Chat Completions and
  the Google generativelanguage wire formats are supported.
- **Gateway auto-discovery.** The setup screen probes the URL as you type: it resolves the base path
  (a bare `host:port`, a `/v1` URL and a full `/v1/chat/completions` endpoint all work), lists the
  models the gateway exposes, auto-picks a sensible one, and confirms with a real completion before
  anything is saved. Exposed as `POST /api/settings/gateway/test`.
- The API key is **optional for a gateway on localhost or a private network**, matching how local
  LiteLLM and vLLM deployments usually run. A public gateway still requires one.
- Discovered models are shown as a clickable list and filtered to chat-capable ones, with
  LiteLLM's provider-prefixed names (`vertex_ai/…`) preserved verbatim.
- `/api/health` and `/api/settings` now report which translation backend is active.
- **Detected panel** in both credential dialogs, reporting every credential in one vocabulary
  (working / key rejected / wrong URL / model missing / rate limited / provider down / unverified),
  with the provider identified from the key prefix with no network call, the endpoint's real model
  list, and a Re-check button. Picking a model from the list writes it into the field.
- **Advanced Settings** section in the Voice Settings dialog, with an **API & Translation Engine**
  button that reopens the credential form after first-run setup. It opens prefilled with the live
  configuration, and is replaced by an explanation when the backend will not accept changes.

### Fixed

- Reasoning models reported as broken. The connection probe allowed 16 output tokens, so a model
  that reasons before answering (`gemini-2.5-pro`, `gemini-3-pro-preview`) spent the whole budget
  thinking and returned no text. The probe now allows 512, gateway calls send
  `LLM_GATEWAY_MAX_TOKENS` (default 8192), and a budget-exhausted response says so rather than
  reporting "no content".
- A key scoped to a subset of models read as a bad key and aborted the whole model cascade, hiding
  every model the key could actually use. A model restriction now moves to the next candidate, and
  a single restricted model is swapped for one the key may use.
- A blank key field wiped the stored credential. The settings form cannot show a saved secret, so
  its key boxes start empty — changing only the gateway URL silently deleted the bearer token.
  Blank now means "leave unchanged"; clearing goes through the explicit delete.
- Reopening settings reported a working gateway as broken, because it probed with the blank key box
  rather than the stored credential.
- A gateway that requires a key but was probed without one reported "could not reach", sending
  people after a network problem that was not there. A 401 is now reported as such.
- A pasted chat-UI address (`…/ui`, `…/chat`, `…/playground`, `…/docs`) is trimmed to the API base.

### Changed

- Text-model calls go through a small router (`server/providers/textModel.js`) that picks Google or
  the gateway, so translation, alignment, Indic polish, cue splitting and SSML all work with either.
  Subtitle timing is unchanged — it comes from ElevenLabs regardless.

## [1.3.36] — 2026-10-10

### Added

- Instant retakes of synced lines, with three new takes, individual playback, timing-fit
  indicators, delivery directions and explicit take selection. Applying a take renders the
  dub without requiring another full Sync. Other takes remain available within that sync;
  Sync again carries the selected take forward and starts a new takes list.
- Phrase retakes with the surrounding words as context, joined into the current take at
  word gaps. Retake buttons show estimated character costs.
- Select range in Edit timing: drag inside one dub waveform to select measured words for
  retaking. Forced alignment maps the current take's words through moved, trimmed, split
  and stretched timeline parts. Alignment may use provider credits.

### Fixed

- Locked lines and lines whose script changed cannot be retaken or replaced accidentally.
- Narrow-screen toolbar tooltips no longer cause horizontal overflow.

## [1.0.0] — 2026-09-18

First standalone release. DHVANI began as a Google AI Studio app; this version runs entirely on your
own machine and no longer depends on that platform in any way.

### Added

- **Local backend.** An Express server that holds your API keys and proxies every provider call, so
  no credential exists in client-side code.
- **ElevenLabs Scribe transcription** with word-level timestamps, which are now the source of truth
  for all subtitle timing.
- **Source language selection**, with auto-detect as the default. Any language Scribe supports, not
  just the two the old prompt allowed.
- **Video support.** Audio is extracted with ffmpeg before upload; the original video file is never
  modified.
- **First-run setup screen.** Validates and saves both API keys to your machine's config directory,
  so the packaged builds need no terminal. Loopback-only.
- **Live pipeline progress** streamed over NDJSON — upload, transcription, SRT generation and each
  translation batch, instead of one indeterminate spinner.
- **Original-language SRT export.** The export dialog now offers the translated or the original
  track, and marks an export "Exact ElevenLabs timings" when every cue edge is a measured word.
- **Timing-integrity checks.** `assertTimingsPreserved` verifies that translation changed no
  timestamp. Covered by tests, including one that feeds the pipeline a deliberately hostile
  translator returning timecode-shaped text.
- **Provider registry.** Transcription and translation are resolved by capability, so another engine
  can be added without touching routes or the pipeline.
- **Packaging.** Docker image and Compose file, Windows/macOS/Linux desktop installers, and a plain
  zip distribution with one-click launchers.
- **Security hardening.** Content Security Policy with `connect-src 'self'`, Helmet headers,
  compression, per-IP rate limiting, `trust proxy` restricted to loopback, and a warning when the
  server is bound to a non-loopback address.
- **Documentation.** `docs/ARCHITECTURE.md`, `docs/MIGRATION.md`, `SECURITY.md`, `CONTRIBUTING.md`.
- **Tests and CI.** 15 tests covering the timing guarantee and pipeline behaviour, plus GitHub
  Actions running typecheck, tests and build on Node 20 and 22.

### Changed

- **The subtitle workflow.** Previously Gemini listened to the audio and *estimated* timestamps,
  which drifted between runs. Now ElevenLabs measures every timestamp and Gemini translates text
  only — it never receives a timestamp and never returns one.
- **Long files** translate in batches merged by cue id, so cue order and numbering cannot break.
- **A failed translation no longer discards the run.** The transcript, word timestamps and original
  SRT are preserved, and retranslation reuses them without re-sending the audio.
- **Provider errors** are reported as messages that name the cause and the fix rather than a status
  code.
- **Build output** is split into app, React, icon and zip chunks so an update re-downloads only what
  changed.

### Removed

- The `aistudiocdn.com` import map for React and `@google/genai`.
- The Vite `define` block that compiled the Gemini API key into the browser bundle.
- `metadata.json`, the AI Studio app manifest.
- The Gemini SDK from the browser bundle entirely; it now runs server-side only.

### Fixed

- `VoiceSelectorCard` referenced an undeclared `filtered` variable, throwing a `ReferenceError` when
  rendering the voice list.
- `ProcessingStatus.READY` was used but missing from the enum, leaving those jobs with an undefined
  status.
- `AudioSegment` was missing the `originalText` / `targetText` / `text` aliases that several
  components read and write.
- SRT timecode parsing accumulated floating-point error, so a round-tripped SRT could fail the
  timing-integrity check by a fraction of a millisecond.
- Resolved all 8 npm audit advisories inherited from the original toolchain.

### Security

- API keys are never sent to the browser, never logged, and never returned by any endpoint.
- The key-setup endpoint accepts requests only from `127.0.0.1` / `::1`, and can be disabled with
  `ALLOW_KEY_SETUP=false`.
- Saved key files are written with owner-only permissions.
- Gemini receives subtitle text only — never your media, never timestamps.

[Unreleased]: https://github.com/dhvani-studio/dhvani/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/dhvani-studio/dhvani/releases/tag/v1.0.0
