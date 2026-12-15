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

### Phase 1: frames out
A page where you choose videos and see their frames in a contact sheet with the scene cuts marked. Print how long it took.

**Checkpoint:** five 30-second clips → frames in under 20 s on this laptop. Note which formats fail. iPhone HEVC `.mov` may not decode in every browser on Windows; if so, say so on the page.

### Phase 2: pick the moments
CLIP scores + diversity + sharpness → 10–15 frames across all the clips, in the order they were filmed (file dates, then time within the clip).

**Checkpoint:** look at the picks next to all the frames. Would you have picked roughly these?

### Phase 3: a story from them, no integration
Simplest first: "Download frames" saves the picks as JPEGs named in time order. Drop them into archive-stories and it makes the story. Zero shared code needed.

**Checkpoint:** an end-to-end story from five videos, with two pages and one download in between.

### Phase 4: transcript
On-device Whisper; show the transcript with times. Use quotes as captions on the frames they belong to. Captions only quote what was actually said.

**Checkpoint:** a clip with speech gets a correct quoted caption on a frame from that moment.

### Phase 5: live slides and one page
Bring the archive-stories player in (copy `index.html`'s player and layouts) so it is one page, and let a slide play a short muted loop from the source video. For the reel, use the clip's own audio, or archive-stories' music.

**Checkpoint:** a story with at least one moving slide, recorded to MP4.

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
