# DHVANI video editing through MCP

Restart DHVANI after saving current work, then reconnect the MCP client. Desktop installers and Windows portable builds use an isolated Python environment with OpenCV, MediaPipe, the Face Landmarker model and ffprobe, alongside the app's own FFmpeg. These video tools are not in the installer: the app downloads them once (Export MP4's Lip sync download, or the first video tool call from an AI app, which reports progress and asks to be called again) into %LOCALAPPDATA%/DHVANI/video-runtime, ~/Library/Application Support/DHVANI/video-runtime or ~/.local/share/DHVANI/video-runtime, and then they work offline. They ignore system Python packages and video tool overrides. Each installer build records the archive's size and SHA-256 and runs a frame through it; the app accepts only that file and checks it the same way before use. The archives live on a `video-runtime-<key>` pre-release that the release workflow publishes when scripts/build-video.py changes.

## Running from source or the server ZIP

For a development Windows workstation install FFmpeg 6.1 or newer with ffprobe, libass, x264 and x265 on PATH. Use Python 3.11–3.14 with numpy, opencv-python-headless 4.12, uharfbuzz and fonttools. DHVANI_PYTHON can point to an interpreter. The worker checks %LOCALAPPDATA%/DHVANI/video-python first. Nirmala UI Regular is the default Windows font. Run node mcp/video.test.js from the repo to check the local setup.

## Open projects

Read dhvani_app_video_timeline first. Pass the projectId and a change to dhvani_app_edit_video_timeline. The change is one project history step. Use dhvani_app_undo with its undoKey to revert it. The app keeps linked sound and media. Use the existing project tools for text, caption style, music, dubbing and MP4 export. The native trim keeps one range on the dub clock. An insert transition needs touching clips on the same track.

```json
{
  "change": {
    "trim": {"start": 1, "end": 18},
    "frame": {"ratio": "9:16", "keys": [{"t": 1, "x": 0.4, "y": 0.5}, {"t": 7, "x": 0.6, "y": 0.5}]},
    "mix": {"duck": true, "duckDb": -12},
    "transform": {"keys": {"zoom": [{"t": 1, "v": 1}, {"t": 4, "v": 1.1}]}}
  }
}
```

### Looking at the open project

dhvani_app_frames shows up to 8 moments of the open project as JPEGs, with the captions, texts, motion comps and clips on screen at each. The MP4's own maker draws them (exportVideoMp4 with `still`, renderVideoExport with `request.still`), so they are the frames the MP4 will have, without exporting one. The video is sent to the local server once and kept there for five minutes after the last look. Stabilise needs the whole stretch and is left out. Video edit opens in the window, as it has the captions, trim and size worked out.

### Motion comps

dhvani_app_add_comp and dhvani_app_edit_comp take whole comps or single steps. dhvani_app_comp_presets with `part` explains what their descriptions only name: solid3D, particles, bend, camera and code, each with its settings and an example that draws as it stands. An effect, layer type, setting, blend, surface or particle shape the engine does not know is named in `ignored`.

### My animations

dhvani_app_my_animations lists the animations the user kept, reads one with a picture of it, keeps one that is on the picture (`textId`) or a whole `comp` under a name, changes and deletes them. `ops` are the steps of dhvani_app_edit_comp, made on the copy that is kept: `[{"op": "settings", "list": "auto"}, {"op": "setting", "name": "Words", "label": "Name"}]` gives it settings for the Inspector. dhvani_app_add_comp puts one on the picture: `{"mine": "Guest name", "start": 8, "end": 16, "text": "…", "values": {"Plate": "#ff8800"}}`.

### Effects of your own

dhvani_app_effects makes an effect the engine does not have, from GLSL and settings: `try` checks, runs, times and shows it, `make` keeps it under a name, `change` and `delete` work on a kept one. An error names the line of the code. A kept effect goes on a layer as `{"type": "custom", "effect": "Lens flare", "p": {"strength": 1.2}}` in dhvani_app_add_comp and dhvani_app_edit_comp. What the code may do is in motion-comp-engine.md.

### Transitions of your own

The same tool makes a transition when the code is `vec4 transition(vec2 uv)`: `from(uv)` and `to(uv)` are the two pictures and `progress` goes from 0 to 1. dhvani_app_cut_effects puts it on V1's cut (`{"action": "set", "at": 12.4, "transition": "Doors", "p": {"zoom": 0.5}}`), dhvani_app_edit_video_timeline between two clips (`{"insert": {"id": "…", "transition": "made", "made": "Doors"}}`). Eight come with Dhvani; `read` lists them.

### Effects on the video itself

Motion's effects, the engine's own and the made ones, also go on the video: `set: {"effects": [{"type": "custom", "effect": "Old tape"}, {"type": "glow", "p": {"radius": 40}}]}` in dhvani_app_v1_effects (with `start` and `end`) and in dhvani_app_clips' `set`. The list takes the place of the one there was; null takes them off. Echo and posterizeTime need other frames of a layer and are for Motion only. An unknown effect or setting is an error that says what there is.

## Local files and exported projects

1. Inspect the source with dhvani_video_inspect. Use dhvani_video_frames with file and times for pictures. Supplying projectId adds transcript speaker labels on the project clock. Face boxes are normalized x, y, width, height. They are estimates for frontal faces.
2. Use dhvani_video_render with a preview plan. List kept sections in playback order. Omitted ranges close up automatically. Each incoming transition shortens the timeline by its overlap. Speed affects the clip and its sound. Crop is a normalized rectangle before aspect fitting. Zoom and pan keys are in seconds after speed adjustment. The framing fills the output and can crop edges.
3. Use dhvani_video_status with the returned id until done. Check qa.review and layoutWarnings. View frames from the actual output around each cut and cue. Verify dialogue timing by listening. Stream offsets alone cannot establish lip sync.
4. Call dhvani_video_revise with id and changes. Arrays replace a whole track. Set preview to false for delivery. Repeat QA at full size. Output goes to a new MP4 and JSON plan in folder or beside the first clip. The original files stay unchanged. The most recent 40 jobs are retained in the MCP process. After reconnecting, pass the saved JSON contents to render.

```json
{
  "clips": [
    {"file": "D:/Media/interview.mp4", "from": 0, "to": 5},
    {"file": "D:/Media/interview.mp4", "from": 7, "to": 12, "transition": "fade", "overlap": 0.25}
  ],
  "layers": [{"file": "D:/Media/cutaway.mp4", "start": 2, "duration": 2, "width": 0.35, "x": 1, "y": 0}],
  "music": [{"file": "D:/Media/music.wav", "start": 0, "gainDb": -18, "loop": true}],
  "captions": [{"start": 0, "end": 2, "text": "Welcome back", "wordStarts": [0, 0.9]}],
  "highlight": true, "duck": true, "denoise": true, "lufs": -16,
  "preset": "youtube", "fps": 30, "codec": "h264", "preview": true
}
```

All overlays, music and caption times use the assembled output clock. Layers are silent, with x and y relative to free space. Use a separate timed voiceFile to replace assembled sound. Leave allowVoiceTrim off to reject mismatched stem lengths. Use isolated dialogue for best ducking. Captions imported by projectId require matching timeline times. Avoid adding duplicate captions to an export with subtitles already burned in. Highlight timing is evenly estimated unless wordStarts is provided. Each cue checks three sampled frames. Check actual lettering and font fallback visually. High contrast details, profile faces and moving subjects can lead to incorrect placement.

The local worker reads files from disk. A captioned render uses temporary disk space for an intermediate video. No provider credits are needed by these seven tools.

## Face and speech timing

The eighth tool, dhvani_video_lip_sync, samples 4 to 30 seconds at 25 fps. Use a continuous shot of a single visible speaker. The tool needs MediaPipe (tested with 1.4.0), flatbuffers, absl-py, sounddevice and the MediaPipe Face Landmarker float16 task model. For source builds place the model at %LOCALAPPDATA%/DHVANI/video-python/face_landmarker.task or set DHVANI_FACE_MODEL to its absolute path. Frames report when using the less accurate Haar fallback.

Positive audioDelayMs means speech appears later than mouth motion. The estimate uses mouth opening and audio energy, with 40 ms resolution. It cannot prove phonetic alignment. Cuts, occlusions, different languages, music or multiple speakers can produce inconclusive results. Avoid automatic shifts based on this estimate alone.

Supply reference for same-picture, same-speech checks. relativeTiming.audioDelayChangeMs measures a timing change against that reference. For a verified constant offset, use the opposite sign as dialogueShiftMs in render and inspect the new file. Edge audio outside the timeline is lost. An already mixed source moves all its sound. Keep isolated dialogue and music separate when available. To run the optional regression, set DHVANI_SPEECH_TEST to a local 12-second 25 fps MP4 with one visible speaker and synchronized speech before running node mcp/video.test.js.


## Cross-language timing

Use dhvani_video_align_dub with file (picture), voiceFile (timed, translated dialogue stem) and folder. File times must share the same origin. The default adjustment limit is 320 ms either way. Set maxShiftMs from 40 to 480. Use start and duration in seconds for a selected section up to 180 seconds. Inputs are unchanged. The results are a mono 48 kHz WAV and an MP4 containing only the adjusted dialogue. Keep music and effects on separate tracks.

The tool fits local timing to visible mouth movement while keeping pitch through waveform overlap and avoiding changes to facial imagery. Check cutaways, alternate speakers, offscreen speech and on-screen text by ear and eye. The reported correlation measures the fit to the same data used for optimization. It cannot verify pronunciation or lip shapes. If the fit does not improve the worker keeps the unwarped stem. For regression tests set DHVANI_DUB_VIDEO and DHVANI_DUB_STEM to a matching pair before running node mcp/video.test.js.

For align_dub, maxSpeedPercent defaults to 110. Use 100 to adjust pauses only or choose 105 for a tighter cap. Speech is never slowed. The report lists the speed and shift of each changed phrase.
The dialogues array lists every speech group detected between pauses. Times in milliseconds are relative to the selected section. A negative shift starts earlier. The worker uses nearby gaps in the source audio and visible mouth activity to estimate available time. It uses 100 percent whenever the group fits within one frame, then tries 105 and 110 up to maxSpeedPercent. Review any overflow or limited visibility. If original sound is unavailable, timing evidence is limited and the worker favors normal speed.

## Automatic alignment during MP4 export

Video edit enables Auto dialogue sync by default. The export worker checks the dub before mixing music. It works on temporary files and leaves the saved timeline unchanged. Disable it to keep a manual timing pass. If the sync report includes a previously accelerated take or manually sped-up read, native export restricts the pass to shifts only. No new voice generation is required.

For dhvani_video_render, provide a timed voiceFile and the video clips. Automatic alignment runs by default. For an already mixed or previously adjusted voice, use autoDialogue false or maxSpeedPercent 100. An explicit dialogueShiftMs takes precedence. An export without a separate dialogue file keeps the existing audio. Use the original footage instead of processing an already mixed MP4. The normal target is 100 percent, then 105 and 110 only where needed. Speed limits are relative to the input stem. The tool cannot infer previous processing on an external file.

The worker handles long videos in 60-second blocks and protects crossing phrases. It checks one visible face at a time. It does not identify people, redraw mouths, infer new words or move the project's caption track. Review cutaways, videos with alternate speakers and rapid captions. Poor visibility, ambiguous timing, missing dependencies or no usable speech can leave timing unchanged. The autoDialogue result reports the first 200 groups plus counts for the full export. Review flagged overflow instead of exceeding the speed cap.

For source builds the runtime requirements are the Python interpreter, MediaPipe model, NumPy, OpenCV and FFmpeg/ffprobe described above. Set DHVANI_PYTHON when running from source without Python on PATH. Run python mcp/test_dialogue_rate.py and node mcp/video.test.js for regression checks.


## Building a desktop installer

Run the normal desktop build on the target OS with Python 3.12 and npm available. The first build downloads Python, binary wheels, ffprobe and the model. Set DHVANI_BUILD_PYTHON to choose the build interpreter. The build cache is under .video-runtime. The Intel Mac build uses the universal MediaPipe 0.10.21 wheel and needs Rosetta on Apple Silicon build hosts. The standalone server ZIP remains platform independent.
