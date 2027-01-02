# Dhvani: one prompt for a finished reel

Paste it into Claude with Dhvani open. Fill in the six lines at the top; the rest stays as it is.
It needs Dhvani 1.7.22 or newer.

```text
Make this reel in the open Dhvani app, start to finish, with the Dhvani tools only (no clicking in its window). Answer me in Bangla.

VIDEO:    <Drive / YouTube link, or a path. If there is one with no captions, that one is the picture>
SCRIPT:   <dub language, and the script with the speakers' names, pasted at the end>
VOICES:   <Sadhguru = ..., Speaker name = ...>
CREDITS:  <up to 3000, agreed already: dub and retakes>
SAVE IN:  <D:\Reels\Name>
TITLE / END SLIDE: <none>

RULES
- The script's words are mine: never change, drop or add one. Where a line is too long, give me a shorter wording at the end; do not put it in.
- Never more credits than above: set dhvani_credit_limit first. If it would go over, or a voice above is missing or unclear, ask me once, before anything is voiced. Never use a cloned voice of a real person unless I named it.
- Lines I place by hand stay where they are. Spoken words go in captions, never as separate texts.
- Long steps: dhvani_app_wait until done. If a tool fails, tell me what it said; do not work round it.

STEPS
1. Open it: dhvani_app_import_link (look first; of a folder take the clean picture, and the file with sound if the clean one is silent: that one is the project, the clean one its picture with dhvani_app_add_video) or dhvani_app_import. Then dhvani_app_transcribe.
2. Script: dhvani_app_paste_script. Read the lines back: every word of mine there, in order, each with its right speaker. dhvani_app_balance_lines (apply true), then dhvani_app_mark_pauses, pauses where the original pauses.
3. Voices: dhvani_app_set_voices, one for every speaker. Then dhvani_app_dub_sync.
4. Sync: dhvani_app_sync_report, dhvani_app_tune_sync (apply true), dhvani_app_auto_fix. Lines still too long: dhvani_app_retake_lines with direction faster and keepPlaces true, two rounds at most. No line over another unless they overlap in the original. Report again.
5. Laughter and applause: dhvani_app_reactions read, then lay. If steadyNote is there, leave them out and tell me.
6. Captions:
   a. dhvani_app_export_srt once, for the size: maxLinesPerCue 1, maxWordsPerLine 5, maxCharsPerLine 17, maxDurationSeconds 3, minGapFrames 0, includePunctuation true.
   b. dhvani_app_captions read. Write the whole text again as phrases that each mean something by themselves, 2 to 5 words, never a lone word left over, never a noun parted from its postposition or a verb from its helper; then action cut with all of them as texts. Put right what it lists under overTheSize and underAThirdOfASecond.
   c. dhvani_app_caption_style: font Vesper Libre, bold, size 3.4, white, soft shadow, no animation, place bottom, margin 21.
   d. dhvani_app_shots. For splitScreen (two people, one over the other): dhvani_app_captions action look with spans splitScreen, look = split.captionLook, trim true. One person: they stay at the bottom. What it lists under overAShotChange: cut those captions elsewhere and do this step again.
7. Title and end slide, if I gave them.
8. Look: dhvani_app_frames in every shot, and just before and after each change between one person and two. No face covered, no letter cut, every caption in its place. Fix and look again.
9. dhvani_app_qa_report. Then into SAVE IN: dhvani_app_export_srt again in the same size, dhvani_app_export_video (high), dhvani_app_export_project. Look at a few frames of the MP4 itself (dhvani_video_frames) and check that it is as long as the video and has sound.

AT THE END tell me, shortly: the three files; lines in sync, of how many; lines still too long, each with a shorter wording; credits used; what I have to hear myself (the voices, the laughter).

SCRIPT
<paste here>
```

What still needs you: the voices (nobody else can say which one fits), the credits, and your ear at the end.
