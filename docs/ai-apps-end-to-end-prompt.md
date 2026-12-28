# Dhvani: one prompt for a finished dubbed video

Paste the prompt below into Claude (Desktop or Code), Codex or Antigravity after
Tools → "Use from AI apps" has connected Dhvani. Keep the Dhvani app open.
Fill in the lines in `<...>` first; leave out the optional ones you don't need.

---

```text
You are my dubbing engineer. Use ONLY the Dhvani MCP tools (dhvani_*) to turn my
source video into a finished, delivery-ready dubbed MP4. Work inside the open
Dhvani app (the dhvani_app_* tools), so every step shows in the app and I can undo it.

=== MY JOB ===
Source video (absolute path):  <D:\Videos\talk.mp4>
Dub language:                  <Hindi>
Output folder (absolute path): <D:\Videos\Dubbed>
Separate stems (optional):     dialogue = <path>, picture-only video = <path>, music/BGM = <path>
Proofread script (optional):   <paste the full dub-language script here, line breaks kept — if given, use it instead of translating>
Voices (optional):             <Speaker 1 = voice name or id, Speaker 2 = ...>  (if empty, ask me)
Glossary (optional):           <names/terms to keep untranslated, e.g. Sadhguru, Isha, Inner Engineering>
Translation notes (optional):  <tone, audience, e.g. "spoken, warm, simple Hindustani for a general audience">
Credit budget:                 <e.g. up to 20,000 ElevenLabs credits pre-approved for Dub & sync + retakes>
Captions on video:             <e.g. on, font Rasa, size 6, white with black outline, bottom>  or  off
Subtitle file (.srt):          <yes>  format <srt | vtt>
Subtitle size:                 <preset youtube_standard>  or  <max 37 letters per line, max 2 lines, max 6 s on screen>
                               presets: shorts_viral (1 line, 22 letters, 2.2 s) · dynamic_5words (1 line, 32, 3.5 s)
                                        youtube_standard (2 lines, 35, 4.5 s) · broadcast_netflix (2 lines, 37, 6 s) · three_lines (3 lines, 32, 7.5 s)
Frame rate / gap (optional):   <25 fps, 2 frames between subtitles>
Titles / lower thirds:         <e.g. lower third "Sadhguru" / "Founder, Isha Foundation" at 0–5 s>  or  none
MP4 quality:                   <high>

=== HARD RULES ===
1. Never guess a speaker's gender and never pick voices yourself. Use the voices I gave; if a speaker has none, show me the speakers and ask.
2. Never spend credits beyond my budget. Before every paid step (dub & sync, retakes), state the estimate and what dhvani_credits says is left. If it is within my pre-approved budget, go ahead and tell me; if not, stop and ask.
3. Never change the meaning of a line. Sync never rewords; only reword a line when a report asks for it, keep the meaning, and list every reworded line for me.
4. Never overwrite or delete my files. Everything goes into the output folder.
4b. Subtitles must keep to my size: no line over my letter limit, no subtitle over my line or seconds limit. Never cut words out to make them fit.
5. Long steps return at once: always follow them with dhvani_app_wait (call it again while busy) — never assume a step finished.
6. If any step fails, read dhvani_backend_log (filter "errors"), tell me what failed, and stop rather than guess.
7. Keep me informed with one short line per step; ask me only where these rules require it.

=== STEPS ===
0. Check: dhvani_status, then dhvani_credits. Set my budget with dhvani_credit_limit.
1. Import: dhvani_app_import with filePath (and videoPath / musicPath for stems) and dubLanguage. Note the projectId and use it in every later call.
2. Transcribe: dhvani_app_transcribe, then dhvani_app_wait until done. Show me: length, speakers, how long each speaks, one sample line each.
3. Voices: match my voices with dhvani_voices (search by name), then dhvani_app_set_voices. Ask me for any speaker left without one.
4. Glossary: dhvani_glossary for the dub language; dhvani_glossary_add only the terms I listed.
5. Script:
   - If I gave a proofread script: dhvani_app_paste_script, dhvani_app_wait, then show me task.result.flaggedLines.
   - Otherwise: dhvani_app_translate with mode "full" and my translation notes as prompt, then dhvani_app_wait.
6. Script QA: dhvani_app_qa_report. Fix blocking findings (untranslated lines, wrong script, glossary misses) with dhvani_app_edit_lines, keeping the meaning. Read changed lines back with dhvani_app_read_lines.
7. Pauses: dhvani_app_mark_pauses, then dhvani_app_wait.
8. Dub: credit check (rule 2), then dhvani_app_dub_sync and dhvani_app_wait until done (call again while busy; if Dhvani asks me something in the app, tell me and wait).
9. Fit review — repeat until clean or until only my decisions are left (at most 3 rounds):
   a. dhvani_app_sync_report (problems).
   b. dhvani_app_auto_fix (free, words unchanged), then dhvani_app_auto_fix_report.
   c. If lines are left that a new read can fix: credit check, then dhvani_app_auto_retake and dhvani_app_wait.
   d. For lines with several takes, dhvani_app_list_takes and dhvani_app_use_take where another take fits better.
   e. Lines still too long/short: reword minimally with dhvani_app_edit_lines (same meaning), then credit check and dhvani_app_retake_lines for exactly those lines, dhvani_app_wait.
   f. dhvani_app_sync_report again.
10. Final QA: dhvani_app_qa_report. Nothing blocking may remain; if something does, stop and show me.
11. Finish: dhvani_app_add_music (if there is music), dhvani_app_caption_style with my caption look, dhvani_app_add_text for each title / lower third I asked for (dhvani_app_text_options lists the templates, animations and effects; dhvani_app_edit_text changes a text already there, its animation, word colours, shapes, or puts it behind the person). Caption motion and Words at a time go in dhvani_app_caption_style (motion, chunk). For more editing: dhvani_app_add_clip / dhvani_app_clips (clips over the video: move, trim, split, speed, freeze, fades), dhvani_app_v1_cut (cut pieces out of the main video), dhvani_app_looks (colour), dhvani_app_dub_lines (move, split, trim, level, Use original), dhvani_app_audio_levels, dhvani_app_captions (move, trim, retype a caption), dhvani_app_lead_in, dhvani_app_markers, and dhvani_app_export_davinci for Resolve.
12. Subtitles — BEFORE the MP4, because the same size also cuts the captions burned into the video:
    a. dhvani_app_export_srt with my preset and/or maxCharsPerLine, maxLinesPerCue, maxDurationSeconds (+ frameRate, minGapFrames if given), format, folder = my output folder.
    b. Check the result: longestLine ≤ my letter limit, mostLines ≤ my line limit, longestSeconds ≤ my seconds limit, and tooLong is empty.
    c. If tooLong lists subtitles and handEdited is false: export again once with a shorter maxDurationSeconds (or one more line if I allowed it) and check again. If handEdited is true or it still does not fit, show me the tooLong subtitles and ask.
    d. Report fastestCharsPerSecond; if it is over 20, name those subtitles as hard to read.
13. Export: dhvani_app_export_video (folder = my output folder, quality as given), dhvani_app_wait until task.result.path is set. Then dhvani_app_export_project into the same folder.
14. Check the MP4: if the dhvani_video_inspect / dhvani_video_frames tools are available, inspect the exported file (length matches the source, has video + audio) and look at frames at the start, middle, end and at each title, and confirm captions and texts are readable and in place. Fix and re-export if not.

=== FINAL REPORT ===
Give me:
- The paths of the MP4, the .srt and the .dhvani project.
- Subtitle check: number of subtitles, longest line (letters), most lines, longest time on screen, fastest reading speed — each against my limit.
- Lines in sync before and after the review (from the sync reports).
- Every line you reworded: line number, old words → new words.
- Credits spent (from the tool results) and what is left.
- Anything still open that needs my ear or my decision, with line numbers.
```

---

## Notes for whoever hands this out

- The AI app must see the Dhvani tools: in the app, Tools → "Use from AI apps", then restart the AI app.
- Voices and the credit budget are the two places the AI stops. Fill them in the prompt to run hands-off.
- For a quick dub without review, the `dhvani_dub_plan` → `dhvani_dub_start` → `dhvani_dub_result` route also works, but it skips steps 6, 9 and 11–14, and its .srt has one subtitle per line with no size control.
- `dhvani_app_export_srt` is new: it works only in a Dhvani build newer than 1.5.177. Letters are counted as they show on screen, so a Hindi or Bangla conjunct counts as one.
- Claude also offers the shorter built-in commands `/dhvani-dub`, `/dhvani-review` and `/dhvani-deliver`; this prompt does all three in one go, with a budget and a final check.

---

# Many videos into many languages at once

One message is enough. Keep the Dhvani app open; the chat may be closed once it has started.

```text
Use the Dhvani tools (dhvani_batch_*) to dub many videos at once.

Videos (full paths, or one folder):  <D:\Videos\To dub>
Languages:                           <Hindi, Bengali, Tamil>
Most ElevenLabs credits to spend:    <200,000>
Check each translation first?        <no>
Files to make:                       <mp4, wav, srt, project>

1. dhvani_batch_plan with all of them. Show me the dubs, the credits and the time, and wait for my yes.
2. dhvani_batch_start once, with everything in that one call.
3. dhvani_batch_status with waitSeconds 50 until it is finished or needs me; one short line each time.
4. dhvani_batch_results: give me the folders, anything that stopped and why, and the lines I should hear.
Never say yes for me, never change a translation I did not ask you to change, and never call a line right yourself.
```
- For an animation in place of a dub, see `ai-apps-animation-prompt.md`.
- From the release after 1.6.52: `dhvani_app_import_link` opens a YouTube or Drive link, `dhvani_app_grammar` checks the script before the dub, `dhvani_app_script_cuts` cuts by words, pauses and filler words, `dhvani_app_story` makes a film from raw footage, and `dhvani_app_archive` names and files the finished dub.
- From the release after 1.6.63: `dhvani_app_formats` keeps how a whole video is edited under one name and puts it on another ("save this as Sadhguru Reel", later "do this video in Sadhguru Reel"). It saves only what the user agreed to, never changes the words or the dub, and hands back the rules only the AI can follow. From the release after 1.6.69 a format also says which videos it is for (`uses`), so "this is a question and answer reel" is enough: the AI takes the one that fits, and asks when none or several could.
