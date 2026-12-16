# Video Stories

**Drop in three to five phone videos and get one story (Instagram-style slides) or a short reel, made in the browser.**

A sister project of [archive-stories](../archive-stories), which does this for photos. A video is a stack of frames, so the same parts apply: pick the good moments, edit them, and lay them out. Videos add two things photos don't have: motion, and sound with speech in it.

The idea came up at a demo: people liked the story slides best, and asked whether a few videos could become one story in the same way.

## How it should work

1. **Frames out, in the browser.** For each video, seek a `<video>` element and draw it to a canvas at about 1 frame per second. If that is too slow, use WebCodecs (`VideoDecoder`) with an MP4 demuxer (mp4box.js). Also note where scenes cut, from big jumps between consecutive frames.
2. **Pick moments.** Use the same on-device CLIP as archive-stories: score each frame for "worth showing", drop near-duplicates, prefer sharp frames (low motion blur) and frames just after a scene cut.
3. **Listen.** Transcribe the audio on device with Whisper in transformers.js (`whisper-tiny` or `whisper-base`, which archive-stories' `vendor/transformers/` can already run). Use it to find where people talk, and quote real words as captions.
4. **Lay out.** Output frames + a story plan in the archive-stories format. Later, slides can hold a 2–3 s live loop instead of a still. That is the real gain over photos.

Nothing has to go to an AI service. If a model is wanted to write the story, send only small frame thumbnails and the transcript (the same rule as archive-stories).

## What to reuse from archive-stories
- `ml/`, `vendor/transformers/`: CLIP (image scores, scene tags) and the transformers.js runtime for Whisper.
- The story plan format and layouts (`L` in `index.html`). `filmstrip`, `stack2` and `grid4` suit frames from one clip.
- `reel/`: the reel engine (music, film, recorder) if the output is a reel.

Copy what you need; don't edit archive-stories from here.

## Phases

### Phase 0: sample videos
Find 5–10 freely licensed short videos: NASA (public domain) and Wikimedia Commons have phone-like clips. Write `tools/fetch_sample.py`, which saves them with a `credits.json`. Keep the videos out of git (`sample/` is gitignored).

**Checkpoint:** videos on disk with credits, at least one with clear speech.

**Status (15 Dec 2026): done.** `python tools/fetch_sample.py` cuts seven 30 s windows from NASA's public-domain videos of the SpaceX Demo-2 mission (30–31 May 2020): suit-up, walkout, convoy, launch, two downlinks from inside Crew Dragon and the welcome on the space station. ffmpeg seeks over HTTP, so only the windows are downloaded (about 90 MB). Each is re-encoded like a phone records (1080p or 720p H.264, AAC, a keyframe every 2 s), dated with NASA's day, and saved with `credits.json`. The three speech clips come with NASA's own captions for the same window (`.srt`), the ground truth for Phase 4. `--formats` also writes the first clip as HEVC `.mov` (iPhone-style), HEVC `.mp4`, VP9, AV1 and Theora, to test decoding. `tools/fetch_models.py` puts the CLIP and Whisper weights in `models/` for offline local runs (the page falls back to the Hugging Face hub).

### Phase 1: frames out
A page where you choose videos and see their frames in a contact sheet with the scene cuts marked. Print how long it took.

**Checkpoint:** five 30-second clips → frames in under 20 s on this laptop. Note which formats fail. iPhone HEVC `.mov` may not decode in every browser on Windows; if so, say so on the page.

**Status (15 Dec 2026): done** (`frames.js`, `tests/check_frames.py`).
- **Speed:** five 30 s clips → 150 frames in **5.0–5.5 s**; all seven → 210 frames in 6.8–7.3 s (headless Edge, 4 videos at a time). Seeking a `<video>` is fast enough; WebCodecs is not needed. Playing muted at 16× and grabbing frames as they pass (`?mode=play`) is ~15% faster (4.5–5.2 s) but lands on less exact times, so seeking stays the default.
- **Formats** (Edge and Chrome on this laptop, headless and headed): H.264, VP9 and AV1 decode. **HEVC fails** in both, `.mov` and `.mp4`, even though Edge's `isTypeSupported` says yes. The page therefore decodes a tiny embedded HEVC clip at load, and says so when it fails, with what to do (HEVC Video Extensions, or "Most Compatible" on the iPhone). Theora `.ogv` fails too (Chromium dropped it).
- **Scene cuts:** a jump in the colour histogram between neighbouring frames (the small grey picture alone flagged a tracking shot of a moving car as six cuts). On the samples every marked cut is a real one; dark frames, fades and blank cards are marked and skipped.
- **Dates:** read from the file's own boxes (`mvhd`, or the iPhone's `com.apple.quicktime.creationdate`), else the file name, else the file's date. A creation time of exactly 00:00:00 UTC is read as "the day only" (what the samples carry, since NASA gives no hour).
- Long videos are read at most 90 frames each (sparser than 1 a second past 90 s).

### Phase 2: pick the moments
CLIP scores + diversity + sharpness → 10–15 frames across all the clips, in the order they were filmed (file dates, then time within the clip).

**Checkpoint:** look at the picks next to all the frames. Would you have picked roughly these?

**Status (15 Dec 2026): done** (`picks.js`, `ml/`, `vendor/transformers/` copied from archive-stories; `tests/check_picks.py`).
- Each frame's score: CLIP's LAION aesthetic score (z-scored over all frames) + a zero-shot "worth showing" score (`ml/prompts.json`: a good photo against blurry, dark, text on screen, a TV graphic, the floor…) + sharpness **within its shot** (motion blur; across shots it rewarded busy broadcast graphics) + a bonus for a fresh shot just after a cut + a nudge for people. Greedy choice: every video's best frame first, then the best of the rest minus a penalty for looking like a pick already made; near-duplicates (CLIP similarity > .93), frames within 1.5 s of a pick and a third frame from one shot are skipped. 10–15 picks, in filmed order, each with its reasons on the page; tap any frame to add or drop it.
- On the seven samples: 15 picks covering every clip (suit-up, walkout, convoy, liftoff, the cabin, the crew on the station), no fades, slates or picture-in-picture broadcast frames. Roughly what I would pick; the convoy gets only its aerial shot.
- **Speed:** CLIP runs single-threaded per worker (a static host cannot enable WASM threads), ~0.8 s a frame, so it runs in up to 6 workers and only looks at frames that changed since the last look in the same shot (87 of 210 frames on the samples; a still shot shares its scores). 16–27 s including ~6–10 s to load the model. Quick picks from pixel maths show first.

### Phase 3: a story from them, no integration
Simplest first: "Download frames" saves the picks as JPEGs named in time order. Drop them into archive-stories and it makes the story. Zero shared code needed.

**Checkpoint:** an end-to-end story from five videos, with two pages and one download in between.

**Status (15 Dec 2026): done** (`tests/check_handoff.py`). **Download frames (.zip)** (or **Save frames to a folder** where the browser allows it) saves each pick at full size, the sharpest frame within 0.4 s of it, as `NN_…jpg` in filmed order. When a clip's hour is known the JPEG gets an EXIF DateTimeOriginal (clip start + time in the clip, with its UTC offset) and is named `NN_VID_YYYYMMDD_HHMMSS.jpg`; when only the day is known the day goes in the name (`01_20200530_suit-up_00m18s.jpg`) and no hour is made up (Archive Stories reads dates from EXIF, then file names, and keeps the file order for frames of the same day). Checked headless: five sample videos → picks in 17 s → a 2.7 MB zip of 14 JPEGs → Archive Stories, untouched, makes a story (depth, detail, filmstrip, before/after, stack, mosaic, end card) and a reel from them, with no page errors.

### Phase 4: transcript
On-device Whisper; show the transcript with times. Use quotes as captions on the frames they belong to. Captions only quote what was actually said.

**Checkpoint:** a clip with speech gets a correct quoted caption on a frame from that moment.

**Status (15 Dec 2026): done** (`listen.js`, `ml/whisper-worker.js`, `tests/check_listen.py`).
- The sound is decoded by the browser itself at 16 kHz (`decodeAudioData` on an `OfflineAudioContext`), then Whisper (transformers.js, the same vendored runtime as CLIP) writes it down with segment times. Segments over silence ("Thank you."), bracketed noise ("[Music]") and repeats are dropped.
- **Two models, and quotes only where they agree.** Under the rocket's roar both models write confident nonsense ("got to be bottomed dog"; tiny: "Ghost-based deck"; NASA's captioner: "Go NASA, go SpaceX, Godspeed Bob and Doug"). So base and tiny transcribe in parallel workers, and a sentence is quoted only if the other model wrote at least 75% of the same words in order. The rest shows as "unsure" (dotted) in the transcript and is never quoted.
- **Captions:** a pick gets the sentence being said within 2.5 s of its moment, the words exactly as written down; a long one is cut at word boundaries (at the sentence end, or before an "and"), with "…" where it was cut. Every video with speech gets a pick inside its sure speech; frames during speech get a small bonus.
- **Checked** on four sample clips: 8 picks carry quotes, all from their own moment, e.g. dragon tour 0:27 “So I think I was requested to do a back flip.”, welcome 0:21 “About half the cabinet was at the launch.”, liftoff 0:11 “…eight seven six five four three two one zero ignition lift off of the Falcon…”. Against NASA's own live captions (which lag and drop words), 72–94% of base's words match.
- **Tiny or base?** Base, by default (README's open question): 30 s of audio takes base ~10–11 s and tiny ~5–7 s on one core, both models in parallel ~55–60 s for four clips. Tiny lost the first 17 s of the downlink and garbled the launch commentary; base got both. Indian English is not in the samples, so that part of the question stays open; the page has a tiny/base switch.

### Phase 5: live slides and one page
Bring the archive-stories player in (copy `index.html`'s player and layouts) so it is one page, and let a slide play a short muted loop from the source video. For the reel, use the clip's own audio, or archive-stories' music.

**Checkpoint:** a story with at least one moving slide, recorded to MP4.

**Status (16 Dec 2026): done** (`story.js`, `reel/` copied from archive-stories; `tests/check_story.py`).
- **One page.** Once the picks are in, the story plays in the phone. Its layouts, colour edits and crops are archive-stories' own, copied unchanged (cover, grid, film strip, stack, depth, mosaic, end card). Tap through it, hold to pause; **Remix** makes another cut; **Call it** sets the title.
- **Live slides** play the real clip inside the slide: a 2.6 s loop for a video with no speech, or, for a video with a quote, the sentence that was said, with its sound, for as long as it takes. The colour edit becomes a canvas filter, drawn every frame. On the five-sample story, 6 of 12 slides move and 4 carry what was said.
- **Watch with sound / Save video** draws the story on one 1080×1920 canvas in real time, mixes the clips' own sound with archive-stories' synthesised music (a track picked from the frames' light and colour, ducked under speech, faded at the end), and records it with `MediaRecorder`: an MP4 (H.264 + AAC) in Edge and Chrome, WebM elsewhere. Sound: the videos' own + music, own only, music only, or none.
- **Checked:** five sample videos → a 12-slide story → a 70.6 s MP4 (H.264 1080×1920, AAC). Frames pulled from the MP4 show the live slides moving; on each sound slide the recording's loudness follows its clip's (r = 0.84–1.00), starting 0.25–0.5 s into the slide (inside the 0.45 s cross-fade); no page errors.
- `story.json` (the plan in the archive-stories format, live slides as stills) goes in the frames zip too.
- **Speed, end to end:** the first story shows about 25 s after choosing five clips (frames + CLIP); the transcript and quotes arrive 60–80 s later and the story is remade with them. Recording runs in real time.

### Phase 6: clips, not slides
The ask behind the project, as it was meant: cut the good **clips** out of the videos and string them into a story, with their own sound. Instagram plays up to a minute of story, so 3–6 clips of 5–12 s each. No music, no voiceover, no slides; the real thing.

1. **Find the stretches.** Every frame already has a score (Phase 2). For each video, slide a window of 6–10 s over it and score the stretch: the mean of its frames' scores, a heavy penalty for dark or blank frames inside it, and a bonus for sure speech (Phase 4). Choose each video's best stretch first, then, if there are only one or two videos, the next best ones that don't overlap, until there are 3–6 clips and at most 60 s.
2. **Cut in the right places.** Never cut someone off: a clip with speech starts just before a sentence and ends just after one (Whisper's segment times). A scene cut a moment after the start or before the end moves the edge onto the cut, so no clip opens or closes on a flash of the shot next to it. The sound fades in and out over about 0.1 s, so the cuts don't click.
3. **Play them** back to back in the phone, with their own sound and nothing else. A landscape video sits in the middle of the vertical frame on a blurred, darkened copy of itself (the same frame, not anything generated); a portrait one fills it. Optional subtitles: only words both speech models heard, at the times they were said.
4. **Save** them as one MP4, or one MP4 per clip (each clip its own story frame). Recording runs in real time with `MediaRecorder`, as in Phase 5. Drop a clip, or nudge its start and end, before saving.

Does it need AI? Choosing *where* to cut works from pixels alone (scene cuts, sharpness, light), and speech can be avoided from loudness. Choosing the *good* stretch, and cutting between sentences, uses the same on-device models as before (CLIP and Whisper). Nothing leaves the device and nothing is generated, so the promise stays the same. With `?listen=0` it runs on frames only.

**Checkpoint:** five sample videos → 3–6 clips, no sentence cut in half, no flash of a neighbouring shot at an edge, saved as one MP4 and as separate MP4s that play with their own sound.

**Status (16 Dec 2026): built** (`cuts.js`, the "Clips, with their own sound" section of the page; `tests/check_clips.py`). First run on five samples: 5 clips, 43 s in all, saved as one MP4 (H.264 1080×1920 + AAC, 43.2 s, 50 s to record) and as five MP4s of 7.7–11.8 s each; no page errors. That run found two bad edges (one start inside a sentence, one end just after a scene cut); clips whose edges still break either rule after snapping are now skipped. **Re-check: passes**: 5 clips, 44.4 s, every edge outside the sentences and clear of scene cuts; one MP4 (44.5 s, 50 s to record) and five MP4s of 7.5–11.8 s, all H.264 1080×1920 + AAC; no page errors. The blurred background behind landscape clips is blurred while small, so it is smooth rather than blocky.
- Also from the demo: the story's default music is now the frames' own pick among the upbeat tracks (110 bpm and up); a slow piano felt dull under moving footage.

## Do
- Keep it in the browser: one `index.html`, plain JS, no bundler, no server. It must run from GitHub Pages.
- Measure speed at each phase.

## Don't
- No generated or inpainted frames. Real footage only.
- Never commit personal videos. Never invent facts or quotes.
- Don't send whole videos or audio to any service.

## Open questions
- Is seeking a `<video>` element fast enough, or is WebCodecs needed from the start?
- Whisper tiny is fast but rough on Indian English. Is base worth the extra time?
- Long videos (10 min+): sample sparsely first, then go denser around good moments?
