/**
 * Help → What's New (desktop/whatsnew.html). One or two short, plain lines per
 * version, newest first. Add the next version's lines here before releasing;
 * versions newer than the running app are not shown.
 */
window.WHATS_NEW = [
  {
    version: '1.7.24',
    changes: [
      'Camera files come straight in: ProRes, DNxHR, MXF and see-through ProRes 4444. Dhvani makes a light copy to edit with, and the MP4 is made from your own file at its full size.',
      'An MP4 with a green screen or an oval mask is made several times quicker, with the same picture.',
      'Export › Format has two HDR films: HLG for phones and YouTube, and HDR10 for televisions. A video filmed in HDR or in a camera’s log keeps its light, and your texts and captions are as bright as paper.',
      'Color › Camera has nine more logs, Apple Log, DJI D-Log and Blackmagic Film among them. In a 10-bit film most clips over V1 keep their 10 bits.',
      'Numbered pictures (a render’s PNGs, EXR, DPX or TIFF frames) dropped in Media become one video. J plays backwards without stutter, and a clip always stands on its very frame.',
    ],
  },
  {
    version: '1.7.23',
    changes: [
      'Texts on T1 and T2 and the second subtitles are trimmed, moved and cut as the captions are since 1.7.21: edges go frame by frame, the middle of a cut moves the cut, , and . move the green edge, and Delete on a cut joins its two halves.',
      'Alt + drag copies a text. With a text picked, S or Ctrl + B cuts it at the playhead and G joins it again. Each trim, move and cut is an Undo step of its own.',
      'A second subtitle that is cut shares its words between the halves, and two of them never show at once. Texts on T1 and T2 can still be on screen together.',
      'A text dragged from T1 down to T2, or back up, shows where it will land.',
    ],
  },
  {
    version: '1.7.22',
    changes: [
      'AI apps such as Claude can finish a reel without clicking in the window: captions cut into phrases that mean something, each timed on the dub, in your words exactly.',
      'They see where the shots change and where two people are one over the other, and put the captions there near the upper one, for those shots only.',
      'The laughter and applause of the original can be laid under the dub, as clips you can move or delete.',
      'When an AI app reads a line again, it can put the other lines back where you had them.',
    ],
  },
  {
    version: '1.7.21',
    changes: [
      'Captions in Video edit are trimmed, moved and cut as in DaVinci. An edge goes frame by frame and stays where you put it. Beside it you see how many frames it moved and how long the caption is now.',
      'Where two captions meet, drag the middle to move the cut, or a little to its side to trim one of them. The edge you press turns green: , and . move it a frame (Shift: 5), and Delete on a cut joins the two.',
      'A moved caption leaves its place empty and covers what you put it over. Alt + drag makes a copy. With Link on, its dub line and the other captions on that line go along.',
      'The Blade, S and Ctrl + B cut a caption exactly at the line. One click only picks a caption; a double-click takes the playhead to it. “Back on its words” in the right-click menu undoes a trim, and every trim, move and cut is an Undo step of its own.',
    ],
  },
  {
    version: '1.7.20',
    changes: [
      'The picture no longer stands still while the playhead runs. Big videos get a light copy by themselves while you work, and the player plays from it: Play, jumps and cuts in V1 are quick, in 4K too. The MP4 is still made from your own video.',
      'While a copy is being made, Video edit shows how far it is. The ⋯ menu of the video has “Light copies by themselves” to turn it off. The old Proxy button is gone.',
      'A video exported again, moved or deleted on disk while its project was open comes back by itself, instead of “This video\'s format can\'t play here”.',
      'When you cut part of a sentence out of V1, its dub line keeps its number, its place and its original.',
    ],
  },
  {
    version: '1.7.19',
    changes: [
      'Your end slide goes on by itself. Give it once in Video edit › Media (9:16, 3:4, 1:1 and 16:9 together), and after every Dub & sync it covers the original’s own closing slide: from the same moment, and as long.',
      'When the dub’s last line runs over, the slide waits for it, and the video still ends where the original did. The voice is never cut off. Dub many puts the slide in its MP4s too.',
      'Want another length? Type it once under the slides: one box for reels, one for wide videos. Or change it for one video in the Inspector.',
      'A video that ends on a moving logo, is talked over to the end, or has no end slide is left as it is. One button there covers the logo, or adds your slide after the end.',
    ],
  },
  {
    version: '1.7.18',
    changes: [
      'See only the tracks you need in Video edit. Click track names (Ctrl + click for more) and press Shift + H: only those stay, with more room. Shift + H again brings back what you had.',
      'Right-click a track\'s name for “Show only this track” or “Hide this track”. Hidden tracks still play and are in the MP4.',
      'The tracks menu is one short list now. When tracks are hidden it turns blue and says “Tracks 2 of 11”; its ✕ shows every track.',
      'Captions, Text and Video in that menu now hide the sound tracks too, so you see only what you picked. Ctrl + A picks only what you can see.',
    ],
  },
  {
    version: '1.7.17',
    changes: [
      'Space plays again every time: after the playhead was dragged quickly, the player could say it was playing while nothing moved, until the app was loaded again. Now it picks itself up and plays on from the same place.',
    ],
  },
  {
    version: '1.7.16',
    changes: [
      'The dub track is calm with several speakers: one line says "280 Clips · 5 speakers". Click it for the list, with each speaker\'s full name, number of lines, solo and mute.',
      'Mute or solo a speaker and that line says so, so you can see why a voice is not heard.',
      'Ctrl + F in Audio edit shows the video in full screen, with the dub\'s line on it. Ctrl + F or Esc goes back.',
      'In Audio edit the list of lines and the Mixer now start closed, so the tracks have more room. This update closes them once; open them with Lines and Mixer at the top and they stay open.',
    ],
  },
  {
    version: '1.7.15',
    changes: [
      'Trim right at a cut, as in DaVinci Resolve. After a split, drag just left of the cut to trim the part before it, just right of it to trim the part after, and the cut itself to move it. On the dub, sounds and video clips.',
      'Click an edge and it stays picked, in green. Comma and full stop move it a frame, with Shift five. Click the cut itself and both sides are picked: Delete then takes the cut out.',
      'While you drag, the frames it moved and the new length are beside the pointer, and white lines show how far it can go.',
      'Fixed: a video dragged from a folder or from Media onto an empty V2 did not come. It does now, and dropped above the top video track it makes a new track.',
      'New pointers for trimming and the Blade, and new icons for Blade and Trim mode.',
    ],
  },
  {
    version: '1.7.14',
    changes: [
      'Fixed: retaking many lines one after another could stop with “Your edits could not be rendered: Failed to allocate memory”. The dub’s file is now made once, when the retakes are done, instead of up to three times a line.',
      'Every edit of a long dub with several speakers needs less memory and is ready sooner. The sound is exactly the same.',
      'Export opened in the middle of a run of retakes still has every take made so far.',
    ],
  },
  {
    version: '1.7.13',
    changes: [
      'New: translation styles of your own. Press Make from my scripts in Translation style and pick scripts you corrected: Dhvani reads your habits out of them as rules, each with a line of yours before and after. Switch a rule off, change it, or write one.',
      'Each style keeps its own sample script, sentences and words, so a talk and a narration never mix. Translations, Dub many and the shorter wordings in Review all follow the style you use.',
      'Script & translation has one card in place of three. The sample script and what Dhvani learned from your scripts are in the same window now, on their own tabs, as you left them.',
      'When an export is done, Dhvani asks once if the lines you corrected should go into your style. Nothing is learned unless you press Add.',
      'Share with my team saves a style as one file. A colleague opens it in Translation style.',
    ],
  },
  {
    version: '1.7.12',
    changes: [
      'New: ElevenLabs’ Audio effects, at no extra credits. Add effect puts the voice Near, Medium or Far from the microphone, on a phone or an old radio, in a room, or with a café or a city behind it.',
      'Text to speech has all four: Distance, Filter, Space and Noise. Preview reads one sentence with them.',
      'The dub has Distance and Filter, in Dub settings, Voice and delivery, and Voice settings. Its retakes get them too. Changed on a finished dub, its lines are voiced again at the next sync.',
    ],
  },
  {
    version: '1.7.11',
    changes: [
      'Nothing jumps aside any more. What comes and goes by itself, such as “Saving…”, a message or a count, no longer pushes the buttons, the timeline or the lines beside it, anywhere in the app.',
      'Video edit and Audio edit: whether the dub is saved, and what an edit did, is told in the bar at the bottom. If a save fails, that bar turns red and stays so until it is saved, with Try again in it.',
      'When Claude or another AI app works in Video edit, its line is in that same bar, so the picture stays as large. Its changes lie over the foot of the tracks.',
      'Review: a running translation, what an edit did, and the bar for ticked cues lie over the end of the list. The list itself stays where it is.',
      'Fixed: in a small window, Fix the picture ran over the timeline. It scrolls now.',
    ],
  },
  {
    version: '1.7.10',
    changes: [
      'In a motion title with a name on coloured bands, the bands now go with the words: a longer name, bigger letters or another font makes the band wider and higher, and the lines over or under it make room.',
      'To keep a band as it is, turn off Grows with its words under Style.',
    ],
  },
  {
    version: '1.7.9',
    changes: [
      'Motion titles, such as a name on coloured bands, can be sized without opening Motion. Under Text: all of it, and each line’s size, font, bold, colour and place. Under Style: the width and height of each band.',
      'Fixed: dragging the corners of such a title on the picture did nothing. It now gets bigger or smaller, and stays where it stands.',
      'Its Position and Time tabs were empty. They work now.',
    ],
  },
  {
    version: '1.7.8',
    changes: [
      'Fixed, when Claude or another AI app works on your dub: the sync report still counted lines where they were before you, or Auto-fix, moved them, so a good dub could look badly out of sync. It counts them where they are now.',
      'Fixed there too: Best sync could find better settings and then put them back, when a line was moved while it was measuring. It now measures again.',
    ],
  },
  {
    version: '1.7.7',
    changes: [
      'Fixed: a video from a newer phone or a good camera (10-bit) came out dark and grey in the MP4 when a look was on it, and H.265 10-bit made by a graphics card came out green. Both keep their colours now.',
      'Voice only (Audio, Mix, Clean up): keeps the voice and takes out a crowd, traffic, a keyboard or music behind it.',
      'Remove a thing (AI tools, Fix the picture): draw a box round a microphone, a cable, a logo or a passer-by, and it goes from the video.',
      'Enlarge, beside it: makes a picture or a short stretch of a small video twice as large, with finer detail. It is slow, so keep the stretch short.',
      'Find a moment by what is seen: type what you look for in the search of Video edit’s Media, such as a man at a blackboard.',
      'Color has a Warper: a net of all the colours. Pull one and only that colour changes. Beside it, a Mixer for red, green and blue, or a black and white picture of your own.',
      'Film look (Color, Effects): the red glow round lamps, a soft bloom, grain and darker corners. Start from 35 mm, 16 mm or Dreamy.',
      'Noise (Color, Look) takes the grain of poor light off a video. Press Set it from the picture; you now see it before you export.',
    ],
  },
  {
    version: '1.7.6',
    changes: [
      'Fixed: now and then the voice stops before the end of a long script, and a line in the dub stayed silent or lost its last words. Dhvani now notices, and has just those lines voiced again by itself.',
      'A line that comes back with no sound at all is voiced again, up to two more times. Lines you locked stay as they are, and Best sync still costs nothing.',
    ],
  },
  {
    version: '1.7.5',
    changes: [
      'Dhvani opens properly when another program on the computer is using its usual connection. Now and then its window could stay without its engine then.',
    ],
  },
  {
    version: '1.7.4',
    changes: [
      'Fixed: with any setting on in Audio, Mix, the dub came out quieter in the MP4 than you heard it, and stereo music lost its left and right. The MP4 now sounds as it plays.',
      'Match the room (Audio, Mix, Dub): the dub sounds as if said where the original was, in a hall, a room or outdoors. Press Match the original, then set how much.',
      'Every sound track has its own fader, EQ and volume line. Alt + V shows the lines: press one and drag it. Send tracks to a bus of your own to move them with one fader.',
      'Fit music to a length: right-click a song, and it is made shorter or longer on its beats, with its own beginning and end.',
      'Color has nodes, Log and HDR wheels, a Gallery to keep a shot’s colours and put them on another, and Parade and three more scopes.',
      'A text can lie on a floor or a wall, or stand in the scene, and stay there while the camera moves: pick the text, then Position.',
      'Multicam can follow who speaks and make the cuts for you. Export has DNxHR and AV1.',
      'Drop other files on V1, choose the track new video goes on, set your own shortcuts, mark a song’s beats on the ruler, and make smart bins.',
    ],
  },
  {
    version: '1.7.3',
    changes: [
      'The original’s pauses go into the dub lines by themselves on Review, before anything is voiced: no button, no word changed. Turn on Timeline to see them. A line with no good place for a pause shows ‖ in amber.',
      'Flow, a new way to translate: each sentence is written first, as it would naturally be said, and only then are the speaker’s pauses placed in it. Pick it beside Translate on Review, in place of Natural.',
      'Sync keeps the pauses the voice makes in the right places, and two people talking quickly stay on time. For a dub you already have, press Sync again: the lines keep the voice they have.',
      'Short pauses are no longer lost in the transcript. This counts for videos transcribed from now on.',
    ],
  },
  {
    version: '1.7.2',
    changes: [
      '3D titles have the light of a film: in Motion, under 3D, Main light, pick Surroundings (Studio, Stage, Fire, Moonlight, Day, Sunset or Night). Gold, steel, stone and glass show what is round them, and the sides and edges of letters are smooth.',
      'Cinema Glow, a new effect: only what is bright glows, softly, and no colour burns out. Streak adds a long line of light. It works on titles and on the video.',
      'Motion blur is smooth however fast a title flies in. 3D titles you made before keep their look until you pick Surroundings for them.',
    ],
  },
  {
    version: '1.7.1',
    changes: [
      'In Video edit the main video (V1) fades in from black and out to it: drag the white handle in a top corner of the video, or of any piece of it, inwards. Or set Fade in and Fade out in the Inspector. Clips over it and the sound stay as they are.',
      'Every track is in sight when Video edit opens: the timeline takes the height its tracks need, and with less room they all get a little smaller. What you size by hand stays; Fit tracks puts it back.',
      'Video edit plays smoothly with clips over V1, and heavy parts are made ready by themselves while you do nothing. A line on the ruler shows them: red is still to be made, blue is ready.',
      'The playhead is heard while you drag it (Shift + S turns it off), and a sound meter always stands beside the timeline.',
      'Color, and Mix under Audio, are pages of their own in Video edit. Esc goes back.',
      'Export has H.265 10-bit. Light copies of big videos in Media are kept when Dhvani closes.',
    ],
  },
  {
    version: '1.7.0',
    changes: [
      'In Audio edit, the project list and the box with Restart now open in front of the timeline. They used to open behind it. The same goes for every menu of the top bar, on every step.',
    ],
  },
  {
    version: '1.6.105',
    changes: [
      'Voice commas: a line the voice would finish well before the original is read with commas only the voice hears, so it stops where the original does and Sync spreads it over the original’s time. Your script and subtitles never get them, and no word changes.',
      'In Review, the open line shows them: click between two words to add or remove one, or pick Auto or None. Lines already dubbed stay as they are. To turn it off: Sync settings, Line ends early, Commas before the dub.',
    ],
  },
  {
    version: '1.6.103',
    changes: [
      'Sample script: give Dhvani a script you like, and translations into that language are written like it: its kind of words, its sentence shape and its punctuation. Its sentences and facts are never taken. Add it on the Translate card, beside Style: paste it, open a file, or take it from a project.',
      'Several samples can be kept for each language, one in use at a time, or none. Review → Script & translation opens the same window. Your own words in a sample are no longer changed for being bookish.',
    ],
  },
  {
    version: '1.6.102',
    changes: [
      'Retake only the picked part of a cut line: pick 5b on the timeline, press T, and only its words are voiced again, the same or in other words. The other parts keep their sound and speed. They move only when the new part needs more room than there is.',
      'In the Retake window the wave shows the parts of the line: click one to pick it, Shift + click to pick up to it. Whole line is one click away.',
    ],
  },
  {
    version: '1.6.101',
    changes: [
      'A project opens where you left it, also after Dhvani was closed: the playhead is at the same second, and Review’s list is at the same line. It used to go back to the start.',
      'A new transcript is cut into lines where a phrase ends, not where a line is full, and a translated sentence is spread evenly over its lines. No word changes.',
    ],
  },
  {
    version: '1.6.100',
    changes: [
      'A line cut in the wrong place: take hold of the cut from its left side, its middle or its right side and move it, in Audio edit and on the sound tracks of Video edit. Both parts follow, and at the end of the line the cut is gone. Shift + drag trims one part alone.',
      'The start or end of a line goes on past a cut both ways, and its hidden sound comes back when you pull it out again.',
      'With the Blade on, a click cuts as before, and a drag moves the cut.',
    ],
  },
  {
    version: '1.6.99',
    changes: [
      'Click the name of an added sound track and press Delete to take the track away; Ctrl or Shift + click picks several. An empty one goes at once, one with clips asks first, and Undo brings it back. The dub, the original and locked tracks stay.',
      'Right-click a track’s name for more: a copy of the track, a colour, its height, and Delete all empty tracks.',
    ],
  },
  {
    version: '1.6.98',
    changes: [
      'Fixed: Split at pauses (D) and Tighten silences (Q) with a clip on an added sound track picked worked on the whole dub instead. They take only the clips you picked now, so one long recording becomes separate clips in its own place.',
      'AI apps can change the clips of your sound tracks: move, trim, split, delete, gain, fades and speed, and lay many files as separate clips on one track. A locked track is left alone, and one Undo takes a change back. Restart the AI app once after this update.',
    ],
  },
  {
    version: '1.6.95',
    changes: [
      'Fixed: in some videos (25 frames a second among them) an advanced transition showed the new shot on both sides in the MP4. It goes from the old shot to the new one now.',
      'Your own animations keep their size on a video of another shape: a wide title on a tall reel was too small to read.',
      'An MP4 with animated titles is made much faster while Dhvani is behind another window.',
      'Transitions and 3D models play smoothly the first time too.',
      'Lower thirds added by AI apps fit a tall video.',
    ],
  },
  {
    version: '1.6.94',
    changes: [
      'Review shows the real length of every line that is already voiced, instead of guessing it again. Change its words, its voice or its speed and it is a guess until the next Sync.',
      'Lines not voiced yet are guessed better: Dhvani learns from each Sync how long your voice takes over each word. Numbers and % are now counted as they are said.',
      'Fixed: Review’s timeline flickered while it scrolled. The wave jumped, a quick scroll showed empty lanes, and the words of the dub changed size.',
    ],
  },
  {
    version: '1.6.93',
    changes: [
      'Motion has a new look and a real curve editor. Things fly round a bend, one shape melts into another, moves spring and bounce, layers come in one after another, and a title can beat with the music or come in on a word of the dub.',
      '3D models: add a .glb file in Motion, turn it, light it and give it a shadow on the floor.',
      'Keep your own animations: they stand in Titles › Mine, and their words, fonts and colours change in the Inspector.',
      'Eight advanced transitions in Effects › Transitions, for cuts of the video and between clips: Cube, Ripple, Swirl, Blocks, Burn, Ink, Broken glass and Stretch push.',
      'AI apps can do all of this too, and make new transitions for you.',
      'Fixed in Motion: it opened on an empty picture, Delete took a whole layer when a keyframe was picked, and Space stopped working after a slider was used.',
    ],
  },
  {
    version: '1.6.92',
    changes: [
      'When Claude, Codex or another AI app changes a voice, it can now undo it. A voice’s name, or a voice you do not have, is refused at once with the voices it may mean.',
      'The Voice changer counts its credits right for very short lines, which are sent with some of the speech around them. They showed less than they cost.',
      'A voice change that fails no longer uses up the credit limit you gave an AI app, and it says which lines were not changed and why.',
    ],
  },
  {
    version: '1.6.91',
    changes: [
      'The fonts that come with Dhvani, Montserrat among them, are always in the font lists. Montserrat was marked as not on this computer, and could go from the list once you picked another font.',
    ],
  },
  {
    version: '1.6.90',
    changes: [
      'Nine new animated lower thirds in Titles › Lower thirds: Clean plate, ribbon, underline, frame, slant, tag, slant grey, chip and stripe. A line draws up, the plates open with the name on them and the role slides out; at the end it all goes back the same way.',
      'Type the name and role in the Inspector and the plate fits them, in Indian letters too. The font, size and every colour are there as well, and a double-click opens it in Motion to change any part.',
      'Make its clip longer or shorter: it still comes in at the start and goes out at the end.',
      'Text that blurs in Motion titles draws much faster, above all on a computer without a graphics card.',
      'AI apps can make an animation from an empty project, with pictures and logos from your files.',
      'Joined letters such as those in অ্যানিমেশন stay whole when they move.',
    ],
  },
  {
    version: '1.6.89',
    changes: [
      'A long dub is calm to look at from afar. Zoomed out, lines too narrow to tell apart are joined into larger clips in one colour a track, on the Dub page, in Audio edit and in Video edit, captions too. Zoom in and every line comes back in its own colour. Only the drawing joins: no line moves or changes.',
      'Places in the dub with no voice stay open, so you can spot them with the whole dub in view.',
      'From afar, a click picks the one line under the pointer, and a drag no longer moves a line by accident. Zoom in to move or trim it; several picked lines still move together.',
      'The name of a track no longer lies over its clip count.',
    ],
  },
  {
    version: '1.6.88',
    changes: [
      'Editing the timeline stays smooth however long you have been working. Each edit used to save your whole undo history again, so the window stuck a little more with every hour of edits.',
      'Zooming on a whole long dub is quicker, and Video edit plays much more smoothly when the whole timeline is in view.',
      'Your projects and their undo steps carry over. If you open one in an older Dhvani afterwards, everything is there except its undo steps.',
    ],
  },
  {
    version: '1.6.87',
    changes: [
      'The Retake window has a new look. The line’s words are the biggest thing in it, and a thin line under them shows how much of the slot they fill.',
      'Whole line or Picked words, at the top, chooses what you retake. With Picked words open, Retake waits until you pick some, so a whole line is never voiced by mistake.',
      'Every take is drawn as its own wave on one time scale, with a line where the slot ends, so you see at once which takes fit. A take in other words shows only the words that differ.',
      'The Retake button stays at the foot of the window and says how many takes and characters it will use.',
    ],
  },
  {
    version: '1.6.86',
    changes: [
      'In Review’s timeline the seconds the speaker pauses are written in the gap of the wave. Point at that place in the dub and choose Auto, Cut or Don’t cut.',
      'The row over the timeline is gone. Pauses, Fit, Line numbers and the zoom stand beside the scroll bar, and a click on the seconds there shows 10 seconds, 30 seconds, 1 minute or the whole track.',
      'A line on the timeline has the same number as its cue in the list, and a line too long for its room keeps all its words where you can read them.',
      'Dragging a line no longer selects text on the way.',
    ],
  },
  {
    version: '1.6.85',
    changes: [
      'In Audio edit and Video edit each clip is a deep shade of its line’s colour, with the wave in the colour itself. The wave was nearly white and hid the colour of loud clips.',
      'The line colours are now blue, rose, teal and apricot, everywhere lines have a colour. Music is a quiet grey, and a clip of the original on the dub is violet.',
      'Clips are coloured by line from the start. To have them all green, open ⋯ and pick DaVinci green under Clip colours.',
    ],
  },
  {
    version: '1.6.84',
    changes: [
      'In Review’s timeline, point between two words of a dub line and scissors come out right there. Only the scissors, or S, cut the line; a click on the line just picks it.',
      'To join a cut line again, point at the gap and press the button that shows. A small notch marks the places a cut sounds best.',
      'The timeline has one view now, Bars, with the original’s wave, its words and the dub’s words together. Wave and Blocks are gone.',
    ],
  },
  {
    version: '1.6.83',
    changes: [
      'In Review’s timeline each line now stands on one column of its colour, as long as the original speaks. A dub shorter than that leaves the column empty at its end, a longer one sticks out, and what runs past its room is red.',
      'Wave: the original’s voice stands on a line and the dub hangs under it. Blocks: the words are at a size you can read, and a small mark shows when each is said. Bars: the original’s words under its wave, the dub’s below them.',
      'The line number is there once, and the seconds show when you point at a line or it is being heard. Moving, stretching, cutting and typing in a line work as before.',
    ],
  },
  {
    version: '1.6.82',
    changes: [
      'A line you delete goes quiet the moment you press Delete, at every speed. At 1.25× or 1.5× it used to be heard until the dub was saved again.',
      'On a long dub an edit is in the saved file in a few seconds. It took over a minute with 1,400 lines.',
      'Delete takes only what you see picked. With a stretch of the Original picked, it used to take a line of the dub picked before it.',
      'A deleted piece of the video no longer leaves its line drawn on the Original track.',
    ],
  },
  {
    version: '1.6.81',
    changes: [
      'In Review, turn on Fit (the timer icon) and a small mark says how a line fits its time: a dot after the line in Cues, a thin line under its words in Script. Red is too long, amber just fits, blue ends early. Rest the pointer on a line to see by how much.',
      'The notes under the lines and the counts beside the paragraphs are gone. Script marks lines that end early too.',
      'In Script, the line being heard stands in a white light, so it is not taken for one of these marks.',
    ],
  },
  {
    version: '1.6.80',
    changes: [
      'The way back to where you were listening, ← and ▾, is now with the tools over the timeline, beside Snap, in Audio edit and Video edit. Nothing covers the ruler any more. Rest the pointer on ← to see where it goes.',
      'In a narrow window the tools of Audio edit no longer run under the Play buttons.',
    ],
  },
  {
    version: '1.6.79',
    changes: [
      'Pick a voice for Sadhguru once, and every new file dubbed into that language starts with it, whatever language its sound is in. Each dub language has its own; see them in Tools and settings › Memory.',
      'Dhvani picks voices by who speaks only when you press Auto cast. A voice you picked yourself stays.',
      'Dub & sync does not start while a speaker has no voice: Cast opens and shows who. Pick one, or press Auto cast, and start the dub from there.',
    ],
  },
  {
    version: '1.6.78',
    changes: [
      'ElevenLabs stops 19 of its own voices after 31 December 2026: Roger, Sarah, George, Brian, Lily and others. Dhvani now says so in Cast and beside every voice it shows.',
      'Pick such a voice in Cast, then See … instead: it opens the voice ElevenLabs suggests, to hear before you choose. Nothing is changed for you.',
      'Auto cast takes one of these voices only when there is no other.',
    ],
  },
  {
    version: '1.6.77',
    changes: [
      'A text can stick to a moving thing. Pick the text, Position › Stick to a thing › Pick a thing, and draw a box round it: the text goes with it, bigger and smaller too. On a sign or a screen, turn on Lie flat on it and the text leans with it. Clips and masks can stick to things too.',
      'Masks with curves, on clips and on the video itself: Video › Masks in the Inspector. Ellipse, Rectangle or Pen, several together (Add, Subtract, Intersect, Difference), with a soft edge, expansion, opacity and keyframes. DaVinci Resolve gets a masked clip already cut out.',
      'MP4s made on Windows keep the colours of your video. With a clip, a zoom or an effect on it, reds leaned a little to orange and greens were darker.',
      'A longer MP4 with Motion effects on the video no longer stops halfway.',
    ],
  },
  {
    version: '1.6.75',
    changes: [
      'Lost your place on a long track? In Audio edit and Video edit, Alt + ← or the ← beside the timecode goes back to where you were listening, from the start of the sentence, and plays on. Alt + → goes forward again.',
      '▾ beside it lists the last 20 places you listened at, with the time and the line said there, also after Dhvani was closed.',
      'The scroll bar under the tracks only scrolls now: drag it anywhere, its ends too. Zoom is on Ctrl + scroll, = and −, the slider and Shift + Z.',
    ],
  },
  {
    version: '1.6.74',
    changes: [
      'Copy in one project and paste in another. In Video edit, Ctrl + C on clips or texts, open the other project, then Ctrl + V: they land at the playhead with all their settings, their sound and their file. One Undo takes them off. It works between two timelines of a project too.',
      'A line of the dub is pasted as a sound; the Inspector says which project it is from and opens it, to retake the line there. A caption is pasted as a text that looks like it.',
      'Click the project\'s name: the projects you have open are on top, with where you left each one or how far its dub is. Ctrl + ` goes to the one before and back.',
      'A project you go back to opens as you left it: the same page, playhead, zoom and what was picked.',
    ],
  },
  {
    version: '1.6.73',
    changes: [
      'Effects on the video itself: old tape, a warp, glow, mosaic, and the ones AI apps made for you now go on the picture of your video, not only on titles. Pick the video or a clip, then Effects › Motion effects in the Inspector. Each has a switch, sliders and keyframes.',
      'Ask Claude, Codex or another AI app: "make 2 to 5 seconds look like old tape". It puts the effect there and looks at the frames. The preview shows it live and the MP4 has the same; an MP4 with effects takes longer to make.',
      'AI apps see the right frame when they ask for the very start of one, and no longer say that Dhvani is closed right after long work.',
    ],
  },
  {
    version: '1.6.72',
    changes: [
      'Ask Claude, Codex or another AI app for an effect Dhvani does not have, such as a lens flare, old tape or fire on the letters, and it makes it. It looks at the result, puts it right, and keeps it in Dhvani under a name.',
      'Your effects are in Motion, in the Library under Effects, for every project. Click one to put it on the picked layer; strength, colours and places are in the Inspector, with keyframes.',
      'They go on titles and over the video. They cannot change the video itself yet.',
    ],
  },
  {
    version: '1.6.71',
    changes: [
      'Motion: the first code expression (one that starts with js:) no longer fails on a slow or busy computer.',
      'The plain zip bundle (dhvani-1.6.71.zip): Claude, Codex, Antigravity and Cursor can start Dhvani\'s tools from it now. The Windows, Mac and Linux apps always could.',
    ],
  },
  {
    version: '1.6.70',
    changes: [
      'Auto-fix no longer freezes Dhvani on a long dub, and it is done much sooner. A dub of about 1,500 lines could hold the window still for a minute; now you can go on editing while it works. What it fixes is the same as before.',
      'Formats: say which videos each one is for, such as "question and answer reels", in the new line For which videos (Tools › Formats). Formats you saved before are as they were; add the line to them when you like.',
      'Video edit, Chat knows your formats. Say "make this a Satsang reel", in any language, and it goes on the video. Say only what kind of reel it is, and Chat takes the format that is for it, or asks you when it is not sure. It stays only after you press Keep.',
      'Claude, Codex and other AI apps pick a format the same way.',
    ],
  },
  {
    version: '1.6.69',
    changes: [
      'A sentence is no longer cut in the middle. When the speaker stops for a while inside a sentence, up to 10 seconds, Natural and Full now translate the whole sentence together, and the voice still stops where the speaker did. Before, a pause over 2.5 seconds made two halves that meant little on their own.',
      'Natural and Full also find most full stops the transcription put in the middle of a sentence, and translate past them. Your transcript is not changed.',
      'An SRT file translated through Claude or another AI app is written by whole sentences too, with the same times. For a project translated before, use Re-translate to get all this.',
    ],
  },
  {
    version: '1.6.68',
    changes: [
      'Claude, Codex, Antigravity and Cursor can now see the video they are editing. They look at the moment they changed, just as the MP4 will have it, and fix what is wrong before they say it is done. No MP4 has to be made first.',
      'They now know everything Motion can do: solid 3D letters in marble, glass, wood or metal, fire, smoke, water, sparks and confetti, bending, and a moving camera. Just ask for it.',
      'When you ask for an effect Dhvani does not have, the AI app is told so, and what there is instead.',
    ],
  },
  {
    version: '1.6.67',
    changes: [
      'Claude can find the best sync for a dub. Ask it for the best sync: it tries many settings on the voice you already have, measures every part of every line, and keeps the closest. No line is voiced again and no word is changed. If the new one is not better, the dub before comes back.',
      'It can also divide your script over the lines again, word for word the same, so a sentence ends where its line does. Best before Dub & sync.',
      'The sync report Claude reads now shows lines that start on time but drift inside, and by how much.',
    ],
  },
  {
    version: '1.6.66',
    changes: [
      'Editing long projects is much lighter: the video and the dub audio are written to disk only when they change, not again at every edit.',
      'While you edit on the timeline, the dub\'s file is made once you stop for a few seconds. An export always puts your last edits in first.',
      'Projects opened in this version do not show in an older Dhvani. Nothing in them is lost: they are all here.',
    ],
  },
  {
    version: '1.6.65',
    changes: [
      'Six ready-made formats: Miracle of Mind, Sadhguru Reel, Quote, Key word, Clean and Long talk. Each sets its own font, letter size and words a line for all twelve Indian dub languages, on reels, square and wide videos. Tools › Formats: use one as it is, or copy it to add your logo and change anything.',
      'Their fonts come with Dhvani, so a video looks the same on every computer. You can still pick your own.',
      'Words a line set by a format now belong to that project only. A logo keeps its own colour over a black and white picture.',
    ],
  },
  {
    version: '1.6.64',
    changes: [
      'Formats: save how a whole video is edited under one name (captions, title, logo, bottom fade, end card, zoom cuts, colour, music level) and put it on any other video. Say it in words or take it from a project you edited: Tools › Formats, or AI tools › Format in Video edit.',
      'A format gives each dub language its own title and caption font, from the fonts on your computer, and you can change them. The words and the dub never change.',
      'Claude, Codex and other AI apps can save, change and use your formats by name.',
    ],
  },
  {
    version: '1.6.63',
    changes: [
      "Fit to the voice's speed is always there now, on the Translate card and in the Re-translate window, and works before a voice is picked too. Lines still too long are said shorter without losing meaning, and after Sync may play up to 1.15× faster. Turn it off and lines keep their natural length.",
      'Time first and Meaning first are one now, with nothing to pick: each line stays in its time and keeps every idea.',
      'Cleaner translations: no letters of another language inside a word, and "introvert" and "extrovert" are said in English, as people say them.',
    ],
  },
  {
    version: '1.6.62',
    changes: [
      'Playing never stays stuck. When the sound stops answering inside Dhvani, it starts again by itself after about two seconds and plays on from the same place. Before, Play showed as on, the time stood still, and no video played until the page was loaded again.',
    ],
  },
  {
    version: '1.6.61',
    changes: [
      'A voice you pick stays. Dub & sync and Auto cast never change it, whatever its language, and each project keeps its own main voice. Speakers you picked nothing for still get a voice by themselves.',
      'Cast: Keep makes a voice that is already there yours. A speaker you set to Man or Woman always gets such a voice.',
    ],
  },
  {
    version: '1.6.60',
    changes: [
      'Dub & sync starts the dub at once. The window that listed lines too long for their place, and looked for shorter wordings first, is gone. Auto-fix still brings lines in after the dub, and your words stay as they are.',
    ],
  },
  {
    version: '1.6.59',
    changes: [
      'Hindi translation always says "वो", never "वह" or "वे", and writes जरूरत, सिर्फ and खास without the dot. ड़ and ढ़ stay as they are. It works in every translation mode; other languages do not change.',
      'A Hindi script you pasted, and projects you already translated, keep their own spelling.',
    ],
  },
  {
    version: '1.6.58',
    changes: [
      'Audio edit is one page now: every line with its original and dub words side by side, the video beside them, and the timeline under both. Click a line to go to it, double-click to play it.',
      'Audio edit has a Mixer: press its button for a fader, mute, solo and meter for the original, the dub, each speaker and each audio track.',
      'Lines, Meters, Video and Mixer open and close from the top row. Drag the bar in the middle to give the lines or the timeline more room.',
    ],
  },
  {
    version: '1.6.57',
    changes: [
      'Review: red, yellow and blue marks no longer flash on the lines and go. How each line fits its time now shows only when you press Fit, the timer icon above the list, in Cues and in Script.',
    ],
  },
  {
    version: '1.6.56',
    changes: [
      'Menus and small windows now open and close smoothly: dropdowns, dates, colours, the project list, Sync report, and View and Hints in Review.',
      'Dub page: Sync report is now a quiet button beside Sync again. The row above has only Audio edit and Video edit.',
    ],
  },
  {
    version: '1.6.55',
    changes: [
      'Use from AI apps: when Claude or another AI app works in Dhvani, you now see it where it happens. In Video edit it has a track of its own under the dub, and one line over the timeline says what it does and why, with Pause and Stop.',
      'Put back any one change it made and keep the rest. Hold a button to see the picture as it was before, go through the changes one by one, then press Keep. What you changed yourself is left alone.',
      'It can show its plan first, so you can take a step out, and ask you a question over the timeline, such as before spending credits.',
      'An MP4 an AI app asks for is made while you go on working. The line shows how far it really is, and no longer says finished too early.',
    ],
  },
  {
    version: '1.6.54',
    changes: [
      'Video edit: Chat, first in the row on the left. Say what should be on the video, such as “put a river here, zoom in slowly, yellow words on top”, and it is made on the line at the playhead. Everything is a draft until you press Keep, and one Ctrl+Z takes it back.',
      'Change a picture by saying so: make it night, or take the pole away. Mark a place to change only that, Compare before and after, and go back to any version. The video’s own frame can be changed too, as a still picture. It uses your picture model, which must be able to change pictures.',
      'The Chat tells you what it could not do. It never changes the face or body of a person in a picture.',
    ],
  },
  {
    version: '1.6.53',
    changes: [
      'Use from AI apps: Claude, Codex, Antigravity and Cursor can now do nearly everything in Dhvani. New for them: Story, Say it, Memory, the voice changer, cutting by words and pauses, V1 pieces and effects, EQ and master, timelines, clip takes, Check grammar, YouTube and Drive links, ClickUp and the archive. Deleting a project stays yours to do.',
      'An AI app’s edit is never done twice when it sends many in a row, and its first one after the window reloads no longer waits.',
      'Video edit: a cut on V1 no longer shortens it when its pieces were moved past the end of the video.',
    ],
  },
  {
    version: '1.6.52',
    changes: [
      'Review: Check meaning and flow, beside Check grammar. It reads any dub script against the original, in every dub language, whoever wrote it, and shows meaning that was lost or changed, unnatural word order and pauses in the wrong place. It uses your text model, and nothing changes until you press Accept.',
      'Pauses that cut a phrase in two are found for free. The fix only moves words to the line beside it.',
      'QA now says Not checked when nobody has read a line for meaning. An edited line goes back to Not checked.',
    ],
  },
  {
    version: '1.6.51',
    changes: [
      'AI tools, Story: the texts now find their own place. They keep off faces, logos and words already in the video, and choose a calm part of the picture. Move one by hand and it stays; Place, Auto in the Super text card gives the choice back.',
      'Five designs for the super text: Cinema, Headline, Highlight, Soft and Side bar. All come in calmly, word after word, with no pops or slides.',
      'Text in: show the super text in another language, such as Hindi, while the voice stays as it is.',
    ],
  },
  {
    version: '1.6.50',
    changes: [
      'Your projects: the one you worked on last is always on top when the window opens. The new Newest first button turns the list round, oldest first.',
    ],
  },
  {
    version: '1.6.49',
    changes: [
      'Review, Script view: the dub is now one page to write on, as in a document. Select across sentences and paragraphs, cut, copy, paste, delete, or drag words to another place. One Ctrl+Z takes a cut, a paste or a move back.',
      'Put a line before or after another: drag it, cut it and paste it between two lines, or press Alt+Shift+Up or Down. The lines it passes move over.',
      'The row of signs and buttons under the script is gone. Right-click has cut, copy, paste, move, play from this line and the on-screen keyboard.',
    ],
  },
  {
    version: '1.6.48',
    changes: [
      'Help, Save problem report: when a video does not open, stands still while the sound plays, or stutters, the report now says so and why, with its codec and size. The name of the file is left out.',
      'The report also says which graphics card the computer has, and whether that card or the processor plays H.264, HEVC, VP9 and AV1.',
    ],
  },
  {
    version: '1.6.47',
    changes: [
      'Memory, in Tools: tell Dhvani how you work, in any language, such as "subtitles never more than two lines", and new projects start that way, from the translation to the export. It also asks when you change the same word in three lines or choose the same thing in three projects. Nothing is kept without your yes.',
      'Video edit: AI tools has a new page, Story. Give it raw footage: it looks at every shot, hears what is said and drafts a short film with big moving texts in the speaker\'s own words, on a timeline of its own. Change what you like, then Keep. It uses your AI key, and ElevenLabs to hear the footage.',
      'My style: Story sees which looks you choose again and again, and asks whether to use them in your next film.',
    ],
  },
  {
    version: '1.6.46',
    changes: [
      'ClickUp takes one line on the first page, as Projects does. All tasks opens a window with everything: people on the left, tasks grouped by status in ClickUp\'s own colours, with the day, the script and who works on each, and a box to find a task.',
      'The ClickUp Expert view has the same look, and its People column now shows who dubs, proofreads and edits.',
    ],
  },
  {
    version: '1.6.45',
    changes: [
      'Review: click a line and type, right where the words are. No box opens around it or under it, and the lines never move.',
      'Review: the tags of a line open from the small tag button at its end, in a window of their own.',
    ],
  },
  {
    version: '1.6.44',
    changes: [
      'Smooth Cut now works on Linux too, where the cut stayed a plain one. On Windows it moves evenly from its very first picture.',
    ],
  },
  {
    version: '1.6.43',
    changes: [
      'Video edit, putting clips in: Replace (F11) and Fit to Fill (Shift + F11), several takes in one clip (Alt + T), and picked clips as one clip with a timeline of its own (Ctrl + Shift + G). Swap two clips, cut every track at once (Ctrl + Shift + B), or hold everything after the playhead (Y).',
      'Video edit, trimming: press T for Trim mode and move a cut with J, K and L while you see both sides. The sound of V1 trims on its own, and Smooth Cut hides the jump where you cut someone speaking.',
      'Colour only the person or only the background, or blur what is behind them. Render in place makes a heavy clip play smoothly, and the original stays.',
    ],
  },
  {
    version: '1.6.42',
    changes: [
      'Video edit: AI tools has a new page, Say it. Write in any language what a text should do, such as "drops in, then glows", and see it on the picture as a draft. Say more to change it, and Keep to put it in the project. It uses your AI key.',
      'Moving texts, captions and motion clips are smoother in the MP4: every frame of the video gets its own picture.',
    ],
  },
  {
    version: '1.6.41',
    changes: [
      'Video edit: the two Link buttons in the timeline bar no longer look alike. The voice over a caption keeps the captions and the dub together; the chain keeps a clip and its own sound together.',
    ],
  },
  {
    version: '1.6.40',
    changes: [
      'After a retake, subtitles stay on the words: each one goes where the new take says it, also when you edited the subtitles by hand.',
      'A retake no longer loses words. Every word of the line is heard, also when a piece of the old take was trimmed or deleted, and two pieces of a line no longer play over each other.',
    ],
  },
  {
    version: '1.6.39',
    changes: [
      'Video edit: click the main video (V1) to pick it, even before you cut it, and drag its edges to trim. Nothing is lost: drag the edge back out and the video returns with its dub and captions.',
      'Shift + drag an edge and what comes after moves along, so no gap is left. Drag the cut between two pieces to move it, and see the picture on both sides as you go.',
    ],
  },
  {
    version: '1.6.38',
    changes: [
      'Video edit: pieces of the video on V1 can be moved, with a gap between them if you like. Del leaves the gap, Shift + Del closes it. New keys: Shift + [ and ] trim to the playhead, D turns a clip off, Ctrl + D copies it.',
      'Video edit: second subtitles (ST2), an adjustment clip that colours everything under it, and new picture tools: change just one colour, sharpen, vignette and grain.',
      'The timeline is easier to read: clearer lines between tracks, time lines running down through them, and a divider under the subtitles that you can drag. How the video clips look is now in View options, at the left end of the timeline bar.',
    ],
  },
  {
    version: '1.6.37',
    changes: [
      'Music no longer gets quieter by itself while the dub speaks, in Video edit or in the MP4, old projects included. If you want it to, switch on Lower it while the dub speaks in Video edit, Audio, Mix, Music.',
      'One loud moment no longer makes the whole dub quieter: every line stays as loud as you set it. In a project made before, change anything in Audio edit once to make its dub again.',
    ],
  },
  {
    version: '1.6.36',
    changes: [
      'Export is one page now. Tick everything you want at the left, such as the video, subtitles, dub audio, DaVinci and the script, and one Export makes it all. Your ticks are remembered for the next dub.',
      'A file that fails does not stop the others, and Try again makes the ones that are missing.',
      'Audio edit: Ctrl + X cuts lines and clips and Ctrl + V puts them at the playhead. Shift + Del removes them and closes the gap. The padlock on a track keeps everything on it in place.',
    ],
  },
  {
    version: '1.6.35',
    changes: [
      'Dhvani can learn from the scripts you correct. When a translation is right, open Learned from your scripts in Tools and press Learn from this script: the next translations into that language follow the way you write.',
      'When you change the same word the same way in three sentences, Dhvani asks if it should always say it your way. You can take any sentence out again, or switch learning off for a language.',
    ],
  },
  {
    version: '1.6.34',
    changes: [
      'Dhvani now opens without any keys. Press Continue without keys in the welcome window, and open projects, edit videos and export as usual.',
      'When a step does need a key, such as Transcribe, Dhvani says which one and Add key takes you straight to where you paste it.',
    ],
  },
  {
    version: '1.6.33',
    changes: [
      "Phonetic typing now works like Google Input Tools: however fast you type, each word gets Google's spelling, and the last choice in the list is always your own English word. Malayalam gains the most.",
      'Clicking away without a Space now turns the last word into the script too. Press Esc to keep a word in English.',
      'With no internet, words you have typed before keep their right spelling, and new Malayalam words are spelled much better.',
    ],
  },
  {
    version: '1.6.32',
    changes: [
      'Export: no more loading ring on the tab. While an MP4 is made and you look at another tab, a thin line under Video shows how far it is.',
    ],
  },
  {
    version: '1.6.31',
    changes: [
      'Dub many, on the first page and in Tools: several files into several languages in one go, with the credits shown first and a limit you set. It works on by itself, also after a restart.',
      'Lines it is not sure of are listed to hear, original beside dub. The dub is the voice alone: the original music is not in its video yet.',
      'Claude, Codex, Antigravity and Cursor can ask for many dubs in one message. Restart that app after this update.',
    ],
  },
  {
    version: '1.6.30',
    changes: [
      'The voice changer shows every line of the dub: pick a voice for each speaker, try one line first, and hear it before and after. The cost shows before anything is sent.',
      "It uses ElevenLabs' new Voice Changer v2, and lists the lines worth a second listen, with the word that went missing.",
      'Effects go on the lines you pick and keep their length, and recordings over 5 minutes work.',
    ],
  },
  {
    version: '1.6.29',
    changes: [
      'Export is one window with its tabs at the top. They slide from one to another, with no blink or jump, and Subtitles is one of them.',
      'What you typed or picked in Export stays while you look at another tab, and an MP4 being made goes on.',
      'Set up the archive opens over the Export window, not behind it.',
    ],
  },
  {
    version: '1.6.28',
    changes: [
      'Text to speech, Voice changer and Voice settings now list every voice too, yours and the whole ElevenLabs library, in the same window as the Cast.',
      'With several speakers, the voice changer shows them all at the left, and who each one is changed into.',
      'A voice already on your ElevenLabs account is never offered to be added again.',
    ],
  },
  {
    version: '1.6.27',
    changes: [
      'Start a dub from a YouTube or Google Drive link: paste it on the first page, and the video is downloaded and transcribed. A download that is cut short goes on from where it was.',
      'One Cast window for every speaker, with all your voices and the whole ElevenLabs library in one list. Search in any script, by name, language, man or woman, age or style.',
      'In Video edit, an animation or caption style goes on every caption you picked, not only the last one. Click Captions at the left of its track to pick them all.',
    ],
  },
  {
    version: '1.6.26',
    changes: [
      'A new take that is too long for its place now makes its own room: its pauses close up, it moves into the silence beside it, plays up to 8% faster, and the lines around it move a little. One Undo takes it back.',
      'Putting a take in the dub makes two lines play at once only where two speakers talk at once in the original.',
    ],
  },
  {
    version: '1.6.25',
    changes: [
      'Someone who speaks only once, such as a person asking one short question, is now their own speaker.',
      'Dub & sync picks the voices still missing: it hears each speaker and gives them a man\'s, woman\'s or child\'s voice, from your earlier dubs when it can. Voices you picked for speakers stay.',
      'A Sadhguru voice made for another Indian language is changed to the dub language\'s before the first dub.',
    ],
  },
  {
    version: '1.6.24',
    changes: [
      'Transcribe audio finds the spoken language by itself, always. The language menu beside it is gone.',
      'Export subtitles is a large window again: settings, subtitles and the video stand side by side, with many more subtitles in sight and a much bigger video.',
      'Its settings are tidied into four short parts, and a Settings button puts them away for more room.',
    ],
  },
  {
    version: '1.6.23',
    changes: [
      'Video edit has a Script panel: drag over words and press Delete, and the video is cut there. Go by the dub\'s words or the original\'s.',
      'In the same panel one button cuts every long pause, and another cuts filler words such as um and uh.',
      'A video with hundreds of cuts now exports with every cut in it.',
    ],
  },
  {
    version: '1.6.22',
    changes: [
      'Every icon is drawn again: sharp lines at any spacing, a soft inside, and deeper where it is picked.',
      'Video edit has new icons on its left side for Media, Titles, Effects, Captions, Color, Audio, AI tools and Motion.',
      'Video edit\'s top bar keeps only what you use while editing. New dub is now in the menu under the project\'s name.',
    ],
  },
  {
    version: '1.6.21',
    changes: [
      'Exit asks first: while the render queue is making videos, nothing stops until you choose, and "Keep making them" really keeps them going.',
      'When you close Dhvani, everything keeps running until your projects have finished saving.',
      'Closing Dhvani while it is still starting no longer shows an error.',
    ],
  },
  {
    version: '1.6.20',
    changes: [
      'On Windows one restart always opens the newest version, even if another update came out while one was waiting.',
      '3-Step Script: the examples it learns from are now in the language you are dubbing into, so the script sounds more like people talk.',
      'Assamese line lengths are counted right, so lines fit their time better.',
    ],
  },
  {
    version: '1.6.19',
    changes: [
      'Animation builder: make your own text animation out of layers, or start from 243 ready ones in Effects. It works on captions too.',
      'Icons in Titles: 5,654 of them, found by typing in English, Bangla or Hindi. Put one on its own or beside a text, and let it draw itself.',
      'A tidier Texts page: your words show in every card, and pointing at a card shows it on the video.',
      '3D and animated titles are in Motion only now, with your own under Mine. One you add shows on the picture at once, and fits a tall video.',
    ],
  },
  {
    version: '1.6.18',
    changes: [
      'A large player in Review: the video takes its own shape, so an upright one fills the height with no black sides, and the script gets more room.',
      'The line being said always shows under the video, in both languages, and the picture stays still as the lines change.',
      'In Video edit the mouse wheel moves the timeline back and forth in time again; over the track names it moves the tracks.',
    ],
  },
  {
    version: '1.6.17',
    changes: [
      'Copy animation now copies the whole graphic from a reference video: words, bars, lines, circles and logo, each a layer with a clear background, in your own words.',
      'Compare the copy with the reference side by side, and change how each layer moves, its colour, size and place.',
      'A clear SRT on/off switch on the timeline. One line can be turned off too, and subtitles move out of the way of a copied animation.',
      'Motion titles now move in the preview and in clips made for DaVinci.',
    ],
  },
  {
    version: '1.6.16',
    changes: [
      'A clean Media bin: one bar over the files, cards or a list, and everything else a file can do in its right-click menu. The search finds keywords and bins too.',
      'In Audio edit and Video edit, scrolling back no longer jumps forward, and zooming while playing keeps the playhead in sight.',
      'Effects show clearer small pictures, and choices in the Inspector are no longer cut off.',
    ],
  },
  {
    version: '1.6.15',
    changes: [
      'Video edit is a step of its own after Dub, with every panel at the left, one Export window, and Effects in one list.',
      'Fusion is now Motion: 3D titles in gold, glass, marble and more, 12 ready ones, and your video behind them.',
      'Lines are fitted before the voice reads them, and Auto-fix runs by itself after Sync. You can turn it off in Sync settings.',
      'Each track has its own sound settings, V1 takes effects like Glitch and Speed ramp, and you can record a voice-over on the timeline.',
    ],
  },
  {
    version: '1.6.14',
    changes: [
      'Subtitles no longer miss words that only a copied piece of a line says.',
      'Using a retake in new words now also updates subtitles you edited by hand, and a copied piece updates the script. One Undo takes it all back.',
    ],
  },
  {
    version: '1.6.12',
    changes: [
      'Append video and audio beyond the original, drop several clips at once and open Sync report only when you need it.',
      'Use Fusion mattes and new colour controls, export surround mixes and channel WAVs, or send a rendered master to Resolve.',
    ],
  },
  {
    version: '1.6.11',
    changes: [
      'A retake of several lines from an AI app now voices every line, and a longer take moves clear of the next line instead of playing over it.',
      'AI apps can copy a text animation from a reference video onto your video, in your own words.',
    ],
  },
  {
    version: '1.6.10',
    changes: [
      'Auto cast: after the transcript, Sadhguru always gets the Sadhguru voice, and everyone else a voice of who they are: a man\'s, a woman\'s, a child\'s or a crowd\'s. Voices you pick stay. Auto cast in the Cast runs it again.',
    ],
  },
  {
    version: '1.6.9',
    changes: [
      'Detach the Library or Inspector, save layouts, optimize media and switch multicam angles with number keys.',
      'Track rectangular colour windows and planar camera motion, record gain changes and queue multiple export formats.',
    ],
  },
  {
    version: '1.6.8',
    changes: [
      'Edit with dual viewers, custom bins, multicam cuts and a compound timeline. Open Deliver to export or queue a render.',
      'Create 3D titles and animations with keyframes, masks, tracking and Fusion effect nodes.',
      'Stack colour grades, isolate hues and adjust dub gain, EQ and compression.',
    ],
  },
  {
    version: '1.6.7',
    changes: [
      'From ClickUp: pick your name to see all your tasks, grouped by status, with your part on each and Start on the first. Names come from the task\'s Dubbing, Proofing and Editing fields.',
      'A task that already has a project offers Go to project, and the ClickUp list is no longer read again every time you come back to the Upload page.',
    ],
  },
  {
    version: '1.6.6',
    changes: [
      'A calmer top bar in one slim row. Click the project\'s name to open another project; the steps are plain tabs, and Ctrl + 1, 2 and 3 open them.',
      'The top bar shows how many ElevenLabs characters you have left, with a small meter that turns amber, then red, as they run low.',
    ],
  },
  {
    version: '1.6.5',
    changes: [
      'Video edit: the Library and the Inspector can run full height, down beside the timeline, as in DaVinci Resolve. Click the button in the panel\'s head; click it again to put it back above the timeline.',
    ],
  },
  {
    version: '1.6.3',
    changes: [
      'Edit timing and Video edit: during play, the timeline turns to the next page when the playhead runs off the right edge, as in DaVinci Resolve. This now happens even after you scroll or zoom by hand.',
    ],
  },
  {
    version: '1.6.0',
    changes: [
      'Text behind a person in Video Edit fits them more closely: the cut-out now follows the real edges of hair, shoulders and fingers instead of a soft blur.',
      'The cut-out also flickers less from frame to frame, because each frame is steadied with the ones just before and after it.',
    ],
  },
  {
    version: '1.5.222',
    changes: [
      'Subtitles stay on exact timing when a word in the text isn\'t said in the dub (such as "pause" left in a line): only that word is estimated, not its whole line. Projects timed before are timed once more by themselves.',
      'When subtitles show Rough timing, its tooltip now says why (for example the ElevenLabs key has no credits left) and Retry is there for synced subtitles too.',
    ],
  },
  {
    version: '1.5.221',
    changes: [
      'While Claude works in Dhvani, a panel in the bottom-right corner lists each step it takes, with the time and Stop. When it changes lines, Show and Undo sit right on that step. Make it small with the arrow; it no longer covers anything in the header.',
    ],
  },
  {
    version: '1.5.220',
    changes: [
      'While Claude or another AI app works in Dhvani, its chip in the header glows and says what it is doing and for how long, with Stop beside it. It no longer vanishes in the middle of a long step.',
    ],
  },
  {
    version: '1.5.219',
    changes: [
      'Translate has “When a line is tight: Time first | Meaning first” under Fit to the voice\'s speed. Time first, the new default, keeps each line in its time again, as before 13 Dec, so fast speakers and long languages such as Kannada and Tamil sync as they used to.',
      'Meaning first keeps every idea even when a line runs a syllable or two over. The choice is remembered for the next translation, in every dub language.',
    ],
  },
  {
    version: '1.5.218',
    changes: [
      'The sync fit no longer asks the same thing over and over, so "Too many requests to the local Dhvani backend" stops popping up while you review the script.',
    ],
  },
  {
    version: '1.5.217',
    changes: [
      'Tags opens under its button in Review, as Check grammar does, and stays put; Expression (Off, Neutral, Natural) is picked there, and Dub settings show it with Change in Tags.',
      'Natural no longer hears the original by itself: press Start (in Tags or by Dub & sync), or Dub hears what is left. A new Check tab finds opposite tags, repeats and too many in a line, with one-click fixes that never touch the words; Script has Auto, Yours, No tag and Problems filters.',
      'Tick several lines to add or remove a tag on all of them at once, or put them back to the heard tags.',
    ],
  },
  {
    version: '1.5.216',
    changes: [
      'Every text can be set by hand: a corner on the picture sizes the letters only (Shift: all of it), with Text size, Shape size and Effect size apart; click a bar, box or picture on the picture to change it alone, hide a shape, and set every ready-made title\'s room, bars, corners, tails and colours (Title parts).',
      'Every animation shows its own numbers (Distance, Direction, Grow, Turn, Blur, Letter gap…), and 13 new Trending ones: Stomp, Elastic, Scramble, Glitch, Motion-blur slide, Neon flicker, Stroke write-on, Slice reveal, Shine, Word highlight and Highlighter; Bangla and Hindi conjuncts always move as one letter.',
      'Save as my preset keeps a text\'s look, its animation or both, for any text in any project; Effect is one dropdown in the Inspector, and Undo in an Edit video only project no longer shows a render error.',
    ],
  },
  {
    version: '1.5.215',
    changes: [
      'Kinetic text from speech (Video edit, Text page): the captions\' words build up word by word as each is said, in any language, on lanes of their own (K1, K2); every word can have its own font, slant, glow, timing and keyframes (Inspector, Word by word). Texts can turn in 3D, and burn (Fire) or ripple (Water).',
      'Copy animation copies a reference\'s motion exactly as keyframes, and every text of a reference at once; Hindi headline fonts (Khand, Teko) come with Dhvani.',
      'Clips get a speed ramp, green screen, glitch, motion blur, camera shake, split screen, 3D tilt and Follow the thing under it; V1 gets motion blur, shake and a Glitch cut.',
    ],
  },
  {
    version: '1.5.214',
    changes: [
      'The balance shows ElevenLabs extra credit: when the month\'s plan is used up and extra credit is on, it says so with what it has cost so far.',
    ],
  },
  {
    version: '1.5.213',
    changes: [
      'Big files (beta, in Tools and settings): a big video is read where it is instead of being uploaded or copied each time, its sound is kept for next time, and it is never read whole into memory; a 4K video is offered a smaller copy too.',
      'A dubbed line given to another speaker is marked "Old voice" in Review, with Retake N lines; the retake window says whose voice it reads, and Check the dub warns about lines still in the old voice.',
    ],
  },
  {
    version: '1.5.211',
    changes: [
      'Video edit has Suggestions: it reads the dub and offers pictures (each with a slow zoom or pan and a soft fade) and titles on its key lines, in the dub\'s own words with their animation; Accept or Skip each, or Make all.',
      'Export for DaVinci now takes PNG and other pictures, Video edit\'s own texts and titles, dips to black or white, V1\'s Transform and the 9:16, 1:1 or 4:5 frame, and lists anything Resolve won\'t get; a PNG clip no longer stops the MP4.',
      'Hindi, Bangla and other Indian scripts keep their letters and matras whole when a text is spaced or animated; buttons never break onto two lines; the Inspector opens at a width that suits the window (↺ brings it back).',
    ],
  },
  {
    version: '1.5.210',
    changes: [
      'Video edit: pointing at an effect no longer darkens the picture; dragging a Library card over the timeline lights where it will go and says what it will do.',
      'Pick several clips to set their transform, opacity and fades together; V1 has a Cuts tab; searching inside Titles or Effects counts what each kind found; text keyframes take an ease (right-click the diamond).',
    ],
  },
  {
    version: '1.5.209',
    changes: [
      'Video edit\'s Library and Inspector are tidied as one: point at a title, look, caption style, effect or transition to see it on your own video first; drag a card onto a text, caption, clip or cut to put it there; right-click a card for more.',
      'Titles and Effects list their kinds with counts beside the rail, every kind in one scroll; Screen text has its own panel beside Captions, and the Effects page no longer takes over the Inspector.',
      'The Inspector shows what is picked at its top, lights only what you changed (each with its own reset), and texts and captions get Copy, Paste and Reset all; one indigo colour and one card and slider shape throughout.',
    ],
  },
  {
    version: '1.5.208',
    changes: [
      'In Edit timing the Original\'s head counts its lines, and the corner under the track names is grey down to the scroll bar.',
    ],
  },
  {
    version: '1.5.207',
    changes: [
      'Edit timing looks like Video edit: DaVinci\'s track heads and lines, green clips (By line is in ⋯), and a clip count under each track\'s name.',
      'Pick a line and its stretch of the Original lights up, with a link from where it starts there to where the dub starts.',
      'Under the lanes, one row holds the line\'s words with its speed, gain and fades, and a thin status bar says Snap and Saved.',
    ],
  },
  {
    version: '1.5.206',
    changes: [
      'Video edit has a Captions panel of its own: the Captions button beside Library (or Shift + C) lists every caption with its time and reading speed, finds words, and shows only the too-fast ones with a click.',
      'How captions are cut (preset, between, gap) is now in the Inspector\'s Captions tab beside their look, and a picked caption shows its speed with a Stretch button that keeps the words.',
    ],
  },
  {
    version: '1.5.205',
    changes: [
      'Edit a video with no dub: Edit video only (beside Transcribe audio) opens Video edit with the video\'s own sound, for texts, clips, transitions, looks and the MP4.',
      'More motion: whip, zoom blur and light leak transitions, also on the video\'s own cuts; texts that whip in, flip in 3D, change words in place, move on keyframes or follow the person; Lottie animations, drawn shapes, particles, clip masks and stacked captions.',
      'Bangla and other Indian letters can have a font of their own beside a Latin font, and the Generate box lets you pick the image or video model.',
    ],
  },
  {
    version: '1.5.204',
    changes: [
      'Video edit looks like DaVinci: its timeline lines, track heads and dividers are drawn as DaVinci draws them, the tools sit in the middle of the bar, and the Captions track has an on/off button that also leaves captions out of the MP4.',
      'The review video plays like the players you know: click the picture to play or pause, double-click for full screen, and the controls fade away while it plays.',
      'On the Dub page the play bar sits under the timeline with the original and dub line small, and Auto-fix lives inside Edit timing.',
    ],
  },
  {
    version: '1.5.203',
    changes: [
      'Subtitles break in better places in every language: Gujarati, Punjabi, Odia and Tamil subtitles end on their verb too, and Marathi, Nepali, Assamese, Tamil and Malayalam keep words like "a", "your", "but" and "if" with the words after them.',
    ],
  },
  {
    version: '1.5.202',
    changes: [
      'Export video is tidier: its settings sit in cards (Preset, Picture, Sound, Captions & lip sync, Save), each with a short summary, and Export is on the right.',
      'Subtitles break better in every language, not only Hindi and Bengali: a line breaks after the verb in Tamil, Telugu, Kannada, Malayalam, Gujarati, Punjabi and Odia too, Kannada and Telugu subtitles end on their verb, and joined letters in Punjabi, Odia and Malayalam count as one.',
    ],
  },
  {
    version: '1.5.201',
    changes: [
      'AI apps (Codex, Claude) can now do the rest of Video edit and Edit timing for you: clips over the video, cuts in the main video, Looks, dub lines (move, split, trim, level, Use original), track levels, captions, markers, lead-in and the DaVinci export. Each change can be undone in the app.',
    ],
  },
  {
    version: '1.5.200',
    changes: [
      'Copy animation: on the Screen page, look in a video you brought into the Media bin as a reference (or this video), pick a text, and Dhvani finds the animations that move most like it. Give the words in each language yourself or pick Automatic, and each language goes on its own new track. Shift C draws a box round a text.',
      'Timelines scroll on their own, slowly, when you hold a drag at the left or right edge, as in DaVinci: the playhead, a trim, a clip, a caption, a text or a selection box.',
      'AI apps (Codex, Claude) can now use the ready-made titles, animations, word colours, shapes and behind-the-person texts, change a text already on the picture, and set caption motion and Words at a time.',
      'When ClickUp cannot be reached, the From ClickUp list shows a clear box with Try again, and reads again by itself once the internet is back.',
    ],
  },
  {
    version: '1.5.199',
    changes: [
      'Right-click works as in DaVinci: captions, texts, their track names and empty spots on the timeline have menus to add, split, join, move up or down, copy and delete.',
      'Undo stops at the first dub, so it no longer takes the dub away and drops you back on the transcript. Video edit colours each caption like its dub line, and the Whole dub menu no longer overlaps.',
    ],
  },
  {
    version: '1.5.198',
    changes: [
      'Video edit: a Motion tab for captions and texts. Set how long an animation takes to come in and go, the gap between letters, which letter goes first and its speed curve (drag it to bend it), and keep the whole set under a name in Mine.',
      'Words at a time: show a caption 1, 2 or 3 words at a time, or a few by where the speech pauses. Texts and captions can also have shapes round them (bar, line, panel, corner frame, dot, meter, light sweep, cinema bars), a backdrop and a picture beside them.',
      'The Titles page has 181 more ready-made titles (lower thirds, names, quotes, news, cinematic, devotional and more), and a title can be dragged onto the timeline.',
    ],
  },
  {
    version: '1.5.197',
    changes: [
      'Video edit has the Use original button too (⇄ in the timeline bar): pick a dub line to hear the original voice right there, or pick its Original clip to bring the dub back.',
    ],
  },
  {
    version: '1.5.196',
    changes: [
      'The video tools for Windows are rebuilt on Python 3.14 with numpy 2.5. The app downloads the new set the next time a video tool needs it.',
    ],
  },
  {
    version: '1.5.195',
    changes: [
      'Edit timing: pick a dub line and press O (or right-click → Use original) to hear the original voice right there, in time with the picture. Drag its edge for more or less of it; O again brings the dub back.',
      'A Check button before Save the dub opens a window with every line beside the original and the video, to read and fix the dub before you save it.',
      'The Tags window has a search box for lines and tags, and you can add your own tag from a word\'s menu. It always opens under its button.',
    ],
  },
  {
    version: '1.5.194',
    changes: [
      'Fixed "Your edits could not be rendered: the original could not be read (404)". If the sound of the original is lost while a project is open, Dhvani now reads it again from your video by itself, and your edits keep rendering.',
    ],
  },
  {
    version: '1.5.193',
    changes: [
      'Edit timing now looks like Video edit: a slim bar, the timecode large in the corner, the same simple head on every track, and Saved in a status bar at the foot. Sync links, Shortcuts and Reset all are under ⋯.',
      'Moving a line while the dub plays no longer stops playback: when the new dub is ready it carries on from the same place.',
    ],
  },
  {
    version: '1.5.192',
    changes: [
      'Video edit has a calmer, DaVinci-like look: sharp text in whole-pixel sizes, slimmer bars and buttons, one blue for what is on, and the same simple head on every track. Clips show their number and words along the bottom.',
      'Library, Inspector and Mix open from buttons at the top; the play buttons sit under the picture; side panels scroll when they are long; and full screen always fits the whole picture.',
    ],
  },
  {
    version: '1.5.191',
    changes: [
      'In Video edit, scroll video and audio tracks separately. Drag the divider to give either side more room, or double-click it to split the space evenly.',
    ],
  },
  {
    version: '1.5.190',
    changes: [
      'Updates no longer get stuck on a slow connection. When a download slows down or stops, DHVANI opens a fresh connection and carries on from where it was, so there is no need to restart the app to speed it up.',
    ],
  },
  {
    version: '1.5.189',
    changes: [
      'Get the script: a project with a video now shows it small beside the transcript, with the line being said under it. Click a line to play from there.',
      'Translate and Paste script each have their own coloured card and a large button, so both are in view without scrolling.',
    ],
  },
  {
    version: '1.5.188',
    changes: [
      'Paste script: a line can now end right after a pause typed with no spaces ("…के प्रति,...तब...हर"), so the words said after the speaker\'s pause go to the next line, not the one before.',
      'One continuous read: each line is cut from the read in silence, never in the middle of a word. A line read with no pause before its neighbour is voiced again on its own.',
    ],
  },
  {
    version: '1.5.187',
    changes: [
      'Transcribe pressed right after adding a video waits a moment ("Reading the sound first") and then sends only the sound, never the video, so a video over 1 GB no longer fails.',
    ],
  },
  {
    version: '1.5.186',
    changes: [
      'Captions sit on the dub\'s own words: each line is timed to its voice once, and its captions stay on it wherever you move, trim or cut it. Video edit, the MP4, DaVinci and the .srt all use these times.',
      'Link in Video edit (Ctrl + Shift + L): on, a caption and the dub under it move together; off, each moves on its own, and a caption off its voice shows by how much. Click that number to put it back.',
    ],
  },
  {
    version: '1.5.185',
    changes: [
      'Dubbing a whole file from an AI app (Claude) works for videos over 1 GB too: only the video\'s sound is sent to be transcribed.',
    ],
  },
  {
    version: '1.5.184',
    changes: [
      'Transcribe no longer sends a big video again: it uses the sound Dhvani already took from it, so a video over 1 GB transcribes at once, even while its smaller copy is being made.',
    ],
  },
  {
    version: '1.5.183',
    changes: [
      'Video edit: pictures and logos on the video tracks, solid colour and blur box clips, blend modes, and Stabilise for shaky clips. Audio clips get a volume line (Alt + click adds a point), Ctrl + T crossfades two clips, and the export can set loudness for YouTube or broadcast.',
      'Colour: Curves, .cube LUTs, an A|B compare and Scopes (waveform, vectorscope, histogram).',
      'Find shots cuts V1 at every shot change, Proxy makes a light copy of a big video to edit with, Follow the speaker keeps a 9:16 frame on the person talking, and several clips can be made one compound clip.',
    ],
  },
  {
    version: '1.5.182',
    changes: [
      'Video edit has a cleaner pro look, like DaVinci Resolve\'s Edit page: flat panels, a timecode and scrub bar under the picture, Mix meters beside the timeline and a status bar at the foot.',
      'Cut V1 with the Blade and leave pieces out of the MP4 and DaVinci. J/K/L shuttle, I and O set the range, and the timecode counts frames at the video\'s own rate.',
      'Export presets and a render queue for several videos. Keyframes get eases (right-click a diamond), crop can be keyed, and Dynamic zoom adds a slow push-in.',
    ],
  },
  {
    version: '1.5.181',
    changes: [
      'Auto-fix is now a button, not a bar over the timeline: beside Edit on the Dub page, and in Edit timing next to Snap and Ripple. Its number shows how many lines don\'t fit; a click opens Run, What changed, Left for you, Retake and Undo.',
    ],
  },
  {
    version: '1.5.180',
    changes: [
      'ClickUp Expert view: open it from From ClickUp. Every task in one table with views, search and sorting, and the picked task beside it: change its fields, read and write comments, add to Logs, and start or stop your ClickUp timer.',
      'Pick several tasks (X) to log a line or move them all at once. A task\'s status changes only when you pick one and press Move. J/K move, Space hides the panel, Enter opens the task in Dhvani.',
    ],
  },
  {
    version: '1.5.179',
    changes: [
      'Export for DaVinci Resolve shows what goes in as a table of tracks, what Resolve gets, and the lines to check, with no timeline: Resolve opens its own. Open › takes a line to the Dub page.',
      'Name the Resolve project in the export window. Each project keeps its own name and folder.',
      'Edit timing: with several voices the dub is coloured by line, as the Original above, with a small square for who speaks. Colour: Line | Speaker switches it. The Original is as bright as the dub.',
    ],
  },
  {
    version: '1.5.178',
    changes: [
      'AI apps (Claude, Codex, Antigravity) can now save the dub\'s subtitles as an .srt at the size you ask for: letters per line, lines and seconds on screen. The video\'s captions follow the same size.',
    ],
  },
  {
    version: '1.5.177',
    changes: [
      'Updates install by themselves on Windows. When one is ready, a green dot appears on the Dhvani logo: click it to restart, or just open Dhvani next time.',
      'ClickUp tasks with an Instagram link that names the account (instagram.com/account/reel/…) now fetch the video.',
      'Turbo mode is gone. Dhvani has one way of working, and the name is written Dhvani everywhere.',
    ],
  },
  {
    version: '1.5.176',
    changes: [
      'New projects start with Tags off: nothing is tagged until you turn Tags on, pick Natural or turn on pace and pauses.',
      'The Tags window opens just under its button. Drag it anywhere, size it from any edge, and use ↺ to put it back.',
    ],
  },
  {
    version: '1.5.175',
    changes: [
      'Smaller installers. Lip sync and the video tools now download once, the first time you use them, and then work offline.',
    ],
  },
  {
    version: '1.5.174',
    changes: [
      'Desktop builds include Python, FFmpeg, ffprobe and the MediaPipe face model. Face detection and dialogue timing work offline with no separate setup.',
    ],
  },
  {
    version: '1.5.172',
    changes: [
      'Try the new sample video with sound. Connected AI apps can inspect frames, edit the timeline, undo edits and check the exported video.',
      'Video export can fit dubbed lines to visible speech. It adjusts pauses first and speeds up only where needed, up to 110%. This needs Python, FFmpeg, ffprobe and the face model and libraries listed in docs/mcp-video.md. If analysis is unavailable, export keeps the original timing.',
    ],
  },
  {
    version: '1.5.170',
    changes: [
      'Auto-fix: after Sync, one click fixes the lines that don\'t fit, free and without changing a word. It uses a take the line already has in the same words, closes up pauses Sync added, and moves or stretches a line a little. Each fix is kept only if it makes things better. Turn on Auto-fix after Sync in Sync settings to have it run on its own.',
      'For the lines it leaves, Auto-fix can read them again in the same words, faster or slower, up to a credit limit you choose. A take that sounds unlike the line is never played. What changed shows every fix; put back one line, or undo them all.',
      'AI apps like Claude can run Auto-fix too, see what it did, and ask before any retake that costs credits.',
    ],
  },
  {
    version: '1.5.169',
    changes: [
      'Video edit: right-click a clip (or V1 at the playhead) and choose Regenerate in your dub language. Dhvani cuts it into shots, reads each one, and makes it again with the video model, with its words in your language. Shots… shows old and new side by side; keep any shot as it was.',
      'Subtitles burned into the video are found apart and left out of the new shots, since your dub has its own captions. One click marks a word as a subtitle or as part of the picture.',
      'The track height panel in Video edit now shows whole.',
    ],
  },
  {
    version: '1.5.168',
    changes: [
      'The Tags window has one switch, Tags On | Off. Off, the voice reads the plain script: no Natural tags, none of yours, no pace or pauses. Nothing is deleted; turn them on and they are all back.',
      'Video edit: Space always plays and pauses, even after you pick a view in Tracks shown or click another button.',
    ],
  },
  {
    version: '1.5.167',
    changes: [
      'AI apps like Claude can now check their own dub: which lines run long or short, are late, silent or cut off, and what the QA page finds. They suggest fixes, change only what you agree to, and can undo their own last change.',
      'AI apps can also translate in the app, keep your glossary terms, place expression tags on lines and pick the take that fits best. They wait for long work with progress, and keep to a credit limit if you set one.',
    ],
  },
  {
    version: '1.5.166',
    changes: [
      'Generate boxes and every take of a generated clip are now saved with the project, and come back when you open it again.',
      'A failed generation says in plain words what went wrong and what to do, with the gateway\'s own message under Details. The form shows the image model and the video model on separate lines.',
    ],
  },
  {
    version: '1.5.165',
    changes: [
      'Tag your own script on Review: open a line to see the original with its pauses and play it, then click between any two words to put a tag there. What the original speaker did at that spot comes first; Hear the original hears just that line.',
      'Tags you place by hand are voiced whatever the Expression (Off, Neutral or Natural), on Eleven v3/v4 or Sonic 3. The words never change.',
    ],
  },
  {
    version: '1.5.164',
    changes: [
      'Video edit: Suggest visuals reads what is said and puts suggested pictures and videos on the timeline, each with why. Accept or Skip each one, then Generate them all. Refs holds your screenshots: their look, the things in them, or the very screen used as it is.',
      'The Captions page has presets like Resolve: pick, save, import and export them there. Between captions: end with the voice, bridge only short gaps, or hold till the next, with gap frames.',
      'V1 has an eye: turn the original picture off (black under your clips) here, in the MP4 and in Resolve; the dub plays on.',
    ],
  },
  {
    version: '1.5.163',
    changes: [
      'Video edit no longer freezes and replays the same moment over and over: when your headphones or speakers drop out for a moment, playback picks up again by itself, and the picture holds still meanwhile.',
    ],
  },
  {
    version: '1.5.162',
    changes: [
      'Natural tags are calmer: fewer tags, only where the speaker\'s delivery really changes, and no made-up pauses. Lines tagged earlier are heard again with the new rules on their own; tags you set by hand stay.',
      'The Tags window has a Script tab: the whole dub as the voice reads it, with every tag where it goes, as lines or one paragraph, ready to copy.',
      'Expression is now Off, Neutral or Natural. Expressive, which guessed emotion from the script, is gone; a project that used it opens with Natural.',
    ],
  },
  {
    version: '1.5.161',
    changes: [
      'Generate on the timeline: double-click an empty spot on a video track (or press Shift + G) and a box holds that spot. Drag it or its edges for the exact place and length, write what to show, and keep editing while it is made.',
      'Stills fill the picture\'s shape and play exactly the box\'s length. On a generated clip, ↻ makes a new take in its place and the take number flips between them.',
    ],
  },
  {
    version: '1.5.160',
    changes: [
      'API settings: Dubbing, Image generation and Video generation keep one layout, so nothing jumps when you switch tabs or while a check runs.',
      'A tab with unsaved changes shows a dot, Save stores every changed tab, and closing asks before it drops unsaved changes.',
    ],
  },
  {
    version: '1.5.159',
    changes: [
      '3-Step Script has a Prompts tab: make your own copy of the team\'s prompts, edit any step, and go back to the team\'s in one click. Warnings show if an edit removes a line the app needs.',
      'Share your 3-Step prompts with the team from Tools → Presets.',
    ],
  },
  {
    version: '1.5.158',
    changes: [
      'Generate an image or video from the Video edit timeline or the V2 track menu. Dhvani places the finished clip on V2 at the playhead.',
      'Set how long a still should play. A clip that is longer than the available gap is trimmed to fit.',
    ],
  },
  {
    version: '1.5.157',
    changes: [
      'New translation mode, 3-Step Script: your team\'s three prompts run in order (translate, review, proof and shorten), then the script is placed on the lines.',
      'Its window shows the three steps side by side, lets you edit any step and run again from there, keeps language notes per language, and picks a model for each step.',
    ],
  },
  {
    version: '1.5.156',
    changes: [
      'Image and Video generation now use the Dubbing settings layout, with live gateway checks, response times and searchable models.',
      'Try it previews images, videos and animations from their saved gateways. The Generate buttons use plain text.',
    ],
  },
  {
    version: '1.5.155',
    changes: [
      'A ClickUp task with “Oriya” or “ODIA” in its field names now opens as an Odia dub, and “Bangla” as Bengali.',
    ],
  },
  {
    version: '1.5.154',
    changes: [
      'Screen text sorts what it finds into Text animation and SRT. B-roll turns your replaced text into see-through clips that DaVinci gets as animated clips.',
      'Export subtitles can save its settings as SRT presets and share them from Tools → Presets.',
    ],
  },
  {
    version: '1.5.153',
    changes: [
      'API settings → Translate has a new engine, Google Vertex AI. Paste a Vertex API key or a whole service-account JSON, and Dhvani checks it before saving.',
      'While Vertex AI is on, all translation and other text work goes through it. Pick another engine to switch back.',
    ],
  },
  {
    version: '1.5.152',
    changes: [
      'Odia translation sounds spoken, not bookish: everyday words like ଏମିତି, ଏଇଟା and ବି instead of ଏପରି, ଏହା and ମଧ୍ୟ.',
    ],
  },
  {
    version: '1.5.151',
    changes: [
      'With two Dhvani windows open, an AI app now works in the window you used last, instead of splitting its steps between them.',
    ],
  },
  {
    version: '1.5.150',
    changes: [
      'API settings now has separate Image generation and Video generation tabs. Video and animation can use their own server address and API key, separate from translation.',
      'Test the video gateway and check its model list before generating. Add an optional reference image to guide a video or animation.',
    ],
  },
  {
    version: '1.5.149',
    changes: [
      'Turbo opens Settings, Voice and the other project dialogs over Video edit. The full Export MP4 window opens from the header or Deliver.',
      'Ctrl+K opens Tools and settings while you are in Turbo’s Video edit.',
    ],
  },
  {
    version: '1.5.147',
    changes: [
      'AI apps work right inside Dhvani: Claude, Antigravity, Codex or Cursor can open a file as a project, transcribe it, and read and change its lines. No upload by hand.',
      'Lines an AI app changed are marked AI with a blue edge. A notice offers Undo, and Stop beside the project name halts it at once.',
      'Tools → Use from AI apps → Projects in this app: Change projects, Look only or Off.',
    ],
  },
  {
    version: '1.5.146',
    changes: [
      'Share presets: Tools → Presets exports your caption looks, text looks, sync presets, translation prompts and glossary to one .dhvanipreset file. Whoever gets it imports it there and ticks what to add.',
      'Import only adds: nothing you have changes, a preset you already have is skipped, and a different one with a name you use comes in as "Name (2)".',
    ],
  },
  {
    version: '1.5.145',
    changes: [
      'Ask Claude, Codex, Antigravity or Cursor to dub a file and it makes the whole dub: it shows the cost, asks which voice each speaker gets, then puts the dub, subtitles and video in a folder beside the file.',
      'While an AI app dubs, a chip in the header shows how far it has got, with Stop. When it is done, the dub opens here as a project, ready to review and fix.',
    ],
  },
  {
    version: '1.5.144',
    changes: [
      'The timeline playhead moves with the lanes again while you scroll with the wheel, as in DaVinci and REAPER, instead of lagging and then jumping.',
    ],
  },
  {
    version: '1.5.143',
    changes: [
      'Translation keeps the meaning first: a line that lost a "not" or a word is sent back, a fix that loses meaning is never kept, and a long line is said shorter in other words instead of being cut. Fast checks the lines most likely to have lost a word.',
      'Review marks a line the meaning check still doubts with "Check meaning"; read it and press ✓ if it is right. The Sadhguru style now puts meaning before time, and a project reuses its key terms.',
    ],
  },
  {
    version: '1.5.142',
    changes: [
      'Use Dhvani from AI apps: Tools → Use from AI apps connects Claude Desktop, Antigravity, Codex or Cursor with one click. They can then transcribe, translate an SRT, speak a line and time dub subtitles through the Dhvani that is open.',
    ],
  },
  {
    version: '1.5.141',
    changes: [
      'The dub progress no longer sits at 2% while the script is read in one take: the bar now moves with the read, and Sync fills the rest.',
    ],
  },
  {
    version: '1.5.140',
    changes: [
      'Dubbing is calmer: the top bar shows just a spinner and one word, and the dub progress is one small card with a bar (Details shows the steps). When the dub is made, its page opens straight away.',
      'Archive: the date now opens the app’s own dark calendar.',
    ],
  },
  {
    version: '1.5.139',
    changes: [
      'Archive and ClickUp are two small buttons again, now on the right beside Projects. Archive shows how many files are in the folder; ClickUp shows the task’s status colour.',
    ],
  },
  {
    version: '1.5.138',
    changes: [
      'Task: ClickUp and Archive now sit in one Task button beside Projects. The ClickUp panel shows the whole task, and Use Hindi fixes a project set to the wrong language.',
      'Tasks from ClickUp now take the language they are written in, so a Hindi task no longer opens as Marathi. The Archive lists only Dhvani’s languages and English.',
    ],
  },
  {
    version: '1.5.137',
    changes: [
      'Archive: name a project’s archive folder with the ILP naming rules (the Archive chip at the top). While it is on, the dub, script, subtitles, MP4 and project save straight into that folder, and nothing is written over.',
      'From ClickUp: under the drop area, the team calendar’s tasks still to dub. Open one to fetch its video and fill the archive name, then log the dub back to the task from the ClickUp chip.',
    ],
  },
  {
    version: '1.5.136',
    changes: [
      'Video edit: captions now start and end with the words in the dub. Hold till next (on the caption lane) keeps each one on screen until the next.',
      'Looks: a new Colour look with Lift, Gamma, Gain and Offset, hex colours, Contrast, Saturation, Hue, Temp and Tint. New wipe, slide and iris transitions.',
      'Edit a dub line’s words in the Inspector, and drag or double-click its numbers to change them. Sound is gone from the Library (music is in Media).',
    ],
  },
  {
    version: '1.5.135',
    changes: [
      'Video edit: captions now sit end to end, each one staying until the next starts. Drag the edge between two to move it for both.',
      'The orange start and end handles on the main video (V1) are gone.',
    ],
  },
  {
    version: '1.5.134',
    changes: [
      'Video edit: moving a caption now moves the dub under it too, in one undo step.',
      'A click on any empty lane lets go of everything picked, captions and Ctrl+A included.',
    ],
  },
  {
    version: '1.5.133',
    changes: [
      'Video edit: drag the video (V1) to move the whole timeline, its sound, the dub and the captions together.',
      'A click anywhere else now lets go of a stretch picked on the Original; DaVinci timelines of a cut video end exactly on its last frame.',
    ],
  },
  {
    version: '1.5.132',
    changes: [
      'DaVinci export: when Video edit cuts the start or end of the video, Resolve gets only the kept part too, with the dub, clips and subtitles moved to match.',
    ],
  },
  {
    version: '1.5.131',
    changes: [
      'Video edit: after Ctrl+A, dragging left past the start now cuts off the start of the video (left out of the MP4); dragging right gives it back before adding black at the start.',
    ],
  },
  {
    version: '1.5.130',
    changes: [
      'Video edit captions list: no box round the caption you are typing in; its row lights up instead, and its Wrap, Split, Merge and Remove buttons sit at the end of that row, no longer over the caption below.',
    ],
  },
  {
    version: '1.5.129',
    changes: [
      'Video edit: press Ctrl+A, then drag anything on the timeline to move it all at once, picture and sound together. Dragging right adds black and silence before the video; the Lead-in box in the Project panel sets it too.',
      'The MP4, the DaVinci timeline, the dub-timed subtitles and the saved dub all start after that lead-in, so they stay in step.',
    ],
  },
  {
    version: '1.5.128',
    changes: [
      'Video edit captions list: plain text, click a caption to change it, click anywhere else or press Enter to keep it. Ctrl+Enter splits it there.',
      'Holding a clip at the right edge carries the timeline on with no end; zoom goes further out and in, and clips show their line colour again.',
      'Captions join the group pick in Video edit, and Ctrl+A picks everything.',
      'The Retake window numbers a line as the line card does, and the Export subtitles preview keeps the picture with the dub.',
      'Simple mode, already put away, is now removed from the app; projects made in it open in Pro as before.',
    ],
  },
  {
    version: '1.5.127',
    changes: [
      'Opening Edit timing or Video edit while the dub plays carries on from the same place, and Play after coming back starts where the playhead is, also with the dub soloed.',
      'The large timecode in Edit timing counts every frame as the dub plays.',
    ],
  },
  {
    version: '1.5.126',
    changes: [
      'Phonetic typing: a word you finish before the spellings appear now switches to the best spelling as soon as they arrive.',
      'Malayalam, Bengali, Tamil and Punjabi are typed the way people type them (ente → എന്റെ, kutti → കുട്ടി, kharap → খারাপ, ettu → எட்டு), and fast typing no longer jumbles letters.',
    ],
  },
  {
    version: '1.5.125',
    changes: [
      'Video edit → Screen: the texts found show as boxes on the picture. Drag a box to move it, or its edges to size it. Draw a box reads just the words you draw round.',
      'Pick several texts with Ctrl or Shift and delete or translate them together, with one Undo. Replace with types in your dub language from English letters.',
      'The Library icons are plain grey, and the Effects previews are smaller.',
    ],
  },
  {
    version: '1.5.124',
    changes: [
      'Video edit: Save this look works again. Click the + tile, name the look and press Enter; your looks show in the Inspector and under Yours in Caption styles, and a deleted one can be brought back with Undo.',
      "Picking a colour opens the app's own colour picker everywhere, with a shade square, hue strip, hex box, a dropper and the colours you used lately.",
      'Caption Position: Place, From edge and Left · right sit in matching rows, each with its own reset.',
    ],
  },
  {
    version: '1.5.123',
    changes: [
      "Export for DaVinci: pick which folder in Resolve's Project Manager the new project goes in. Your own Resolve folders are listed, even with Resolve closed, and New folder makes one.",
    ],
  },
  {
    version: '1.5.122',
    changes: ['Edit timing: clicking empty space, the Original track or the Sync links row now lets go of the picked lines, as in DaVinci and REAPER. Hold Ctrl to keep them.'],
  },
  {
    version: '1.5.121',
    changes: ['Video edit: dragging a dub line no longer holds up the window. The captions still follow the line as you drag.'],
  },
  {
    version: '1.5.120',
    changes: [
      "Edit timing looks like DaVinci's Fairlight: a big timecode, one flat panel, and the Original and dub tracks grow into the window up to a set size.",
      "Fewer buttons: Split at pauses and Tighten sit under one Whole dub button, and a picked line shows only its speed, gain and fades. Everything else is in the line's right-click menu, Takes first. The card under the lanes shows the line you pick.",
      'Video edit: a picked line keeps just Play, Takes and Lock by the Inspector title; the rest is in its right-click menu.',
    ],
  },
  {
    version: '1.5.119',
    changes: ['Edit timing: dragging a line no longer freezes the window. The line now follows the mouse smoothly.'],
  },
  {
    version: '1.5.118',
    changes: ["Export for DaVinci: audio tracks you dragged into Edit timing no longer show red as Media Offline in Resolve. Some apps (Adobe Media Encoder, for one) hide their own start time at the end of a WAV; the exported copy now keeps only Dhvani's, so the clips play where they belong. Your own files and their sound are not changed."],
  },
  {
    version: '1.5.117',
    changes: [
      'Video edit: new Screen page. Find screen text looks through the video for English text burned into the picture and puts your translation in its place, in the same spot, colour and animation (slide, pop, typewriter, fade). The old text is hidden under a matching band or the picture from just before it.',
      'Replaced texts sit on their own SC lane, and Export for DaVinci brings them along as pictures on a track over the video.',
    ],
  },
  {
    version: '1.5.116',
    changes: ['Export subtitles: with Keep punctuation off, the marks you type by hand now stay in the file. Only the marks the automatic subtitles brought are left out.'],
  },
  {
    version: '1.5.115',
    changes: ['Turbo: Projects now opens over Video edit, so clicking a project opens it again.'],
  },
  {
    version: '1.5.114',
    changes: ['Edit timing: the Script row and the Whole dub strip are gone, since the lines show right above. A plain scroll bar sits under the lanes instead, as in DaVinci: drag it to move along, drag an end to zoom.'],
  },
  {
    version: '1.5.113',
    changes: [
      'Windows updates no longer close Dhvani for a minute. The next version downloads and installs beside this one while you keep working; "Restart for…" in the header then opens it in a few seconds, or it simply opens the next time you start Dhvani.',
      'Something wrong after an update? "Go back to…" in the Updated message (or in Check for updates) returns to the version before it, for a week after the update.',
    ],
  },
  {
    version: '1.5.112',
    changes: ['Export MP4: choose where it is saved. Browse… opens the Save dialog to pick the folder and name, and the folder is remembered for next time.'],
  },
  {
    version: '1.5.111',
    changes: [
      'Subtitles you edited now stay on the voice whatever changes the dub: moving or cutting lines, a new take, or Sync again. In Video edit they move with a line while you drag it.',
      'Dub player: Home goes to the start, End to the end, Shift+Z shows the whole track, as in Edit timing. The line card under Edit timing keeps one height, so the buttons below it stay put.',
    ],
  },
  {
    version: '1.5.110',
    changes: [
      'Sync: a line no longer ends with a cut sound. When the voice starts a breath or a sound just as its take ends, Sync ends the line in the silence before it.',
      'Dub & sync: the bar for reading the script in one take now moves from the start, instead of waiting at 0% until the read is done.',
    ],
  },
  {
    version: '1.5.109',
    changes: [
      "Sync no longer chops the dub into small pieces at every breath of the original. It cuts at the speaker's pauses only where the voice itself pauses, or after a comma or full stop. Sync again to fix a project dubbed since 1.5.96.",
    ],
  },
  {
    version: '1.5.108',
    changes: [
      'Turbo: Deliver opens a panel with every file you can make: the MP4, the dub as WAV or MP3, the dub with your tracks, each speaker, each line, music and effects, subtitles, the script and the DaVinci timeline.',
      'Turbo: before the dub, press Ctrl+F (or the Full screen button) to see the picture full screen. Press Ctrl+F again or Esc to exit.',
    ],
  },
  {
    version: '1.5.107',
    changes: [
      'A dub of a sound-only project (no video) can be edited in Turbo now: when the dub is made, Edit opens by itself with the timing editor.',
      'Edit timing: with several speakers, one Dub track holds every line, coloured by speaker (in Video edit too, with a Speakers switch), and a line card under the lanes shows the line at the playhead.',
    ],
  },
  {
    version: '1.5.106',
    changes: [
      'Projects is on the first page now: under the drop area you see how many are saved and the one you worked on last, with Open last and All projects. The drop area is a little bigger too.',
    ],
  },
  {
    version: '1.5.105',
    changes: [
      'Turbo takes one slim top bar, so the picture gets more room. Each side panel hides from its own head.',
      'Edit timing looks like Video edit: track badges, a timecode with the length, and play buttons in its own bar. Fades are plain: a small ↔ pointer at a clip’s top corner and its length while you drag.',
      'A caption follows its dub line when you move or cut it, and no longer stretches back over silence. A new text lands below texts already on screen, and Dub & sync starts sooner: pauses are marked while you edit the script.',
    ],
  },  {
    version: '1.5.104',
    changes: [
      'One Transcribe button for one or many speakers: it listens closer every time. If a second voice is still missed, give their lines to Speaker 2 in the transcript’s Edit.',
      'The first page holds just the file, the spoken language and Transcribe. Voices are picked in the Cast after the transcript, and the dub language at Translate.',
    ],
  },
  {
    version: '1.5.103',
    changes: [
      'In Video edit, a text behind the person stays behind them while playing: the cut-out no longer slips a frame or more behind the picture later in the video, in the preview and in the MP4.',
    ],
  },
  {
    version: '1.5.102',
    changes: [
      'Tools → App size looks tidier: the Spacing and Zoom choices no longer touch the window edge.',
    ],
  },
  {
    version: '1.5.101',
    changes: [
      'Speakers are found every time a file is transcribed, so a second voice shows in the transcript without choosing anything first. The Speakers setting (1 | Automatic) is gone.',
      'A voice heard for only a moment is kept with the speaker around it, so one person stays one speaker. Every line can still have its speaker changed by hand.',
    ],
  },
  {
    version: '1.5.100',
    changes: [
      'Eleven v4 reads pause marks as before 1.5.80 again, and the "v4 pause tags" switch is gone from Dub settings. Lines voiced the old way are reused, so Sync is quicker.',
    ],
  },
  {
    version: '1.5.99',
    changes: [
      'New Turbo mode (Pro | Turbo in the header): the whole job in one editor laid out like DaVinci, with Media, Script, Voices, Dub, Edit and Deliver along the bottom.',
      'In Video edit, captions follow the dub when a line is moved, trimmed, cut or joined. A line can be played from, aligned or reset from the Inspector.',
      'Find more speakers listens closer, so voices that sound alike are told apart. On a small window speakers show as S1, S2.',
      'Tools → App size now also sets the gaps: Roomy, Normal or Compact (the start), so more fits on one screen.',
    ],
  },
  {
    version: '1.5.98',
    changes: [
      'Subtitles drop stray pause dots (.. at the start or end of a line) and subtitles that are only a dot, even when Keep punctuation is on.',
    ],
  },
  {
    version: '1.5.97',
    changes: [
      'Subtitle downloads leave out pause ellipses (...) even when Keep punctuation is on.',
    ],
  },
  {
    version: '1.5.96',
    changes: [
      "Sync automatically cuts the dub audio at the original speaker's pauses. It keeps the script and cue timing intact.",
    ],
  },
  {
    version: '1.5.95',
    changes: [
      'The subtitle list wraps long text at its regular font size so it stays readable. The preview and downloads still use the selected line limit.',
    ],
  },
  {
    version: '1.5.94',
    changes: [
      'Export subtitles uses the same line breaks in the list, video preview, and downloaded SRT and VTT files. The selected one-, two-, or three-line limit also applies to subtitles you edited by hand.',
    ],
  },
  {
    version: '1.5.92',
    changes: [
      'Export for DaVinci now brings the tracks you added in Edit timing (music, room tone, any audio): every clip, and every piece you cut from one, lands on its own track where it plays.',
      "Clips of the original you put on the dub come in too, as clips of their own.",
    ],
  },
  {
    version: '1.5.91',
    changes: [
      "ElevenLabs' translation is now off by default. Turn it on in API settings → Translate when you want it.",
    ],
  },
  {
    version: '1.5.90',
    changes: [
      'Export subtitles shows every subtitle in full: a long line wraps onto the next row instead of being cut off, and the text is a little smaller.',
    ],
  },
  {
    version: '1.5.89',
    changes: [
      'Video edit and Edit timing scroll much more smoothly: the mouse wheel slides the timeline as DaVinci Resolve does, and Ctrl + wheel zooms once per frame.',
      "Video edit's clips take DaVinci's quieter colours with square corners and thin dark edges, and the video's stills stay sharp on a taller track.",
    ],
  },
  {
    version: '1.5.88',
    changes: [
      'The timeline goes on past the end, as in DaVinci Resolve: music or audio laid past the original can be reached, and the playhead plays on to the end of the last clip.',
      'Edit timing and Video edit scroll on past the last clip, and a click there puts the playhead there.',
    ],
  },
  {
    version: '1.5.87',
    changes: [
      'Subtitles: pick 2 or 3 lines and they really show on 2 or 3 lines, each part of a sentence on its own line. Keep punctuation and Hide speaker names now start off.',
      'Export subtitles is bigger, with a large player on the right showing your video in its own shape (reel 9:16 or landscape 16:9).',
      'Edit subtitles by hand: double-click one, Shift+Enter breaks its line and the player shows it at once. New Frame rate and 2-frame gap settings for DaVinci and Premiere.',
    ],
  },
  {
    version: '1.5.86',
    changes: [
      'Undo and Redo work everywhere, as in DaVinci Resolve: Ctrl + Z, and Ctrl + Shift + Z or Ctrl + Y, from any page, after a slider, a button or a click on the picture.',
      "Video edit's texts, titles, looks, frame, transform, sound mix, trim, Media bin and captions, and the Cast, are now part of the one project history, so each change can be undone, redone or picked in History.",
    ],
  },
  {
    version: '1.5.85',
    changes: [
      'Video edit: text behind the person now plays smoothly, with no flicker at the edges, and follows the video when you zoom or turn it. Four still looks (no motion) are added under Behind person.',
      'Text on the picture has handles: corners change the size, the sides set its own box (the lines wrap, or get smaller to fit), the round knob above turns it, and a double-click lets you type right on the picture. The Inspector\'s Transform has X, Y, rotation, box width and height, alignment inside the box and padding.',
      'Timeline: pick several clips, texts and looks at once (drag a box, Ctrl + click or Ctrl + A), then move them together, nudge them with , and . (Shift: 10 frames), copy and paste them at the playhead, or delete them all.',
    ],
  },
  {
    version: '1.5.84',
    changes: [
      'Review: a project with only sound now has the same box beside the lines as one with a video. Drop a video on it or press Add video, and its play buttons play the sound until then. ✕ puts the box away.',
    ],
  },
  {
    version: '1.5.83',
    changes: [
      'Review: the toolbar keeps only Grammar check, Tags, More (⋯) and the Timeline switch. Find, Show, Split, Undo, Redo, History and the shortcuts are in More, each with its name, and a line that runs long or ends early no longer shows a chip or number under its words.',
      'Voice changer, line by line: it now says what it is doing at every step, putting the lines into the dub, rendering, then Done with Play dub, and a click on a line plays it.',
      'Space no longer plays the timeline behind an open window; in Save subtitles it plays that window\'s own audio.',
    ],
  },
  {
    version: '1.5.81',
    changes: [
      'Simple mode is put away for now: Dhvani always opens in Pro, and the Simple | Pro switch is gone from the header. Projects made in Simple open in Pro as they are.',
    ],
  },
  {
    version: '1.5.80',
    changes: [
      'Pro: Keep background (the original music under the dub) now has its own Background window, from Save the dub or a track\'s menu in Edit timing. Save the dub can also download every line as its own WAV in one ZIP, and a dub clip\'s menu downloads just that line.',
      'Review: the Cues view can show each cue stacked: speaker on the left, the time on top, the dub line large and the original under it. Pick One line or Stacked under More (⋯) → Cue rows.',
      'Eleven v4 now really stops at the pauses marked in a line, using its own pause tags instead of "…". Turn it off with "v4 pause tags" in Dub settings.',
    ],
  },
  {
    version: '1.5.79',
    changes: [
      'The Retake window is back to its earlier look: the words, tags, suggested wordings, what goes to the voice and all the read settings show in the window again instead of behind the More menu.',
    ],
  },
  {
    version: '1.5.78',
    changes: [
      'Simple: pick several clips on the Check timeline, as in Edit timing. Ctrl + click adds one, a drag across empty lane picks all it crosses, Ctrl + A picks them all. Drag one to move them all (Alt copies), Ctrl + D duplicates, Ctrl + C / Ctrl + V pastes at the playhead, Delete takes them out.',
      'Simple: hear Dub, Both or Original, with mute and volume for each. Ctrl + Z and Ctrl + Shift + Z now undo and redo even after you click into a line.',
    ],
  },
  {
    version: '1.5.77',
    changes: [
      'Enter splits a line where the cursor is, like a subtitle editor, in the Simple Script page and in Review. The English and the time are cut at the matching place.',
      'Simple: a click on a line in the Script page opens it for typing right there, at the letter you clicked, without making the row taller.',
      'Simple: Undo goes back only as far as the first translation (or the first dub), so it never takes you to another page.',
    ],
  },
  {
    version: '1.5.76',
    changes: [
      'Simple: the cut line on the timeline shows only while you hold S over a dub line. It follows the pointer; let go of S to cut there, or press Esc to cut nothing.',
    ],
  },
  {
    version: '1.5.75',
    changes: [
      'Simple: the Check timeline edits the dub like Edit timing. Every line shows its wave; drag the middle to move, an edge to trim (Alt + edge stretches to fit), the top corners to fade and the top edge for volume. S or the Blade (B) cuts, and a line shows where the cut lands.',
      'Video edit: dragging the border above the timeline makes it taller again, even with few tracks; double-click the border to fit it to its tracks.',
    ],
  },
  {
    version: '1.5.74',
    changes: [
      'Simple: while the video is being listened to, the step shows a short word (Uploading, Making lines) that is never cut off.',
    ],
  },
  {
    version: '1.5.73',
    changes: [
      'Video edit: texts and captions get settings like DaVinci Resolve: weight, italic, case, letter space, line height, line breaks, gradient, stroke (with a second line), shadow, glow and a box with corners and a border. Drag a number to change it; ↺ puts a setting back.',
      'A caption can have a look of its own (Apply to: this caption). Texts can be turned, and you can save a text look to use again.',
      'The Inspector fits without scrolling sideways; drag its left edge to make it wider or narrower.',
    ],
  },
  {
    version: '1.5.72',
    changes: [
      'Video edit: the Effects Library is a tree like DaVinci Resolve (Media, Captions, Text, Video, Audio), with one search for everything, Favourites (star a title, animation, look or transition) and Recently used.',
      'The Inspector has icon tabs and a reset on each section; a picked clip gets Effects and File tabs and Copy, Paste and Reset all. Video edit tracks get DaVinci sizes: drag a track\'s bottom edge to make it taller.',
      'The Retake window is one simple column; everything else is behind More.',
    ],
  },
  {
    version: '1.5.71',
    changes: [
      'Video edit: captions and texts over the picture stay sharp, also when you zoom into the picture (they were blurry next to the video).',
    ],
  },
  {
    version: '1.5.70',
    changes: [
      'Video edit captions: the font list now puts first the fonts that can write Hindi, Bengali and the other Indian scripts, and tells you when a font has no letters for your captions (that is why Arial or Georgia changed nothing).',
      'A picked caption has a Style tab with 12 ready looks (4 new: Cinema, Glow, Reel, Yellow card) beside the font, colour, outline and place.',
    ],
  },
  {
    version: '1.5.69',
    changes: [
      'Simple mode\'s Check page works more like ElevenLabs Dubbing Studio: S cuts a line at the red line and M joins it back; you can correct the original\'s words and translate just that line again; O plays a line\'s original.',
      'Keep background (off unless you turn it on): keeps the video\'s own music under the dub, with its volume and mute, and a Music & effects download. It uses ElevenLabs credits and tells you first.',
      'Also in Simple: dub only part of a video, add another language to the same video, and more downloads (MP3, each speaker, every line, the script as CSV).',
    ],
  },
  {
    version: '1.5.68',
    changes: [
      'The video beside the script (Simple and Pro) plays smoothly again: it no longer shakes while it keeps in time with the sound.',
    ],
  },
  {
    version: '1.5.67',
    changes: [
      'The Light theme is gone: Dhvani is Dark again everywhere, and Appearance has left Tools.',
    ],
  },
  {
    version: '1.5.66',
    changes: [
      'A Light theme beside Dark: Tools → Appearance. Edit timing and Video edit stay dark while open.',
      'Simple mode\'s Check page: the video is bigger, beside the lines. Drag a dub line on the timeline to move it, or drag its edge to give it a new length; Regenerate (or Regenerate all) voices it again to fit that length. The words never change.',
      'Video edit\'s timeline looks and works more like DaVinci Resolve: track badges, timecode in the ruler, clip names, the playhead flag in the ruler, and audio lanes that line up with it.',
    ],
  },
  {
    version: '1.5.65',
    changes: [
      'The same app as 1.5.64 (Simple mode and ElevenLabs translation), sent again so every copy is offered the update.',
    ],
  },
  {
    version: '1.5.64',
    changes: [
      'Simple mode: switch Simple | Pro in the header. Simple goes Upload, Setup, Script, Dubbing, Check, Download on the same projects as Pro. Before the dub you read the script: lines that may run long are marked, and Shorter offers a shorter wording you can use or undo. Dhvani opens in the mode you used last.',
      'ElevenLabs can translate too: a card beside Translate shows the cost and your credits left before anything is sent, and Compare puts Dhvani\'s and ElevenLabs\' lines side by side so you take the better one, line by line or all at once.',
    ],
  },
  {
    version: '1.5.63',
    changes: [
      'Video edit has an Effects Library on the left, as in DaVinci Resolve: Media, Captions, Titles, Texts, Text effects, Caption styles, Transitions and Looks. The Inspector on the right has tabs for whatever you pick, and with nothing picked it shows the MP4, the Mix and how all captions look.',
      'Blade (B) cuts a clip, a dub line or a caption where you click; S splits, G joins, M mutes and Delete removes whatever is picked. Speaker lanes always show, and a picked dub line opens its volume, speed and fades in the Inspector.',
      'Reels and landscape videos show in their own shape, with no black bars beside them. The captions list is simpler: start time and text.',
    ],
  },
  {
    version: '1.5.62',
    changes: [
      'Keyframes in Video edit: click the diamond beside Zoom, Position, Rotation or Opacity to set a keyframe, move the playhead and change the value, and the picture glides between them. Works for clips on V2 and up and for the main video, in the preview and the MP4.',
      'The tools on the left sit in named groups, with a name under each icon.',
      'No empty Video 2 or Look lane: they show once you add a video, a track or a look.',
    ],
  },
  {
    version: '1.5.61',
    changes: [
      'Video edit\'s scroll bar works as in Resolve and REAPER: drag it to move along the timeline, drag either end to zoom, click beside it to jump there.',
      'The Tracks menu lists only what is on your timeline: no Text when there are no texts, and Video counts only tracks with clips.',
    ],
  },
  {
    version: '1.5.60',
    changes: [
      'Video edit\'s timeline shows only what you work on: pick Captions, Text, Video or Audio (or All tracks) at its top right, and each page picks one for you. Captions sit on top, then texts, video and sound.',
      'A calmer, one-row timeline: track names on one line with a colour edge, their buttons on hover, and the rarer tools under ⋯. Right-click a track to add, move or delete tracks, and drag the bar between video and sound to share the room.',
      'The picture\'s buttons sit in their own bar above it, never on the video, and the viewer now zooms out below Fit as well as in.',
    ],
  },
  {
    version: '1.5.59',
    changes: [
      'Texts on T2 in Video edit now really go behind the speaker. In 1.5.58 the cut-out could not start inside the app, so those texts stayed in front and the Person lane said "Could not look".',
    ],
  },
  {
    version: '1.5.58',
    changes: [
      'Video edit has a new Motion page with 156 animations for captions and texts. Point at one to see it move, click it to use it on every caption, one caption or a text. Smart Auto gives each caption one that suits it, and Ctrl + click lets a few take turns.',
      'Click a word of a caption to give only that word its own colour, size and Pop, Shake, Glow or Bounce. Highlight automatically lights the last word, the longest word or numbers in every caption.',
      'New colourful lower thirds and ten "Behind person" texts on the Titles page, your computer\'s own fonts in every font list, texts you can drag and resize right on the picture, and smoother playback in Review and Video edit. A Safe area button shows where Reels, Shorts and TikTok put their buttons.',
    ],
  },
  {
    version: '1.5.57',
    changes: [
      'Video edit has a new layout: pages on the left, the picture in the middle, and on the right the settings of whatever you picked. The timeline folds into groups, with the whole video along the top.',
      'New Filters page with nine looks, dip to black or white besides the cross dissolve, and Move on V1 to zoom, move or turn the whole video. The picture menu saves a snapshot as PNG and shows a thirds grid.',
      'Right-click a clip to duplicate it, detach its sound, replace its file or set its transition. Move the mouse over a video in Media to skim through it.',
    ],
  },
  {
    version: '1.5.56',
    changes: [
      'For DaVinci now brings Video edit\'s fades and cross dissolves into Resolve as its own Cross Dissolve, so you can drag them there like any other. A sped-up or frozen clip fades with opacity keyframes.',
      'In Resolve, a sped-up clip now starts from its own in point and a freeze frame holds the right frame; before, they started from the beginning of the file.',
    ],
  },
  {
    version: '1.5.55',
    changes: [
      'Video edit has a Media page: import your clips once and drag them onto the timeline. Double-click one to open it in the Source viewer, mark In and Out, and press F9 to insert, F10 to overwrite or F12 to place it on top. Frame now opens from the shape button on the picture.',
      'A new Clip page sets each clip\'s size, place, turn, crop, see-through, speed and freeze frame, with fades on its top corners and a cross dissolve where two clips touch (Ctrl + T). Lock or rename a video track from its head; drag a clip\'s lower half to slip it, Alt-drag to slide, or drag a join to roll it.',
    ],
  },
  {
    version: '1.5.54',
    changes: [
      'Video edit can put a text behind the speaker. Drag it from T1 down to T2, or pick T2 in the Layer card on the Text page, and the person stands in front of the words. Edge and Grow soften or widen the cut.',
      'The new Person lane between T1 and T2 shows where a person was found. The cut is made on this computer, nothing is uploaded, and the MP4 cuts every frame.',
    ],
  },
  {
    version: '1.5.53',
    changes: [
      'Video edit has a new Titles page on the left: 17 ready-made titles such as a lower third, a name tag, a big stat and a subscribe button. Point at one to see it move; click it to add it at the playhead, then change its words on the Text page.',
      'Each text now has In, Loop and Out, each with its own card that plays it: 26 ways to come in, 9 ways to keep moving and 9 ways to go, some letter by letter. Use on all texts gives every text the same motion, and the MP4 shows it as the preview does.',
    ],
  },
  {
    version: '1.5.52',
    changes: [
      'Export MP4 no longer fails with "Too many requests" on videos with many captions.',
    ],
  },
  {
    version: '1.5.51',
    changes: [
      'In Review, with the video beside the lines, play, pause and speed are on the picture itself. The picture is bigger, and under it shows only the line being said.',
      'Split, Undo, Redo and History are now icons at the right of the lines toolbar, next to the Timeline switch. With the Timeline off, nothing sits under the lines.',
    ],
  },
  {
    version: '1.5.50',
    changes: [
      'Video edit has more room for the picture. Captions, Style, Text, Mix and Frame are icons down the left side, and the panel opens beside them. The video sits on the right and fills its space.',
      'Play, the caption arrows and the time are now in the timeline bar. Shape, zoom, safe area, CC and full screen sit on the corner of the picture.',
    ],
  },
  {
    version: '1.5.49',
    changes: [
      'Source & voice is simpler: the file comes first, with languages, speakers and the voice in one row under it. The voice list opens only when you click the voice, as a short list; play a row to hear it.',
      'Hear the voice read your line, and see its speaking rate, right beside the voice. With more than one speaker, each speaker has one row: Man or Woman, their voice, Original, and a settings button for their own speed and style.',
    ],
  },
  {
    version: '1.5.48',
    changes: [
      'Video clips on V2, V3 and up now show their pictures along the clip, like the video on V1. They follow View: Filmstrip, Head and tail, or Name only.',
      'Export for DaVinci no longer stops when Resolve has the last export open. It exports to a new folder beside it and tells you its name.',
    ],
  },
  {
    version: '1.5.47',
    changes: [
      'Review shows your video to the right of the lines, playing with them. Hide it with ✕; Show video, by the play button, brings it back. The player now sits at the bottom, and its Timeline switch shows or hides the lanes.',
      'New in Tools and settings: App size. Make everything on screen smaller or bigger together (75% to 125%). Ctrl − and Ctrl = do the same, and Dhvani remembers the size.',
    ],
  },
  {
    version: '1.5.46',
    changes: [
      'Video edit takes as many videos as you like, on video tracks V2, V3 and up, like DaVinci. Drag a clip up or down to change its track, or above the top track to make a new one. Drag its edges to trim, and cut at the playhead with the scissors. A video’s own sound stays linked to it; turn Linked off to move the picture alone.',
      'Export for DaVinci now brings these clips, each on its own track with its in point, and their sound on tracks under the dub. A track you turned off goes in turned off. The timeline tools in Video edit are icons now; hover to see their names.',
    ],
  },
  {
    version: '1.5.45',
    changes: [
      'In Review, open Script & translation to pick Natural, Fast or Full and re-translate to the selected language. Natural is selected first. Paste script opens your script alignment editor.',
    ],
  },
  {
    version: '1.5.44',
    changes: [
      'Video edit opens with a compact timeline. Use View to show text overlays, sync links, the speaker overview, the script or clip details. Dhvani remembers your choices.',
      'Fit shows some empty timeline after the last audio or video clip. You also see that space when you zoom in and scroll to the end.',
    ],
  },
  {
    version: '1.5.43',
    changes: [
      'In Video edit, press Ctrl+F to open the Program preview in full screen. Press Ctrl+F again or Esc to exit.',
      'Drop a video onto the timeline to place its picture on V2 and its sound on a separate audio track. Use M on that track to mute it in preview and MP4 export.',
    ],
  },
  {
    version: '1.5.42',
    changes: [
      'Once the transcript is ready, pick Natural, Fast or Full from Mode and click Translate to your selected language. Natural is selected first.',
      'Fast Translate uses the transcript context and your saved style to write whole sentences. It checks Hindi names and meaning and common literal phrasing in Bengali. Long runs show translated batches as they finish.',
    ],
  },
  {
    version: '1.5.41',
    changes: [
      'New Video edit, beside Edit on the Dub step: the video with the dub, your captions styled and animated (ready looks, word highlight), titles and text effects of your own, a 9:16, 1:1 or 4:5 frame that can move over time, and the mix with music and the video’s own sound. Export it as an MP4 straight from Dhvani (Save the dub has it too); DaVinci export stays as it was.',
      'In Video edit, scroll on the picture to zoom and drag to look around; Shift + Z fits it again (and the timeline, as before). The video lane shows real-shape stills, or only the first and last, or just its name.',
    ],
  },
  {
    version: '1.5.40',
    changes: [
      'Try sample now opens one 30-second clip read by two real voices, a host and a guest, in place of the Podcast and Keynote tones.',
      'Dub & sync starts from Review: the empty Dub page is gone, and the Dub step opens once a dub starts. Review shows a small "Same voice" note when speakers share a voice, and its More menu has Save script with every format.',
    ],
  },
  {
    version: '1.5.39',
    changes: [
      'Retake shows both saved voices and which step is running. One click dubs the selected line in its original dubbing voice, then switches the new take to the saved second voice.',
    ],
  },
  {
    version: '1.5.38',
    changes: [
      "Review: a new Tags button opens a window with every line's pace (Slow, Natural, Brisk), delivery tags and the pause after it, worked out from the original's timing. It is off until you turn it on for a project (in the window or in Dub settings); then the voice reads each line at the speaker's pace with their pause. Change a line's pace or pause with the two small chips after its words. The words never change, and the script and subtitles get no tags. Needs Eleven v3 or v4.",
    ],
  },
  {
    version: '1.5.37',
    changes: [
      'Retake: a new Voice choice in the retake window. Line by line, the default, reads the line on its own as before. Continuous reads it in one go with the line before and after it (same speaker) for a more natural flow, then keeps only this line. The lines around it never change.',
      'Review: "Spread all" spreads every pasted passage stuck in one cue over the empty cues it says, in one go, with one Undo. Paste script now offers "Spread them" right after a match. No word changes.',
    ],
  },
  {
    version: '1.5.36',
    changes: [
      'Review: when a pasted paragraph sits in one cue and the cues after it are empty, that cue now says so, with a "Spread over" button. One click places its words over those cues by meaning, without pasting the script again, so your other edits stay. No word changes, and one Undo takes it back. Then use "‖ Cut at pauses".',
    ],
  },
  {
    version: '1.5.35',
    changes: [
      'Review: a new "‖ Cut at pauses" button cuts every line that is not yet split where the original speaker pauses, in one click. Where the line\'s word order has no exact place for a pause, the cut is placed by estimate and shown in pink, so you can listen to it. No word changes, and one Undo takes it all back. Then use "Sync the changed lines only".',
      'Paste script: a paragraph pasted as one line no longer stays stuck in one cue with the cues after it empty. It is now spread over all the cues it says.',
    ],
  },
  {
    version: '1.5.34',
    changes: [
      'Mark pauses now keeps every pause it finds a place for. Before, if one pause had no place in a line, the whole line got none, so a long pasted line was read straight through. Now it is still cut at its other pauses. No word changes.',
      'A line that already has marks no longer shows a Mark pauses button that does nothing. It says "No place for marks" for the pauses that are left.',
    ],
  },
  {
    version: '1.5.33',
    changes: [
      'A big video shows at once: its row says how much has been read ("Reading the sound · 397 MB of 877 MB") with a clock, so it never looks stuck. You can listen and transcribe as soon as the sound is ready, while the smaller copy is still being made.',
      'A big video added as a smaller copy is now read only once, so it is ready sooner and needs less free space while it is made.',
    ],
  },
  {
    version: '1.5.32',
    changes: [
      'Adding a video over 500 MB now asks first: keep a smaller copy (720p, 480p or 360p) or the original. Only the picture gets smaller, the sound stays exactly the same, and only the small copy is saved in Dhvani. You can transcribe while it is made.',
      'Projects: a big video has a Make video smaller button, to free space in projects you already have.',
      'API settings: choose how sound goes to ElevenLabs for transcription. FLAC is the new default: the same sound as WAV at about half the size, so it uploads faster.',
    ],
  },
  {
    version: '1.5.31',
    changes: [
      'Dub: when you uploaded a video, Show video plays that video straight away. There is no need to add it again, and Replace still lets you pick another.',
      "Review: the picked line's fit above the timeline is calmer. It shows one bar, one short status and a speed tag only when the line is stretched, with Fit, Shorter and a ⋯ menu for Back to 1× and Open line.",
      'Sync results no longer show the "cut from the continuous read" note, or an empty box just for it.',
    ],
  },
  {
    version: '1.5.30',
    changes: [
      'Dub: the plain player (before the synced timeline) now keeps its line at one height too, so the page under it no longer jumps as lines go by.',
    ],
  },
  {
    version: '1.5.29',
    changes: [
      'Dub: the line shown beside the player keeps one height, so the buttons under it no longer jump between short and long lines. A very long line ends in … and shows whole when you point at it.',
    ],
  },
  {
    version: '1.5.28',
    changes: [
      "Review: the On line / Card switch in the View menu is gone. A stretched line's speed shows while you drag its edge and in the picked line's card above the timeline.",
      'The New dub button in the batch queue now just says New.',
    ],
  },
  {
    version: '1.5.27',
    changes: [
      'The update window has a plain update arrow instead of the sparkle icon, and the New dub button in the top bar now just says New.',
    ],
  },
  {
    version: '1.5.26',
    changes: [
      'Review: a click on a line starts typing in place, with no box opening and the row staying the same height. A line\'s characters and syllables show when you point at it or pick it.',
      'Review: the line list is calmer. Passages are gone, Shorter, Longer and Same length are icons only, and the i under a line now says in one line how much to change, with each word\'s syllables.',
      'Review: split, adjust the cut and join work while you type (Ctrl+Enter, Ctrl+B, Ctrl+M). The ? in the list toolbar lists every shortcut.',
    ],
  },
  {
    version: '1.5.25',
    changes: [
      'Export subtitles: Hindi and Bengali subtitles are cut where the phrase ends, even when the dub text has no danda or comma. "रख दें", "के बाद", "किसी होटल" stay together, a new clause starts a new subtitle, and a subtitle never runs from one dub line into the next.',
      'Export subtitles: the default is now one line of up to five words. Lines whose words could not be timed are cut by the same rules instead of every few words.',
    ],
  },
  {
    version: '1.5.24',
    changes: [
      'Review: the wording buttons that show when you point at a line no longer cover its words. They sit after the last word, or just above the line when it runs to the edge.',
    ],
  },
  {
    version: '1.5.23',
    changes: [
      'Review: each cue fits on one line, so about twice as many show at once. The speaker is a small chip at the start of the line, time and length sit together, the dub text has no box until you open or type in it, and a cut line\'s scissors sit at the line\'s end.',
      'Review: the list toolbar is icons only (Find, Show, Speakers, Check grammar, ⋯), with names on hover. The Phonetic switch and Save as Word are in the ⋯ menu.',
    ],
  },
  {
    version: '1.5.22',
    changes: [
      'Review: Dub & sync starts the dub right away. The settings button beside it opens Dub settings in a window, and the toolbar shows the lines\' fit as one colour bar in Show (the counts are in its menu). Find is an icon; Ctrl+F opens it.',
      'Review: the open line is quieter. Shorter, Longer, Same length and Keep are icons, a line that fits shows no meter, and a line cut into parts is judged part by part.',
      'Edit timing: fades look and feel like DaVinci. Round knobs, a fade cursor, the fade drawn on the line with its length beside it, Shift for both ends, double-click for no fade.',
      'Script view: Word is one button and uses the view\'s own paragraphs.',
    ],
  },
  {
    version: '1.5.21',
    changes: [
      'Review: picking a long or a short line no longer moves the page up and down. The picked line sits in the play row at one height, whatever its length.',
    ],
  },
  {
    version: '1.5.20',
    changes: [
      'Translation now marks every short pause the speaker makes (0.3 s or more), not only stops of over a second, so Sync can cut the dub there and each piece sits under its piece of the original.',
      'Review, Bars: a line with "No pause marks" now has a ‖ Mark pauses button, and Mark pauses beside Check grammar does every such line. It only adds the pauses: no word changes, and Undo takes them off.',
    ],
  },
  {
    version: '1.5.19',
    changes: [
      'The app opens on Source & voice again, as before: no separate Home page. New dub puts the upload right at the top of that page, and Projects lists your other dubs.',
    ],
  },
  {
    version: '1.5.18',
    changes: [
      'Source & voice is back the way it was in 1.5.16: Transcribe takes you straight to the script page, with no extra step in between.',
    ],
  },
  {
    version: '1.5.17',
    changes: [
      'A new Home page: your recent projects at a glance, with Upload and Import right there. After transcribing, the transcript shows on Setup beside the file and the voice.',
      'Review, Bars: the original is split at every pause the speaker makes, and the dub at the same pause, so each piece of the original sits over its translation. Bars, Fit and Line numbers are now how the lanes start.',
      'Dropdowns across the app are one new kind: type to search, recent picks on top. Short text in the lanes no longer shrinks when it fits.',
    ],
  },
  {
    version: '1.5.16',
    changes: [
      'Export for DaVinci: the Original video row shows the name the video is saved under, the same as on the V1 track, not the long name of the file you imported.',
    ],
  },
  {
    version: '1.5.15',
    changes: [
      'Export for DaVinci: the original video comes in once, on V1, and its own sound no longer plays under the dub; it stays as a muted guide track.',
      'Free Resolve one click: the subtitles now start with the video instead of after it.',
      'Export for DaVinci shows the timeline as Resolve will: subtitles, video, a track per speaker and the guide, with the lines to check flagged. Picture, Sound and Text settings sit under it, and After export picks Files only, Open Resolve or a new project in Resolve.',
    ],
  },
  {
    version: '1.5.14',
    changes: [
      'Free DaVinci Resolve on Windows: with "Open DaVinci Resolve" on, the export opens in Resolve by itself: your open project is saved, then a new project at the right frame rate gets the timeline, its media and the subtitles on a subtitle track.',
      'Export for DaVinci has a new, simpler window: what goes in the package in three columns, the timecode, frame rate and tracks in one row, a preview of the Resolve timeline, and one Export package button.',
    ],
  },
  {
    version: '1.5.13',
    changes: [
      'Edit transcript: see the transcript beside the video, play any line, fix its words, remove it, or say who speaks it. Save is one Undo step.',
    ],
  },
  {
    version: '1.5.12',
    changes: [
      'A cleaner update window: it shows what is installed and what is newest, when it last checked, and what is new in a list, with Check again as a small link instead of a big button.',
      'While an update downloads, the window shows its size, speed and the time left.',
    ],
  },
  {
    version: '1.5.11',
    changes: [
      'Full translation keeps each idea on its own line where the language allows it, so the voice says it while the speaker does.',
      'A person in the talk keeps one respect form throughout (no more "he said" respectfully, then familiar a line later), in every translation.',
    ],
  },
  {
    version: '1.5.10',
    changes: [
      'One read now works when a project has several speakers: each speaker reads all their own lines in one take, in their own voice, and every line is cut from it for Sync.',
      'Full translation now writes each sentence whole the way it is spoken, checks it more closely for meaning and bookish words, and carries on where it stopped after a restart.',
    ],
  },
  {
    version: '1.5.9',
    changes: [
      'Expression Natural and Expressive now work when a project has several speakers, as long as every speaker\'s voice is on Eleven v3 or v4 (or Sonic 3 for a Cartesia voice). Each line is tagged from its own speaker\'s delivery.',
    ],
  },
  {
    version: '1.5.8',
    changes: [
      'Natural translation no longer cuts words out of short sentences to fit the time ("the god you believe in" keeps "you believe in"), and Indian-English phrases like "simply because, somewhere" are said by what they mean.',
      'Subtitle lines no longer break in the middle of a pair like "fear and resistance", in Malayalam, Tamil, Kannada and Telugu too.',
    ],
  },
  {
    version: '1.5.7',
    changes: [
      'Fast translation now writes each sentence whole, the way the language is spoken, then fits it to the lines: no more English word order, at about the same speed.',
    ],
  },
  {
    version: '1.5.6',
    changes: [
      'Natural translation reads more like people talk: no "uh" carried over, no unclear "it", and words that give the right picture (a village shrine is no longer called a mazar).',
      'Every dub language now has its own list of bookish words to say the spoken way, and Fast translation checks for them too.',
      'While Expression listens to the original, Review shows it under the list of lines.',
    ],
  },
  {
    version: '1.5.5',
    changes: [
      'New "Natural" translation, beside Fast: each sentence is written whole, the way people speak, then placed back on its lines. In Review (Script & translation) and on the Translate card.',
      'Voice expression Natural now listens to the original in Review, ahead of Dub, so Dub starts at once. The tags of each line show as chips you can remove or add.',
    ],
  },
  {
    version: '1.5.4',
    changes: [
      'Hindi translation says things the way people speak: no bookish words like नश्वरता or संशय. A line that still has one is asked once more in spoken words.',
      'The Sadhguru style keeps classical words only for spiritual terms like mukti and sadhana.',
    ],
  },
  {
    version: '1.5.3',
    changes: [
      'Export subtitles is always in the dub language. The original-language track and the CAPS style are gone.',
      'With Keep punctuation off, every mark is left out in any script, in subtitles you edited by hand too. Numbers like 2.5 and 10:30 stay as they are.',
    ],
  },
  {
    version: '1.5.2',
    changes: [
      'Export for DaVinci, beta: with DaVinci Resolve Studio, "Export and open in Studio" makes a new Resolve project, imports the timeline and subtitles, and opens the Edit page. The free version keeps File › Import › Timeline.',
    ],
  },
  {
    version: '1.5.1',
    changes: [
      'Export for DaVinci puts the original video on V1 at its own frame rate and timecode, with the original audio on a guide track you can turn on.',
      'Export and open: Dhvani starts Resolve and copies the timeline path for File › Import › Timeline. The window also says how to bring the subtitles in.',
    ],
  },
  {
    version: '1.5.0',
    changes: [
      'Dhvani 1.5: the same app as 1.4.102 under a new number, starting with Export for DaVinci Resolve on the Dub page.',
    ],
  },
  {
    version: '1.4.102',
    changes: [
      'Fixes 1.4.101, which could not start: Dhvani opens again, with Export for DaVinci Resolve on the Dub page.',
    ],
  },
  {
    version: '1.4.101',
    changes: [
      'Export for DaVinci Resolve: once a dub is synced, the DaVinci button on the Dub page saves a timeline for File › Import › Timeline, with each line as a clip in place, one track per speaker and the problem lines marked. The dub and the subtitles go in the same folder. It works in the free version of Resolve, with no scripts.',
    ],
  },
  {
    version: '1.4.100',
    changes: [
      'Long videos (2 hours and more) open without slowing Dhvani down, and their sound takes a small part of the memory it did: about 40 MB instead of 3.5 GB for a 2½-hour video. The temporary copy Dhvani keeps of it is cleared within a minute after the project closes, even if Dhvani closed unexpectedly.',
      'Long projects stay quick: Export subtitles → Edit, Edit segments, the transcript and the script matching window draw only the lines on screen, and saving and Undo stay fast with a long history.',
      'Help → Save problem report: when Dhvani stops answering, the report now says how much memory Dhvani and the computer had at that moment.',
    ],
  },
  {
    version: '1.4.99',
    changes: [
      'Review: every line now shows its sync fit in one row under it: how long it runs against its slot, how much to cut or add, and Shorter / Longer / Same length, Edit and Keep. The i button opens the full advice and the syllables.',
      'Shorter and Longer wordings now show almost at once: Dhvani asks for them while you point at a line that runs long or ends early.',
      'Long projects: Review no longer freezes drawing the line text, and a synced dub takes much less memory.',
    ],
  },
  {
    version: '1.4.98',
    changes: [
      "When this computer's drive is almost full, Dhvani now says so (\"drive C: is almost full\") instead of \"Failed to fetch\" after a Sync or \"Failed to write blobs\" when opening a project. Free a few GB, then open Dhvani again.",
      "The problem report (Help → Save problem report) now shows how much space is free on the drive and how big Dhvani's own data is.",
    ],
  },
  {
    version: '1.4.97',
    changes: [
      'Dubs with several speakers: "Man or woman?" in the Cast listens to each speaker in the original and suggests whether they are a man or a woman. Nothing is set until you click Use, or "Use what was heard" for everyone at once.',
      "A speaker's card also suggests up to three voices of that gender for them, leaving out voices other speakers already use.",
    ],
  },
  {
    version: '1.4.96',
    changes: [
      'Sync no longer fails with "Could not reach the local Dhvani backend" when the connection to the Dhvani engine drops halfway, for example when the laptop sleeps or the VPN or network changes. The Sync keeps going and its result is picked up when it finishes.',
      'If something still goes wrong, the problem report (Help → Save problem report) now says when a request lost its connection, and when the computer slept, woke, or went offline.',
    ],
  },
  {
    version: '1.4.95',
    changes: [
      'API settings → Transcribe lets you pick Scribe v2 or the new Scribe v3. Scribe v2 stays the default: v3 gives slightly cleaner words but makes fewer, longer lines and can hear one speaker as two.',
    ],
  },
  {
    version: '1.4.94',
    changes: [
      'Dubs with several speakers: click a speaker in the Cast to hear them in the original, set Man or Woman so Hindi and other languages say their "I" the right way, and give them their own speed, stability and style. Save a cast by name and use it again on the next project with the same people.',
      'In Review, "+ New speaker" hands the picked lines to a new speaker when two people were heard as one.',
      'The line card under the Review player keeps one height, so the page no longer jumps between short and long lines.',
    ],
  },
  {
    version: '1.4.93',
    changes: [
      'Typing with English letters now works like Google Input Tools: Space gives the word with one space after it, and Backspace takes off just that space, then one letter at a time. The English letters no longer come back.',
    ],
  },
  {
    version: '1.4.92',
    changes: [
      'Editing subtitles in Export subtitles is more compact: one row per subtitle, with Merge next to Wrap, Split and Delete. You can type Hindi, Bangla and the other scripts with English letters (Ctrl + G turns it off), and Ctrl + Z / Ctrl + Y undo and redo. The ? at the top of the list shows every key.',
      'The reading speed limit is now in the settings on the left, under Characters per line.',
      'Edit timing has its Marker button back next to Snap.',
    ],
  },
  {
    version: '1.4.91',
    changes: [
      'Translation reads more smoothly from part to part: parts end where a sentence ends, every part knows what the whole talk is about and uses the same form of "you", and the places where two parts meet are checked and smoothed at the end.',
      'A translation style now sets the tone and word choice but never makes a line lose meaning or adds a pause the speaker did not make. The quick buttons in the style window are worded the same way.',
    ],
  },
  {
    version: '1.4.90',
    changes: [
      'Edit timing has fewer buttons on top. The zoom is back at the top right, with a new Line button that zooms to the picked line.',
      'Split, Join, Align, Takes, Mute, Lock, Split at pauses and Tighten now sit on the picked line\'s row. With nothing picked, that row has Split at pauses and Tighten for the whole dub.',
      'Blade is on B and Marker on Shift + M. You can also right-click the ruler to put a marker there. Redo is in History.',
    ],
  },
  {
    version: '1.4.89',
    changes: [
      'The finished dub page is cleaner: the Undo, Redo and History buttons, the zoom buttons and the colour help button are gone. Ctrl + Z still undoes, Ctrl + scroll still zooms, and History is in Edit timing.',
      'The Edit timing button is now called Edit and sits on the right, over the timeline.',
    ],
  },
  {
    version: '1.4.88',
    changes: [
      'Source & voice shows voices as cards in two columns, with age and style on each and a small wave to play the sample. Under them, Browse by style opens all voices of a style, and Recently used picks one again.',
      'A new card on the right lets you hear the picked voice read your first translated line (or a sample) before you dub. It reads only when you click; playing it again is free.',
      'Edit timing drops the Start drift row. Reset all now says how many lines went back and that Undo brings your edits back.',
    ],
  },
  {
    version: '1.4.87',
    changes: [
      'API settings shows the moving pipeline again: Media, Transcribe, Translate, Voice and Dub across the top, with a dot running between the steps and a green Live light on each one that works. Click a step to change it.',
    ],
  },
  {
    version: '1.4.86',
    changes: [
      'Translate no longer drops meaningful words to fit a line’s time. After a line is shortened, its meaning is checked against the English again, and a sentence that lost a word keeps its fuller line.',
    ],
  },
  {
    version: '1.4.85',
    changes: [
      'Edit timing fits in one row at the top. “2 out of sync ‹ ›” steps through the lines that are off, and a picked line says why with a one-click fix: Align when it starts late or early, Tighten when it runs into the next line.',
      'Edit timing’s zoom buttons now sit at the right end of the play row.',
    ],
  },
  {
    version: '1.4.84',
    changes: [
      'Edit timing’s line tools (Split, Join, Align, Mute, Lock, Split at pauses, Tighten, Takes) now sit in one row at the top, beside Blade, Snap and Undo.',
      'After Sync, Undo, History and Edit timing sit on the timeline’s zoom row, and the playing line shows just its two sentences. The review video opens only when you add or show it.',
    ],
  },
  {
    version: '1.4.83',
    changes: [
      'Every place you pick a voice (Voice, Speakers, Text to speech, Voice changer, Voice settings) now shows a short list first: the voices in this dub, your favourites, recently used and a few suggested for your language. Search finds any other.',
    ],
  },
  {
    version: '1.4.82',
    changes: [
      'Source & voice is tidier: Transcribe sits next to your file and never scrolls away, and Speakers is one row (1, 2, 3, 4+ or Detect).',
      'Click Main voice or a speaker to give them a voice from the list beside it. The list shows the voices in this dub, your favourites, recently used and a few suggested for your language; search finds any other.',
    ],
  },
  {
    version: '1.4.81',
    changes: [
      'In the Voice window, Change now opens the voice list in front of the window instead of behind it.',
    ],
  },
  {
    version: '1.4.80',
    changes: [
      'Retake now always opens the line you picked, and its window can be sized from any edge or corner (double-click its title to fill the screen).',
      'The Tags button opens and closes the tag list; Edit timing’s tools are tidy icons with their name and shortcut on hover.',
    ],
  },
  {
    version: '1.4.79',
    changes: [
      'Your projects are safer: closing Dhvani or restarting into an update now waits until every project has finished saving.',
      'If one project can’t be opened, all your other projects still open as usual, and that one stays on your computer untouched.',
    ],
  },
  {
    version: '1.4.78',
    changes: [
      'In Edit timing, drag the bottom edge of any track to make it taller or shorter; double-click the edge to put it back. Each project keeps its own sizes.',
      'Waves always show the real volume: the Wave height button is gone. Ctrl + A now selects only the text in the box you are typing in, and the History and Sync again menus no longer get cut off.',
    ],
  },
  {
    version: '1.4.77',
    changes: [
      'Tools and settings is a simple list: click a tool and its window opens straight away. Every tool window now looks the same, and one opened from the list has a Tools button to go back to it.',
      'Once a dub is synced, the Dub page gives the timeline the room: what needs checking sits in one row above the lanes, and Voice, Sync settings, Sync again, Subtitles, Script and Save the dub sit in one row under the player.',
    ],
  },
  {
    version: '1.4.76',
    changes: [
      'Solo in Edit timing works as in a DAW: with a track or a speaker soloed, only what is soloed is heard. The other tracks, the dub, the original and its clips go quiet; the files keep everything.',
    ],
  },
  {
    version: '1.4.75',
    changes: [
      '“Dub + tracks” can be saved as MP3 too (320 kbps), next to the WAV.',
    ],
  },
  {
    version: '1.4.74',
    changes: [
      'In Edit timing, Ctrl + C, Ctrl + V and Ctrl + D copy, paste and duplicate the picked lines and clips (also in the right-click menu). Pick a copy and press T to retake that copy alone; retaking a line leaves its copies as they were.',
      'A track can sit above the Original, above the dub or under it: drag its name up or down to move it.',
    ],
  },
  {
    version: '1.4.73',
    changes: [
      'Edit timing takes tracks of your own audio: drop music, room tone or a recorded line on the timeline (on a track, or anywhere else for a new one), and right-click a track’s name to add, rename, move or delete. Each track has its own mute, solo and level.',
      'Download “Dub + tracks” saves the dub with your tracks mixed in. The synced dub itself, and its subtitles, stay the dub alone.',
    ],
  },
  {
    version: '1.4.72',
    changes: [
      'Dub length is on Auto by default: Sync picks Short, Natural, Long or Very long from the video when you press Dub & sync. A length you pick yourself stays.',
      'Dub settings is one card in three columns, with Ready to dub as a single row under it. After transcription, Translate and Paste a script are two cards, each with its own button.',
    ],
  },
  {
    version: '1.4.71',
    changes: [
      'Review shows far more of your script: the line you hear sits in the play row with how it fits its room and the fixes, Split and Undo are in the player, Speakers is a thin line under the wave (the rest in its own window), and each dub box is only as tall as its words. The dub lane draws each line’s room.',
      'Picking a dub language no longer translates by itself, and a running translation has a Cancel button. Arrows between values are drawn instead of typed.',
    ],
  },
  {
    version: '1.4.70',
    changes: [
      'Review is calmer: the dub line is the biggest text, counts, the fit meter and the wording buttons show only on the line you are in (or on every line with ⋯ → Detailed), and a line that needs work gets a coloured edge and a few words. The side panel is gone: Translation and Tools open in a window, Continue to dub sits under the list.',
      'One “Show” filter replaces the row of chips, and every Sync fit count is in lines, so the numbers agree. Script view’s Word button now asks the paragraph size when you save.',
    ],
  },
  {
    version: '1.4.69',
    changes: [
      'Review has a Check grammar button: it checks the dub lines’ spelling, matras, agreement and punctuation, and you accept or skip each fix. “Wordings ahead” is gone, and Review’s waves now look like the ones in Edit timing.',
      'Every timeline’s playhead is a red line with a head on the ruler, as in DaVinci Resolve. The app has one look, Graphite. With several speakers, the voice step shows who speaks most and whom the main voice speaks for.',
    ],
  },
  {
    version: '1.4.68',
    changes: [
      'Long projects use far less memory while you retake and edit: each take and each render used to need about 2 GB extra for an hour’s dub, and after a long session the computer slowed down and “Your edits could not be rendered” appeared. The sound is exactly the same.',
    ],
  },
  {
    version: '1.4.67',
    changes: [
      'Opening a long project does less work: each waveform is read once instead of once per view, and a project that already has its lines no longer scans the whole recording for speech again.',
      'If the window still stops answering, the problem report now says what Dhvani was busy with at the time.',
    ],
  },
  {
    version: '1.4.66',
    changes: [
      'Editing the timing of a long dub no longer stops with “The saved lines of this sync are not on the server”. The dub’s lines and the clips of the original no longer push each other out, and a new edit no longer cuts off the lines being sent again.',
    ],
  },
  {
    version: '1.4.65',
    changes: [
      'Export project works for big projects again: a project with long source media, a review video and many takes no longer stops with “Array buffer allocation failed”. Opening a large project file also needs far less memory.',
    ],
  },
  {
    version: '1.4.64',
    changes: [
      'Where nothing is said, the waveform is now blank, as in DaVinci: only a faint line marks the middle, so each spoken stretch stands out on its own. Faint room tone no longer shows as a thin band.',
    ],
  },
  {
    version: '1.4.63',
    changes: [
      'Waveforms in Review, the Dub player and Edit timing are now drawn like a video editor’s: sharp at every zoom and at their real loudness, so a quiet take looks quiet. The new Wave height button (×1, ×2, ×4) next to the zoom draws quiet audio taller; the sound itself never changes.',
      'You can now zoom in all the way to 10 ms, where the wave shows each sample as a line. The ruler counts milliseconds there.',
    ],
  },
  {
    version: '1.4.62',
    changes: [
      'Help → About Dhvani has a new look and tells what Dhvani is for: where wisdom finds its voice, in the language each person understands best.',
    ],
  },
  {
    version: '1.4.61',
    changes: [
      'Changed only the words of a line after Sync? Press T on it and Retake: the takes come in the new words and go where the line is, with no Sync again. The lines around it stay exactly where they are.',
      'A line you cut, joined or retimed can now be synced on its own: Changed only (in Review) or Sync the changed lines only (Dub settings) voices just those lines and keeps every other line where it is. A line that needs more room runs into the next one and is marked, instead of pushing the rest.',
    ],
  },
  {
    version: '1.4.60',
    changes: [
      'A video you add for review now stays with its project: close Dhvani, open it again, and the video is still there without adding it again. Remove video takes it out of the project for good.',
      'Export project → Whole project now carries the review video too, so whoever opens the file can watch it as well. A Light export never includes it.',
    ],
  },
  {
    version: '1.4.59',
    changes: [
      'Dhvani uses far less memory when you move between projects: a project you are not working on lets go of its audio after half a minute and loads it again when you open it. Switching between long projects no longer fills up the computer’s memory and makes the app freeze.',
      'On a Mac with an Apple chip that has the Intel version of Dhvani, the app now offers the Apple Silicon version, which runs much faster there. The problem report also shows how short of memory the computer is.',
    ],
  },
  {
    version: '1.4.58',
    changes: [
      'If Dhvani freezes or runs slowly, choose Help → Save Problem Report… to save one text file in Downloads with your computer’s details and what the app was doing when it got stuck. Send that file to whoever is helping you. Your keys and user name are left out, and nothing is sent anywhere by the app.',
    ],
  },
  {
    version: '1.4.57',
    changes: [
      'A stretch of the original you drag down onto the dub in Edit timing, such as a laugh, now lands whole and exactly where you let go. Dragged straight down it sits at its own time in the original, and over a line both are heard so you can trim either.',
      'The Update button is gone from the top bar. A newer version shows in Tools under Check for updates, and the update notice in the corner now slides in and out smoothly and waits while your pointer is on it.',
    ],
  },
  {
    version: '1.4.56',
    changes: [
      'Using a retake costs no extra credits now: the voice says when each word is spoken as it reads the take, so the take is cut between its words with no separate word timing. It goes where the old parts were the moment you press Use, in one step, and Undo puts the old take back.',
    ],
  },
  {
    version: '1.4.55',
    changes: [
      'A retake you use now goes where the parts of the line were: it is cut at the same words as the parts you placed, never inside a word, and each part starts where the old one did, under the original, with its gain and fades. A longer take moves into free room before it; if it still does not fit it is marked for you to fix, never cut. Pick "Like Sync" in the Retake window to place it as Sync would instead. Undo puts it back whole.',
    ],
  },
  {
    version: '1.4.54',
    changes: [
      'A retake you use now sits the way Sync places a line: it is cut where it goes quiet and where the original speaker pauses, and each part lands with the original, while the lines either side stay where they are. It plays at the speed it was voiced. Undo puts it back whole, and "Cut and place like Sync" in the Retake window turns it off.',
    ],
  },
  {
    version: '1.4.53',
    changes: [
      'New projects open straight away again, without the Diwali greeting.',
    ],
  },
  {
    version: '1.4.52',
    changes: [
      'Editing subtitles in Export subtitles is easier: each subtitle is its own card. Press Enter where the cursor is to start a new subtitle from there, Shift+Enter for a new line, and the Merge ↓ button between two cards joins the one below.',
      'The subtitle preview frame is smaller, with the player beside it, so more subtitles fit on screen while you edit.',
    ],
  },
  {
    version: '1.4.51',
    changes: [
      'The page behind a window now stays put: with the Retake window, Tools and settings or any other window open, scrolling no longer moves the page underneath. Close the window and the page scrolls again from where it was.',
    ],
  },
  {
    version: '1.4.50',
    changes: [
      'A brighter Dhvani logo: white sound-wave bars on a purple tile, in the taskbar, Start menu, browser tab and the top of the app. If a pinned taskbar icon still shows the old one, unpin it and pin it again.',
    ],
  },
  {
    version: '1.4.49',
    changes: [
      'A new Dhvani logo: the purple sound wave is now the icon in the taskbar, Start menu, browser tab and the top of the app. If a pinned taskbar icon still shows the old one, unpin it and pin it again.',
    ],
  },
  {
    version: '1.4.48',
    changes: [
      'Happy Diwali! Around Diwali, every new project opens with a short Diwali greeting: fireworks and a row of diyas. It goes after five seconds; click or press Esc to close it sooner.',
    ],
  },
  {
    version: '1.4.47',
    changes: [
      'A second dark theme, Graphite: a neutral charcoal without the blue tint. Pick it, or go back to Classic, under Tools and settings (Ctrl K) → Appearance.',
      'Classic is easier to read: small grey text such as times and hints is brighter, and the edges of panels, cards and text boxes show more clearly.',
    ],
  },
  {
    version: '1.4.46',
    changes: [
      "The Dhvani icon in the taskbar and Start menu is now the same size as the other apps' icons. If a pinned taskbar icon still shows the small one, unpin it and pin it again.",
    ],
  },
  {
    version: '1.4.45',
    changes: [
      "In Edit timing, Alt + drag a line or chunk to copy it: the line stays where it is and the copy goes where you drop it, with its gain, fades and speed. The line is still checked for sync where it was. Slipping the audio inside a line is now Alt + Shift + drag.",
    ],
  },
  {
    version: '1.4.44',
    changes: [
      "Sync fits its settings to the video by itself: it measures how the original speaker pauses and how much longer the dub runs, picks the length preset (Short, Natural, Long, Very long) and the gaps, and once the lines are voiced measures them again before placing them, so the first Sync places the dub as a second one would. It changes them only when the preview has no fewer lines in sync, shows what changed with one-click Undo, never touches your own Custom settings, and voices nothing again. Turn it off in Sync settings → Basics (Fit to this video when I Sync).",
      "Split at pauses (D) and Tighten silences (Q) in Edit timing find more pauses: More pauses (Off, Normal, Strong) also catches pauses on room tone, ones a little hiss would break, breaths, and gaps after a comma or a danda when the words are checked. The new cuts show in violet. Split only no longer keeps a margin around words, so short pauses between words split too. Only silence is ever cut.",
    ],
  },
  {
    version: '1.4.43',
    changes: [
      "Cutting a dub line in Review is easier: point between two words and a light line shows where it cuts, with the two words and how far into the line. A click cuts there (S still works). Dots under the line mark every place it can be cut, cyan where the original speaker pauses, and an outline shows where the rest will go.",
      "The Expert estimate learns each voice's real pace and pauses from every Sync it voices, free, so later lines' lengths come closer to the real reads.",
      "In Bars view a stretched line's speed sits beside its length, so it no longer covers the words.",
    ],
  },
  {
    version: '1.4.42',
    changes: [
      "The review video's window has no Windows frame now: it has the same title bar as the player inside the app (name, ⋯ menu, ✕), so it looks and works the same over Dhvani or anywhere outside it. Drag it by that bar; resize it from any edge.",
      'The video always opens with its controls. Before, a double-click left it on Video only every time after; in Video only, "Show the controls" now appears when the pointer is over it.',
    ],
  },
  {
    version: '1.4.41',
    changes: [
      "In Review's Bars view, scrolling over the original's chunks moves the timeline, as on the other rows, instead of scrolling the whole page.",
    ],
  },
  {
    version: '1.4.40',
    changes: [
      "In Review's Bars view the original's audio stays on top, and under it the original is cut into chunks exactly where Sync will cut the dub: each chunk as long as its words, with the pause between two and how long it is. Each dub chunk below starts with its original chunk and shows its own length.",
    ],
  },
  {
    version: '1.4.39',
    changes: [
      'One undo history for the whole project, from your first change to your last, and it stays with the project after Done or closing the app. Undo or Redo (Ctrl + Z / Ctrl + Shift + Z) or pick any step in History to go back to it: script edits, takes put in the dub, retakes, voice changes, Edit timing, moves on the dub lane and Sync itself. Nothing is voiced again.',
      'Undo goes back past the last 3 Syncs with their audio. Before that, only the script comes back. A full .dhvani file carries the history and those Syncs too.',
      'Sync again keeps every take in the Takes (T) window. Before, it kept only the take each line was playing and the other takes disappeared. Takes whose words no longer match the line are still let go, and Sync from scratch still starts over.',
    ],
  },
  {
    version: '1.4.38',
    changes: [
      "Review's timeline has Wave, Blocks and Bars for both lanes: Blocks shows each word of the original where it is said and each dub word below it; Bars shows the whole English line above and the whole dub line below, inside the bar. Rythmo is gone.",
      'In Bars, double-click a dub line to type its words right in the bar, with phonetic typing. Its length changes as you type; Enter saves, Esc puts it back. The timeline shows a plain arrow instead of the + cursor.',
    ],
  },
  {
    version: '1.4.37',
    changes: [
      'New "Sync from scratch…" under Sync again: every line is voiced again with new takes and placed afresh, in the voice picked now. Hand edits, locks, picked takes, places on the dub lane and retakes go; the script and settings stay. It asks first and shows what it costs.',
    ],
  },
  {
    version: '1.4.36',
    changes: [
      'After you change a speaker into another voice with the voice changer (Line by line), retakes come back in that voice too: each new take is voiced, then changed on its own. Lines a Sync voices again are changed after it, and lines already changed stay changed.',
      'In Takes, "Change to …" changes just that take into the new voice, edits kept. "Keep the dub voice" stops it. Running the voice changer again changes only the lines not in the new voice yet.',
    ],
  },
  {
    version: '1.4.35',
    changes: [
      "Review's timeline is cleaner: each line in its own colour on the original and on the dub below, both the same size, with no boxes or marks. Pauses, Fit and Line numbers at the top bring the details back.",
      'Drag the edge of a dub line to read it faster or slower, and Sync voices it at that speed with the pitch kept. Faster than 1.3× or slower than 0.85×, a Shorter or Longer wording button appears. Pick On line or Card for where the speed shows.',
      'Sync cuts a line where the original speaker pauses, so the next part starts when they speak again. The timeline scrolls smoothly, a click on the time ruler moves the playhead, and the scroll bar is easier to grab.',
    ],
  },
  {
    version: '1.4.34',
    changes: [
      "In the Script view, click a dub line and the original line beside it lights up. Ctrl+Space plays from the line you are typing in, and a paragraph's play button carries on from the last lit line instead of starting over.",
      'Typing in the Script view has the same tools as the Cues table: Convert all, AI polish and the on-screen keyboard, right under the line.',
    ],
  },
  {
    version: '1.4.33',
    changes: [
      'In Review every line has Shorter, Longer and Same length buttons. The one that fits the line best is marked, but nothing is asked for until you press one.',
      'A suggestion now comes back as one wording, much faster, and you can read it right away while its meaning is checked against the original. Press Another for the next one.',
      '"Wordings ahead" is off unless you turn it on, so no wordings are asked for in the background.',
    ],
  },
  {
    version: '1.4.32',
    changes: [
      'The Script view shows the script as long paragraphs, sized from the length of the talk (about one to three minutes each), and the Lines layout is gone.',
      'Type straight into the dub in the Script view, like a document: click anywhere in a sentence and type. It saves as you type. Space types a space, and Ctrl+Space plays and pauses without leaving the line.',
      "Review's dub estimate is drawn as audio bars, as tall as the original wave. You can zoom in to about half a second on view, even on long videos, and scrolling the timeline glides instead of jumping.",
    ],
  },
  {
    version: '1.4.31',
    changes: [
      'In Review you can drag a dub line to where it should be heard, and Sync places it there.',
      'Press S over a dub line to cut it between two words and place each part on its own. Double-click a cut to join it, Backspace puts a part back.',
    ],
  },
  {
    version: '1.4.30',
    changes: [
      'When Dub & sync finishes, the progress page turns into Dubbed smoothly, without the dub page flashing in between.',
    ],
  },
  {
    version: '1.4.29',
    changes: [
      'The Review player is one compact view: the original, its pauses and the dub estimate share one lane, with a plain scroll bar under it and the key hints behind the ? button.',
      'The dub estimate can show each line as a Wave or as word Blocks: pick Wave, Blocks, Bars or Rythmo next to Quick | Expert, and zoom in to read the words in Blocks.',
      'A reel shows whole in the video window at any size, and Fit to the video keeps the window on screen with its controls still working.',
      'The video menu is simpler: no preset sizes and no crop; size the window yourself. Replace video works from inside the video window.',
    ],
  },
  {
    version: '1.4.28',
    changes: [
      'The review video always opens in a window of its own, so you can move it anywhere, and it opens again where you left it.',
      'In a small video window the controls and the ⋯ menu fit: the clock and line jumps step aside first, and nothing is cut off.',
    ],
  },
  {
    version: '1.4.27',
    changes: [
      'The review video can open in a window of its own, like REAPER\'s video window: move it anywhere, even onto another screen. Use the arrow button in its title bar, and the arrow at the bottom puts it back in the app.',
    ],
  },
  {
    version: '1.4.26',
    changes: [
      'The Review player is compact by default: one control bar on top and a full-width timeline you can zoom with Ctrl + wheel, move with the wheel or the scroll bar under it, and double-click a line to zoom to it.',
      'Each line\'s speech and its dub estimate chunk share one colour, so you can see which chunk is which.',
      'Before a sync the Dub step shows Dub settings and Ready to dub; while it runs, a progress page shows each step, the time left and the lines filling, then Dubbed until you open the dub.',
    ],
  },
  {
    version: '1.4.25',
    changes: [
      'Sync fit now lives in Review: a track view shows the original, the pauses and the dub estimate, and each line says if it fits, is tight or runs long, with shorter wordings ready to pick.',
      'The dub, speaker tracks, subtitles and scripts download under your uploaded file\'s name, the same name as the project.',
      'The mouse wheel moves a zoomed-in timeline through time; Ctrl + wheel still zooms.',
    ],
  },
  {
    version: '1.4.24',
    changes: [
      'A new Dhvani logo: a film clapperboard with a voice wave on the board, in the app\'s midnight blue. It shows in the taskbar, Start menu, title bar and browser tab.',
    ],
  },
  {
    version: '1.4.23',
    changes: [
      'Phonetic typing now works in every box for the dub\'s words: Shorten this line, Your wording, Paste script and Text to speech. Ctrl+G turns it on or off everywhere at once.',
      'A full stop types the language\'s own mark (। in Hindi, Bangla and more); ... stays three dots, 2.5 keeps its point, and || gives ॥. Telugu, Gujarati and Kannada keep the plain full stop.',
    ],
  },
  {
    version: '1.4.22',
    changes: [
      'The Retake window always opens in its full view, with tags, styles, stability and more takes beside the words. T opens it; there is no small view to switch from any more.',
    ],
  },
  {
    version: '1.4.21',
    changes: [
      'The voice list loads every voice on your ElevenLabs account again. A slow moment while loading no longer cuts it down to the 21 built-in voices.',
    ],
  },
  {
    version: '1.4.20',
    changes: [
      'Edit timing: with Snap on (N), a line you move stops at the next line of the same speaker instead of playing over it; drag further to jump into the next gap. Turn Snap off to move over lines.',
      'At a cut between two parts, each side now trims its own part and the middle of the cut rolls both, as in DaVinci Resolve, with DaVinci\'s trim cursors.',
    ],
  },
  {
    version: '1.4.19',
    changes: [
      'New Dhvani logo: a D with a play button and sound bars. If a pinned taskbar icon still shows the old one, unpin it and pin it again.',
      'Kannada translations are written in spoken Kannada, keep everyday English words (like ಕೆಮಿಸ್ಟ್ರಿ) as they are said, and a line that leaves the voice silent while the speaker is still talking is sent back to be filled.',
    ],
  },
  {
    version: '1.4.18',
    changes: [
      'New Dhvani logo in the taskbar, Start menu, title bar and installer. If a pinned taskbar icon still shows the old one, unpin it and pin it again.',
    ],
  },
  {
    version: '1.4.17',
    changes: [
      'Translation is about twice as fast. Each dub language now has its own examples, so a line follows that language\'s own word order instead of the English one, and Tamil comes out as spoken Tamil.',
      'New "Translation speed" settings in API Settings, under translation: Thinking (Low is fastest; pick Medium if lines come out short) and how many batches are translated at once.',
    ],
  },
  {
    version: '1.4.16',
    changes: [
      'Retake lines in Sync now voices each line once. Pick 2 or 3 takes in the confirmation when you want Sync to keep the take that fits best; the cost shown follows your pick.',
    ],
  },
  {
    version: '1.4.15',
    changes: [
      'Retake only some words: the retake window shows the take\'s wave and words. Drag across the wave, or click a word and Shift-click another, then retake just those, or type other words or a tag for only that part. The rest of the line stays as it was.',
      'A retake now makes one take; pick 2, 3 or 5 in Retake pro. If your ElevenLabs key is missing a permission, the message now says which one to turn on.',
    ],
  },
  {
    version: '1.4.14',
    changes: [
      'Dub, Sync and voicing no longer fail with "Could not reach the local Dhvani backend" when the app\'s engine restarts halfway: they wait for it to come back and carry on by themselves.',
      'If Dhvani\'s engine stops, the app starts it again instead of closing.',
    ],
  },
  {
    version: '1.4.13',
    changes: [
      'Translation keeps the speaker\'s pauses: Sync reads a translated line with the same pauses as the original, so it sits under the English without typing "..." by hand. Full translation is also faster.',
      'A translation carries on from where it was if the app restarts halfway, instead of starting over.',
    ],
  },
  {
    version: '1.4.12',
    changes: ['The update notice in the corner now goes away by itself after 5 seconds.'],
  },
  {
    version: '1.4.11',
    changes: [
      'Sync timeline: the waveforms are audio bars again, each line in its own colour, with no marks over them. A line in sync is one colour stacked straight; hover a line to see how it landed.',
      'A long translation keeps going if the connection to the app drops, and a slow AI model gets more time before it is cut off.',
    ],
  },
  {
    version: '1.4.10',
    changes: [
      'Sync timeline: no more number strips or slanted link lines. Each line has one colour in both lanes, so a line in sync is one colour stacked straight. Four calmer colours that take turns.',
      'A line that starts off gets a dashed amber or red bracket with how far, and the part that runs into the next line is striped red. The bar at the bottom shows the whole dub in line colours.',
    ],
  },
  {
    version: '1.4.9',
    changes: [
      'ElevenLabs voices load through the newer voice list, page by page, so every voice on your account shows.',
      'Saving a new ElevenLabs key in Settings no longer gets refused because the old key stopped working.',
    ],
  },
  {
    version: '1.4.8',
    changes: [
      'Tools and settings (Ctrl K): change the voice engine, dub expression and the main Sync settings right in the window. A click picks an item; a double click opens it.',
      "API settings shows your dub's three steps, Transcribe, Translate and Voice, with whether each works and how fast. Translate a line or hear your voice right there, and see what is sent where.",
      'The model list is searchable and grouped, and the window keeps one size and fits a small app window.',
    ],
  },
  {
    version: '1.4.7',
    changes: [
      "Sync again asks first when it would move lines you set: unlocked lines with timing edits, and lines playing a take you picked in the T window. Lock them and Sync, Sync anyway, or Cancel.",
      'Review: after changing a line, Voice and use voices it straight away and puts it in the dub where the line is, with no Sync again.',
      'Projects opens the full Your projects window, now with Import project and a Whole project or Light choice when you export.',
    ],
  },
  {
    version: '1.4.6',
    changes: [
      'Retake: type the words in Roman letters and they turn into the dub language as you go, as in the script table. Phonetic on or off with the button or Ctrl+G; tags in [ ] stay English.',
    ],
  },
  {
    version: '1.4.5',
    changes: [
      'Translation style: save your instructions under your own name with Save as. Your prompts are listed under the built-in styles, where you can pick, rename or delete them. App updates never change or reset them.',
    ],
  },
  {
    version: '1.4.4',
    changes: [
      'Edit timing: split a line in the wrong place? Drag the cut between the two parts and both move together, as in REAPER or DaVinci Resolve. Nothing is lost or heard twice, and the cut snaps to the middle of a pause. Hold Shift to trim one part only.',
      'Dub step: on wide screens the Final script runs down to the foot of the page and scrolls inside, with Top and Bottom under it.',
    ],
  },
  {
    version: '1.4.3',
    changes: [
      "Translation builds each sentence the way the dub language does, not in English word order, and keeps who does what to whom. Each Indian language is written in its own script only, so Punjabi no longer comes back in Urdu letters.",
      'Translation no longer leaves half a file in English when the model adds something after its answer, and slower thinking models such as Gemini 3.8 Flash and 3.1 Pro no longer get cut off.',
    ],
  },
  {
    version: '1.4.2',
    changes: [
      "Two people on one project: whoever does the script sends a Dhvani JSON, and the dubber opens later ones with Update script. Only the lines the script changed are voiced again on the next Sync; your takes, timing edits and other changes stay.",
      'Export a project light: Projects, the export icon, Light, dub only. It leaves out the original media (it asks for it when opened), takes that are not playing and the undo history, so the file is much smaller. The dub is exactly as it plays.',
    ],
  },
  {
    version: '1.4.1',
    changes: [
      'Retake (T): type [ or press Tags to put ElevenLabs tags such as [whispers] or [sighs] in a line, or write your own in English. They change how it is read and never go into the script or subtitles.',
      'Retake pro (Shift+T): a bigger window with every tag, your own tags and saved styles, what is sent to the voice, Stability (Creative, Natural, Robust) and 1 to 5 takes at once.',
    ],
  },
  {
    version: '1.4.0',
    changes: [
      'Dhvani 1.4: the same app as 1.3.101 (Undo back to the AI translation, and the whole script in one passage in the Word file), under the new version number.',
    ],
  },
  {
    version: '1.3.101',
    changes: [
      'Undo in Review now goes all the way back to the AI translation, one edit at a time, even while you type in a line (Ctrl+Z; Ctrl+Shift+Z to redo). Back to the AI translation puts every line back at once, and that can be undone too.',
      'The Word file now has the whole script in one passage by default (Full), each speaker under their name. Short, Medium and Long next to the Word button give shorter paragraphs.',
    ],
  },
  {
    version: '1.3.100',
    changes: [
      'Save the script as a Word file: each passage as a paragraph in a table, the original on the left and the dub on the right. Use the Word button in Script view, or Word in the Dub step\'s script menu.',
      'When a window can\'t write to the file you pick, saving now downloads it instead of leaving an empty file.',
    ],
  },
  {
    version: '1.3.99',
    changes: [
      'Lines in Edit timing now move freely, as in REAPER: drag one anywhere, over other lines too. Where two lines play together the lane shows red, and nothing is cut. Drag to the edge to scroll, and press Esc to put it back.',
      'The player under the timeline shows the original line above the dub line, in full, without the timing numbers.',
    ],
  },
  {
    version: '1.3.98',
    changes: [
      'A retake used in Edit timing now shows its own waveform at its own length right away, with no trim needed. A longer take plays to its end and shows as an overlap on the next line.',
    ],
  },
  {
    version: '1.3.97',
    changes: [
      'Suggest wording is faster: each wording\'s meaning check and its English ("Says:") now come from one request instead of two.',
    ],
  },
  {
    version: '1.3.96',
    changes: [
      'New Split at pauses (D) in Edit timing: cuts the picked lines in the middle of every pause, as REAPER\'s Dynamic split, and nothing moves. It shares one panel with Tighten silences (Q).',
      'The panel can keep or remove the silence, and Close up now has Off, which takes the silence out but leaves every piece where it was.',
    ],
  },
  {
    version: '1.3.95',
    changes: [
      'The Dub page is simpler: one slim bar shows how the sync went, and a single zoomable player with track lanes, line clips and a scroll bar replaces the second timeline. The line list has tabs: Worth a listen, Too long, End early, Hand edits, Every line.',
      'A translated project can now be re-translated fast: Fast re-translate in Review and in the Translation style window translates without the meaning, length and term checks.',
      'Shorter and longer wording suggestions now come two at a time instead of three.',
    ],
  },
  {
    version: '1.3.94',
    changes: [
      'New Fast translate button above Translate: it only translates, skipping the meaning, length and key-term checks, and sends three batches at once, so a long transcript is ready much sooner.',
    ],
  },
  {
    version: '1.3.93',
    changes: [
      'Matching a long script by meaning no longer leaves a whole paragraph in one cue with the cues after it empty: the paragraph is spread over the cues it says, using only your words.',
      'Every cue left empty now says why (Not in script, Script ended, Not spread, Zero length), and a script file opens cue for cue only when its English matches this transcript.',
    ],
  },
  {
    version: '1.3.92',
    changes: [
      'The transcript can be exported before translating: Dhvani JSON to carry on later (open it with Import project and pick the audio), paragraph text, or one subtitle per segment.',
      'Edit segments on the transcript splits and merges segments before you translate. Click the waveform and press S to split at the playhead.',
      'Clicking the player no longer scrolls it off the screen.',
    ],
  },
  {
    version: '1.3.91',
    changes: [
      'Translation with a slower model no longer fails with "524: A timeout occurred": the answer now arrives as it is written, and a batch that still runs out of time is sent again in smaller pieces.',
    ],
  },
  {
    version: '1.3.90',
    changes: [
      'The synced dub can be saved as MP3 too: Synced dub now has an MP3 button beside WAV (320 kbps). Before, it always saved as WAV, even with MP3 picked under Audio quality.',
    ],
  },
  {
    version: '1.3.89',
    changes: [
      'Every project in See all projects now has an Export button, so projects older than the newest eight can be saved as a .dhvani file too.',
    ],
  },
  {
    version: '1.3.88',
    changes: [
      'Translate no longer sits at 50% the whole time on a short file: it says when it is translating and when it is checking meaning and length.',
      'The long upload message under Transcribe is gone.',
    ],
  },
  {
    version: '1.3.87',
    changes: [
      'Export a project as one .dhvani file, with its video, script, dub, takes and timing edits, from the Projects window. Import project opens it again later or on another computer, and you carry on dubbing from there.',
    ],
  },
  {
    version: '1.3.86',
    changes: [
      'Changing the voice line by line on a long dub no longer stops part way with "Too many requests to the local Dhvani backend".',
      'Timelines play like DaVinci Resolve: the waveform holds still and the playhead walks across it, then the next page starts where the last one ended.',
    ],
  },
  {
    version: '1.3.85',
    changes: [
      'After the voice changer replaces the whole dub, Undo voice change beside Edit timing brings back the dub from before, with your timing edits, so you can edit its timing again.',
    ],
  },
  {
    version: '1.3.84',
    changes: [
      'The hint beside the Edit timing tools stays on one line and only says what a drag does where you point, so the timeline no longer jumps up and down. Shortcuts has the whole guide.',
      'The Sadhguru 3-Step translation style is gone: it left many lines untranslated. Sadhguru is the style to use, and a project that was on 3-Step moves to it.',
    ],
  },
  {
    version: '1.3.83',
    changes: [
      'Matching a pasted script by meaning is about three times faster than in 1.3.82, and it still keeps your lines.',
    ],
  },
  {
    version: '1.3.82',
    changes: [
      'A pasted script keeps its lines. By meaning matches whole lines to the cues and cuts a line only where it runs over several cues, so words no longer drift into the wrong cues.',
      'Paste as many lines as cues and each line goes to its cue. One line too many or too few only moves the cues next to it, and those are marked to check.',
    ],
  },
  {
    version: '1.3.81',
    changes: [
      'Edit timing gives the lanes more room: the picked line’s start, speed, gain and fades sit in one row above them. Scroll over a value or press the up and down keys to change it, and double-click its name to set it back.',
      'Right-click a line for everything it can do, or double-click it to set its start, speed, gain and fades in a box over it. History is now a menu beside Undo and Redo, and Shortcuts lists every key.',
    ],
  },
  {
    version: '1.3.80',
    changes: [
      'Check for updates is now in the Tools and settings list, under App, with the version you have and whether a newer one is out. The foot of the window shows only the keys: arrows to move, Enter to open, Esc to close.',
    ],
  },
  {
    version: '1.3.79',
    changes: [
      'The Script view in Review can show each passage as a paragraph, to read along while it plays. The line being heard is lit in light amber, and clicking a line plays from it. Switch back to Lines to edit.',
      'Translations no longer leave numbers like "100%" in digits; they come back written the way they are said, so line lengths are measured right.',
    ],
  },
  {
    version: '1.3.78',
    changes: [
      'Buttons and windows across the app now show the plain arrow pointer instead of a hand.',
      'In Edit timing, End jumps to the end as Home jumps to the start, and Shift + Z shows the whole track, then goes back to your zoom when pressed again. They work wherever you last clicked.',
    ],
  },
  {
    version: '1.3.77',
    changes: [
      'Zoomed in, the timelines now move smoothly under the playhead while playing, instead of jumping a page at a time. Play follows the playhead again after you scroll away.',
      'Click the times above a timeline to put the playhead there, or drag along them to scrub. Lines show the plain arrow pointer instead of a hand.',
    ],
  },
  {
    version: '1.3.76',
    changes: [
      "When your own gateway's Google key stops working, API settings now says your key is fine, shows where it broke, and lets you pick another model or copy a note for the gateway admin.",
      'Retakes voice two takes. Suggest wording makes a line shorter when it runs past its time, fuller when it ends too early, and says which. Three dots typed between words become a pause.',
      "Clear takes empties a line's takes, keeping Sync's own and the one in the dub.",
    ],
  },
  {
    version: '1.3.75',
    changes: [
      'New default translation style, Sadhguru: each sentence is translated by its meaning, the way a native speaker would say it, never word for word, and split over the lines by their time.',
      'After translating, every line is checked: lines too long for their time are reworded, and a word that went missing or changed meaning is put back. A Natural Spoken style does the same for any speaker.',
      'The translation styles are now Sadhguru, Sadhguru 3-Step, Natural Spoken and Custom. A project on a removed style moves to Sadhguru.',
    ],
  },
  {
    version: '1.3.74',
    changes: [
      'Errors now open in one window that says what went wrong in plain words, what the server said, and what to do next, with Try again where it helps.',
      'A server error page no longer shows up as a wall of code.',
    ],
  },
  {
    version: '1.3.73',
    changes: [
      'Work on another project while one dubs: pressing Dub there puts it in line, and it starts on its own when the first one finishes. Each project shows only its own progress and errors.',
      'Transcribing or translating one project no longer stops or locks another.',
      'Urdu is no longer in the language lists.',
    ],
  },
  {
    version: '1.3.72',
    changes: [
      'Export subtitles no longer gets stuck on timing: it shows the seconds as it works, gives up after 90 s, and Retry starts it fresh, so no restart is needed.',
      'Only the subtitle list scrolls now; the settings and the video stay in place.',
    ],
  },
  {
    version: '1.3.71',
    changes: [
      'Voice changer: Replace the dub now works line by line, so every line keeps its place and your Edit timing edits. Each speaker can get their own voice.',
      'When a translation misses a few lines, the notice now has a button that translates just those lines, leaving every other line and the dub as they are.',
    ],
  },
  {
    version: '1.3.70',
    changes: [
      'Shorter wording suggestions are measured in syllables, so they really fit, and Suggest 3 in the Sync report offers three at once, best fit first.',
      'Chunk sync closes up pauses the original never made, even inside a line, and Close up in Edit timing works on picked lines or on all lines.',
      'Pause detection and cue starts catch soft sounds (a quiet "s" or "h") better, with an Advanced gate section in the pause settings.',
    ],
  },
  {
    version: '1.3.69',
    changes: [
      'A dub that stops part way (Dhvani closed, crashed, or a request failed) now picks up where it left off: Resume dub voices only the lines it never got, so you do not pay for the rest twice.',
      'If a project cannot be saved to this computer, a notice now says so, with Save again, instead of losing the latest changes silently.',
      'New Audio quality setting on the Dub step: WAV 48 kHz by default, or MP3 192 / 128. If your ElevenLabs plan refuses a format, the next one down is used and a note says why.',
    ],
  },
  {
    version: '1.3.68',
    changes: [
      'The Dub step no longer freezes for several seconds when it opens or when you zoom the Rythmo view on a long script.',
      'Editing timing stays light on memory: renders you have already replaced are no longer kept, and dragging lines is smoother with many lines on screen.',
      'New translation style, Sadhguru 3-Step (Full Meaning): long lines are shortened by word choice and by rewording neighbouring lines together, not by cutting detail.',
    ],
  },
  {
    version: '1.3.67',
    changes: [
      'When ElevenLabs splits one person into two speakers, Review now notices: it compares the voices and offers to merge speakers that sound alike and never talk over each other, with Hear first.',
      'Cues that sound like another speaker than their label are flagged, with Relabel by voice to fix them all. Tick cues (Shift-click for a range) and set them to one speaker in one go.',
      'In the Script view each passage has its own play button and stops at its end, and a white bar glides along the playing line in the original and the dub.',
    ],
  },
  {
    version: '1.3.66',
    changes: [
      'Editing a long dub no longer runs Dhvani out of memory: edits render one at a time, and renders you have already replaced are skipped. This fixes "Could not reach the local Dhvani backend" after many quick edits.',
    ],
  },
  {
    version: '1.3.65',
    changes: [
      'The review video now floats over the Dub page, also while you edit timing: drag it by its title, resize it from any edge or corner, and it settles into a corner when you drop it near one. Reels and wide videos both fit, with black bars.',
      'The floating video has its own play, line jumps and Listen to. The ✕ hides it, and Show video in the player brings it back.',
    ],
  },
  {
    version: '1.3.64',
    changes: [
      'Watch your video while you review the dub: Add video in the Dub player shows a silent video that follows playback. It is not saved with the project or used in the render.',
      'Your projects and Balance now open in the middle of the screen, like Tools and settings. Click outside or press Esc to close them.',
    ],
  },
  {
    version: '1.3.63',
    changes: [
      'Sync voices no line again on its own: Pick the best of 3 takes and Read it faster start off. Turn either to Ask or Auto under When a line still runs long.',
      'Picking a preset no longer turns wording suggestions on. They stay off until you turn them on.',
    ],
  },
  {
    version: '1.3.62',
    changes: [
      'Phonetic typing works in the Script view too: type Roman letters and get the script as you go, pick another spelling with 1 to 5, or press Esc to keep a word in English. Ctrl G turns it on or off.',
      'The mini player comes up as soon as the play button starts to scroll out of sight, and Esc in a Script cell now really undoes your changes.',
    ],
  },
  {
    version: '1.3.61',
    changes: [
      'Review has a Script view: each passage is one row, the original beside the dub text, which you edit like a table cell, one line per cue. It replaces the Document view.',
      'Sync presets now go by how long the dub runs against the original, and what is on screen. After a sync, Dub suggests the preset that suits the dub.',
      'A line that is still too long can get the best of 3 takes or a calm, faster read. Review lets you compare old and new, or Sync uses the new one at once.',
    ],
  },
  {
    version: '1.3.60',
    changes: [
      'The script follows the synced dub: a line you remove or mute in Edit timing is left out, and each line keeps its time in the dub. Choose Full script to keep every line.',
      'In Export subtitles, press Edit subtitles to change the words or times of any subtitle by hand, or remove one. Your edits are kept, and the subtitles also save as a script.',
      'In Edit timing, press Shift M to put a marker with a note at the playhead, for a spot to check again. Markers never change the dub.',
    ],
  },
  {
    version: '1.3.59',
    changes: [
      'Tools and settings opens in the middle of the screen: point at any tool or setting to see what it is set to now, then open it. Search it, use the arrow keys, or press Ctrl K from anywhere.',
      'Sync settings fills the screen with every section in view, a search, a small picture of what each setting does, and a reset for each setting. It also opens from Tools and settings on any step.',
    ],
  },
  {
    version: '1.3.58',
    changes: [
      'Sync now places each line in chunks, split where the voice goes quiet, and puts every chunk on the original\'s words. Pauses shrink between words first and at sentence ends last, and no word is ever cut.',
      'A line that is still too long is voiced again a little faster, up to 1.15×. Eleven v3 and v4 voices ignore speed, so Review says to shorten those lines instead.',
      'In Edit timing, pick lines and press Q to take out long silences: see in red what will be cut, listen, then apply or undo.',
    ],
  },
  {
    version: '1.3.57',
    changes: ['Dhvani now notices on its own when the window freezes and notes in its log what it was busy with, so the freeze can be found and fixed.'],
  },
  {
    version: '1.3.56',
    changes: [
      'A new Sadhguru translation style keeps every thought, its pauses and its spoken length, in every language.',
      'If the window stops responding, Dhvani now notes in its log what it was busy with, so a freeze can be traced and fixed.',
    ],
  },
  {
    version: '1.3.55',
    changes: [
      'Review reads in passages. Cues and Document break the script wherever the original speaker pauses (0.8, 1.2 or 2 seconds), and each passage shows how many lines are too fast, tight or end early.',
      'Document marks lines that need work right in the text, with the speed or the gap beside them, and can save the dub script as a .txt file.',
      'Review now has three views: Cues, Document and QA. Cards, Spotlight and Script are gone, because Cues and Document do everything they did.',
    ],
  },
  {
    version: '1.3.54',
    changes: [
      'In Edit timing you can drag a line past the lines next to it and drop it into any empty gap it fits. The gap shows green when it fits and red when it is too small.',
    ],
  },
  {
    version: '1.3.53',
    changes: [
      'Retaking a line is easier. In Edit timing, pick a line and press T: its takes open in a window you can drag anywhere, and clicking the timeline does not close it.',
      'Use a take and it goes straight into the timeline. Pick another line while the window is open and it follows.',
    ],
  },
  {
    version: '1.3.52',
    changes: [
      'Edit timing now shows every line as a solid coloured clip with a clean, sharp waveform, in the original and in the dub.',
      'The players are back to the familiar dense bars, and they hold still while you scroll.',
    ],
  },
  {
    version: '1.3.51',
    changes: [
      'Sharper waveforms. Each bar now shows how loud the voice really is as a solid core inside its peak, and the bars hold still while you scroll the timeline.',
    ],
  },
  {
    version: '1.3.50',
    changes: [
      'Pasting a script into Custom Script no longer starts matching on its own. Paste, choose how to split it, then press the button to match it to the English.',
    ],
  },
  {
    version: '1.3.49',
    changes: [
      'Dhvani now starts even when another program on the computer is already using its usual connection port. It quietly picks a free one, and your saved projects and settings stay as they were.',
    ],
  },
  {
    version: '1.3.48',
    changes: [
      'Dhvani now always uses its dark look. The Theme option has been removed from the menu.',
    ],
  },
  {
    version: '1.3.47',
    changes: [
      'Sync now pauses only where the original speaker pauses. A pause the voice adds where the speaker talked straight on is cut down to a short gap, so the dub no longer runs longer than the original. Turn it off in Sync settings → Pauses inside a line. Sync again to apply it to an existing dub.',
      'Review and the Dub step point out commas and full stops in a line where the original speaker doesn’t pause, since the voice tends to stop there.',
    ],
  },
  {
    version: '1.3.46',
    changes: [
      'Continue to dub on the Review page now stays at the bottom of the window, so you can always see it without scrolling down.',
    ],
  },
  {
    version: '1.3.45',
    changes: [
      'Sync settings open in a window of their own from the Dub step, with every setting in sections you can jump between. The Dub step keeps a short summary of what the sync will use, so the dub, subtitles and files fit without scrolling.',
    ],
  },
  {
    version: '1.3.44',
    changes: [
      'Click a line in Edit timing to edit its words and retake it right there. Suggest wording offers new wordings with pauses placed where the meaning wants them, sized to the line’s time, and you see and can change every pause.',
      'Locked lines can be retaken without unlocking them, and they stay locked. Lines too long or short in the Dub step’s estimate get their suggestions and your own edit right there, without going to Review.',
    ],
  },
  {
    version: '1.3.43',
    changes: [
      'Long dubs no longer stop with “Too many requests to the local Dhvani backend”. Checking a dub’s progress no longer counts toward that limit, so an hour-long video dubs through.',
    ],
  },
  {
    version: '1.3.42',
    changes: [
      'If another program is using the port Dhvani needs, Dhvani now says which program it is and can close it for you, instead of waiting 30 seconds and failing. A Dhvani engine left running from before is closed on its own.',
    ],
  },
  {
    version: '1.3.41',
    changes: [
      'With several speakers, Edit timing gives each speaker their own lane, with their voice and speed, a level for the dub, and mute and solo for listening. Speakers’ lines can overlap, as in the original.',
      'Each speaker’s own voice is measured too, and translation and Review size each line for the voice that says it. You can pick each speaker’s voice on Source & voice, before translating.',
    ],
  },
  {
    version: '1.3.40',
    changes: [
      'When you pick a voice, it reads a short sample once to measure how fast it speaks in your dub language. Review’s line fit and syllable hints use that speed before the first sync, and translation can size each line for the voice (a checkbox turns this off).',
      'The language list is shorter: Bodo, Dogri, Kashmiri, Konkani, Maithili, Manipuri, Sanskrit, Santali, Sindhi and Urdu are no longer offered.',
    ],
  },
  {
    version: '1.3.39',
    changes: [
      'Review shows each line’s syllables next to its characters, and the dub line says how many syllables to take out to fit its time, or how many more it has room for. It updates as you type.',
    ],
  },
  {
    version: '1.3.38',
    changes: [
      'When a translated script is matched to the lines by meaning, a sentence’s last word or two (like “है।”) now stays on the line it ends instead of starting the next one. Line timings don’t change.',
    ],
  },
  {
    version: '1.3.37',
    changes: [
      'Sync settings are kept with each project and can be saved as named presets. Strict timing and Protect long pauses never fail a sync: a line that can’t meet its limit is placed as early as it can go and flagged.',
      'Breaths can be softened instead of removed, and an optional check measures each line’s spoken words against the original’s timing. The check never changes the dub.',
      'Locked lines stay where you put them unless the lines before need the room; then they move only that far and are flagged. A locked line can be retaken.',
    ],
  },
  {
    version: '1.3.36',
    changes: [
      'Retake a synced line instantly: hear three new takes, compare their timing and choose which one goes in the dub. Return to another take while working on the same sync.',
      'In Edit timing, Select range picks words directly from the dub waveform using forced alignment. Retake the whole line or only the selected phrase.',
      'Choose Same, A bit faster, A bit slower, Calmer or More energy. Retake buttons show estimated character costs; locked or changed lines are protected.',
    ],
  },
  {
    version: '1.3.35',
    changes: [
      'Sync has one Export subtitles section, with the .srt download inside it.',
      'Voice Settings shows when a long dub’s stability was steadied, and a new Auto-tune stability switch turns that off.',
      'The text-to-speech studio uses the dub’s voice settings by default (Same as the dub).',
      'A dub rebuilt from its decoded copy is now the same audio, bit for bit. Review plays the original.',
    ],
  },
  {
    version: '1.3.34',
    changes: [
      'Subtitles are cut where each phrase ends and appear exactly when the words start. Subtitles for the dub are timed to the dub’s own words.',
      'Retake several lines of a synced dub at once, from the Sync report.',
      'Expression has a new Off setting, now the default, and Neutral, Natural and Expressive also work with Cartesia Sonic 3 voices.',
    ],
  },
  {
    version: '1.3.33',
    changes: [
      'Edit timing: pick several lines (Ctrl + A for the whole dub) and set one Speed for all of them. The voice keeps its pitch, and each line still starts where it did.',
    ],
  },
  {
    version: '1.3.32',
    changes: [
      'Dub has a new Expression setting: Neutral (calm and steady in the speaker’s own voice, the new default), Natural (follows how the original speaker spoke) or Expressive (adds emotion from the script).',
      'Natural no longer adds dramatic pauses or playful, emphatic tags.',
    ],
  },
  {
    version: '1.3.31',
    changes: [
      'Ask for a line’s wordings as often as you like: after you use one, Suggest again offers new ones, and Undo still goes back to the line as it was. Each suggestion shows what it says in English.',
      'A line that would lose more than a third of its words to fit is no longer shortened for you: give it more time, or join it with the line beside it.',
      'Retake voices the line three times and keeps the take that fits best. Suggestions also follow the wordings you chose before in the project.',
    ],
  },
  {
    version: '1.3.30',
    changes: [
      'After Sync, Show all lines lists every line with Listen and Retake, so you can retake any line, not only the flagged ones.',
      'Splitting a line in Review now counts as one changed line, not two.',
    ],
  },
  {
    version: '1.3.29',
    changes: [
      'In Review, any line can get other wordings: hover a line that fits and click Suggest other wordings. Suggestions keep names, numbers and glossary terms exactly, and read the lines around them.',
      'Export subtitles has a player: play the original, the dub or the synced dub and watch each subtitle as it is said; click one to play from there.',
      'Splitting, joining or moving a cut in Review now marks those lines for Sync again; a retaken line keeps its new take after a restart.',
    ],
  },
  {
    version: '1.3.28',
    changes: [
      'Dub and Sync are now one step: Dub voices your script and syncs it to the original in one go.',
      'Fill a gap in the dub with the original voice: in Edit timing, drag across the Original lane, then drag it down onto the dub (or Ctrl + C, Ctrl + V at the playhead).',
      'Scrolling up or down over Edit timing moves the timeline when zoomed in.',
    ],
  },
  {
    version: '1.3.27',
    changes: [
      'Edit timing plays your edits live: move, trim, fade or turn a line up while it plays and you hear it at once, without the player stopping.',
      'Pick several lines with Ctrl + click, a drag across empty lane or Ctrl + A, then move them, or set gain, fades and mute, all together.',
    ],
  },
  {
    version: '1.3.26',
    changes: ['The video panel in Sync is removed; the Sync player is back to the original and the dub.'],
  },
  {
    version: '1.3.24',
    changes: [
      'Sync now cuts each line out of your Final dub, so the synced dub sounds exactly like the dub; only lines you changed are voiced again.',
      'Lines Sync does voice again keep Enhance emotion and Match source audio.',
    ],
  },
  {
    version: '1.3.23',
    changes: ['Match source audio, under Enhance emotion: the dub is tagged from how the original speaker actually spoke, with no added drama.'],
  },
  {
    version: '1.3.22',
    changes: ['Match the original pace is gone from Sync settings: Eleven v3 and v4 pace themselves, so it never changed a line.'],
  },
  {
    version: '1.3.21',
    changes: [
      'The status pill now reads Online; click it to see what ElevenLabs, Cartesia and your LLM gateway have left.',
      'The voice list opens full instead of filling in after a few seconds.',
    ],
  },
  {
    version: '1.3.20',
    changes: ['Fit to this video in Sync settings: measures the original’s pauses and suggests the gaps, nothing changes until you apply.'],
  },
  {
    version: '1.3.19',
    changes: [
      'What’s New in the Help menu: every version’s changes, inside the app.',
      'Updates never open a web page; portable copies download the new version inside the app.',
    ],
  },
  {
    version: '1.3.18',
    changes: [
      'Phonetic typing and copy in the Document view.',
      'Sync can match the original speaker’s pace (off by default, in Sync settings).',
      'A quieter Review panel.',
    ],
  },
  { version: '1.3.17', changes: ['Even out loudness is now on by default.'] },
  { version: '1.3.16', changes: ['Drag a cut on the Review waveform to move it.'] },
  { version: '1.3.15', changes: ['Split and join cues by hand on the Review step.'] },
  { version: '1.3.14', changes: ['Timeline scrollbar sits under the lanes.', 'About Dhvani in the app’s colours.'] },
  { version: '1.3.13', changes: ['One Export subtitles button on Sync; it remembers language and timing.'] },
  { version: '1.3.12', changes: ['Take a script to another computer; each line goes back to its time.'] },
  { version: '1.3.11', changes: ['An Expert estimate in the Sync preview, beside the Quick one.'] },
  { version: '1.3.10', changes: ['Three suggested wordings for a line, read in context.'] },
  { version: '1.3.9', changes: ['Shows the dub’s real drift.', 'Each track has its own listening level.'] },
  { version: '1.3.8', changes: ['A clearer update window.'] },
  { version: '1.3.7', changes: ['Breaths are removed from synced dubs.'] },
  { version: '1.3.6', changes: ['Lines the voice cuts off mid-word are retaken.', 'Sentences stay whole in Sync.'] },
  { version: '1.3.5', changes: ['A loading screen while Dhvani starts.'] },
  { version: '1.3.4', changes: ['About Dhvani in the Help menu.'] },
  { version: '1.3.3', changes: ['Update window matches the app; no stray console window.'] },
  { version: '1.3.2', changes: ['Translation starts on Natural Conversational.', 'A simpler script popup.'] },
  { version: '1.3.1', changes: ['An “Updating Dhvani” window while an update installs.'] },
  { version: '1.3.0', changes: ['Edit timing.', 'Type the transcript by hand, or cancel transcription.', 'Step locks.'] },
  { version: '1.2.0', changes: ['Every dub is kept as a project until you delete it.'] },
  { version: '1.1.4', changes: ['Start-error dots are coloured by line.'] },
  { version: '1.1.3', changes: ['The Sync player is coloured by line.'] },
  { version: '1.1.2', changes: ['Each line has one colour; waveforms are drawn over the line bars.'] },
  { version: '1.1.1', changes: ['Sync timelines open on the whole track, with zoom for detail.'] },
  { version: '1.1.0', changes: ['Multi-speaker dubbing.', 'The synced dub is kept as its own file.'] },
  { version: '1.0.8', changes: ['Play the picked track from the Sync players.'] },
  { version: '1.0.7', changes: ['Progress while an update installs, and faster installs.'] },
  { version: '1.0.6', changes: ['Natural sync keeps some of the pause after a long line.'] },
  { version: '1.0.5', changes: ['Playheads stay on the audio.', 'Shows how synced lines landed.'] },
  { version: '1.0.4', changes: ['Sync suggestions start off.', 'Each new version is announced once.'] },
  { version: '1.0.3', changes: ['Light mode panels fixed.', 'Shorter or fuller wording always comes back when asked.'] },
  { version: '1.0.2', changes: ['Suggest shorter and fuller lines on the Review step.'] },
  { version: '1.0.1', changes: ['Works through office proxies and certificates.', 'Synced lines get room to breathe.'] },
];
