# DATAMOSHME

DATAMOSHME simulates datamoshing in real time in your browser. As a subject moves, it can drag pieces of the background along with it. JavaScript creates those smears by tracking motion in the original footage and applying it to an increasingly distorted copy. The source file stays untouched.

Drop in a video or use your webcam. Uploaded clips loop automatically. Try **Vertical Split** to see the effect on the left and the original on the right. Pause on a frame and drag **Intensity** from 0% to 100% to see how much of the distortion comes through.

## Two-clip transitions

Open [Transition](html/datamoshtransition.html) and load clips A and B. The green section marks the effect on both sides of the cut. **Duration** sets how long the effect lasts in B. It builds up in A for half that time, capped at half of A’s length. By default that’s 0.75 seconds in A and 1.5 seconds in B, if both clips are long enough. The full sequence lasts as long as both clips combined.

[transition-buffer.js](js/transition-buffer.js) adapts the VP8 decoder loop in [datamoshalg.txt](datamoshalg.txt). It starts with a clean keyframe from A and repeats A’s motion updates to distort the final frames. Click **Cut** to inspect the result. At the cut, the encoder starts a new sequence with B, but the decoder skips B’s keyframe. That keeps A’s distorted image in memory so B’s motion can keep moving its textures.

At 100% **Motion strength**, the decoder applies each delta twice and displays one result per video frame. **Decay** controls how long the distortion stays visible before clean B takes over. Set **Intensity** to zero for a hard cut. The transition requires a browser with VP8 WebCodecs support on localhost or HTTPS.

Export records the full sequence as a silent WebM at A's dimensions. Keep the tab visible during real-time recording. If frames drop, lower the render scale or FPS cap.

## How the JavaScript builds a frame

The app uses HTML, CSS, vanilla JavaScript modules, and the Canvas 2D API. All video processing runs locally, with no frontend framework or build step.

### 1. Follow the video clock

[datamosh.js](js/datamosh.js) feeds a local file URL or a webcam stream from `getUserMedia()` into a hidden `<video>` element. `scheduleFrame()` uses `requestVideoFrameCallback()` when available and falls back to `requestAnimationFrame()`. The render loop checks the video's timestamp against the selected FPS cap. At 10 FPS, it processes roughly one frame every 100 milliseconds while playback continues at normal speed.

### 2. Find movement and carry pixels forward

[motion-buffer.js](js/motion-buffer.js) does the motion estimation. On each update, it creates a small brightness map, at most 256 pixels on its longest side, and divides it into 8×8 blocks. For each block, `matchBlock()` compares 16 sample points against nearby blocks in the previous map. It searches in steps of 4, 2, then 1 pixel, favoring shorter moves when matches look similar.

Imagine a hand moving four pixels to the right on that map. The matcher finds the hand four pixels to the left in the previous frame. The renderer copies that region from the previous **distorted** canvas into the hand's new position. Any texture already stuck to the hand moves with it.

Two canvases swap roles after each update, so every block reads from the same previous image. **Reset Keyframe** clears that history and starts fresh from the video.

### 3. Control how long trails last

The renderer blends fresh footage into the motion buffer using `1 - Math.exp(-elapsedSeconds / decaySeconds)`. A longer decay preserves old pixels longer. **Intensity** separately controls how strongly the finished buffer blends into the preview.

| Preset | Intensity | Decay | Blend | Render scale | FPS cap |
| --- | ---: | ---: | --- | ---: | ---: |
| Default | 35% | 0.45 s | Normal | 30% | 30 |
| Heavy | 85% | 1.8 s | Normal | 30% | 24 |
| Trails | 55% | 0.8 s | Difference | 50% | 30 |

**Trails** highlights differences between the current video and the motion buffer. Matching colors turn dark, making moving edges stand out.

### 4. Edit and record the result

`applyEditorAdjustments()` reads pixel data for brightness, contrast, and highlights. **B/W Grit** converts the image to high-contrast grayscale with animated noise. Sharpening compares each pixel with its four neighbors to emphasize edges.

`stageCanvas.captureStream()` sends the final preview, including any split view, to `MediaRecorder`. When recording stops, JavaScript combines the chunks into a downloadable WebM. [video-volume.js](js/video-volume.js) controls playback audio separately, so recordings are silent.

## Title animation

[intro.js](js/intro.js) plays a three-second animation on the first visit in a tab and on refresh. The monster swallows a video file, leaps into the air, and lands in larger pixels above the DATAMOSHME wordmark. Click or press Escape to skip. Returning from Transition opens the editor directly.

## Run locally

Run `python3 -m http.server 8000` from the project root and open [localhost:8000](http://localhost:8000).
