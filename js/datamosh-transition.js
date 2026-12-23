import { canvasContext, createTransitionBuffer } from "./transition-buffer.js";
import { downloadRecording, getRecordingMimeType } from "./recording.js";

const byId = id => document.getElementById(id);
const canvas = byId("stage-canvas");
const stage = canvas.getContext("2d", { alpha: false });
const timeline = byId("timeline");
const settings = byId("settings");
const playButton = byId("play");
const exportButton = byId("export");
const clips = [null, null];
const slots = [byId("clip-a"), byId("clip-b")];
const inputs = [byId("file-a"), byId("file-b")];
const mimeType = getRecordingMimeType();
const hasCodecs = !!(window.VideoEncoder && window.VideoDecoder && window.VideoFrame);
const canRecord = !!(canvas.captureStream && mimeType);
let rawA, rawB, effect, options;
let session;
let playing = false;
let exporting = false;
let prepared = false;
let position = 0;
let cut = 0;
let total = 0;
let pendingSeek;

function status(text, error = false) {
  byId("status").textContent = text;
  document.querySelector(".shell").dataset.state = error ? "error" : "idle";
}

function updateControls() {
  const ready = clips.every(clip => clip?.ready);
  const supported = hasCodecs || options?.intensity === 0;
  for (const control of [playButton, timeline, byId("restart"), byId("cut")]) {
    control.disabled = exporting || !ready || !supported;
  }
  byId("swap").disabled = exporting || !ready;
  for (const control of [...slots, ...inputs, ...settings.elements, byId("loop")]) {
    control.disabled = exporting;
  }
  playButton.textContent = playing && !exporting ? "Ⅱ Pause" : "▶ Play";
  exportButton.disabled = !ready || !canRecord || !supported;
  exportButton.textContent = exporting ? "Cancel export" : "Export WebM";
  byId("progress").hidden = !exporting;
  byId("empty").hidden = ready;
}

function updateTime(time) {
  position = Math.max(0, Math.min(total, time));
  timeline.value = position;
  byId("position").value = position.toFixed(2) + "s";
  if (exporting) {
    byId("progress").value = position / total;
    status(`Exporting ${Math.floor(position / total * 100)}%`);
  }
}

function readSettings() {
  const number = id => Number(byId(id).value);
  const duration = Math.min(number("duration"), clips[1]?.ready ? clips[1].video.duration : Infinity);
  for (const input of settings.querySelectorAll("input")) {
    const seconds = input.id === "duration" || input.id === "decay";
    const value = input.id === "duration" ? duration : number(input.id);
    const label = seconds ? Number(value.toFixed(3)) + "s" : value + "%";
    input.nextElementSibling.value = label;
    input.setAttribute("aria-valuetext", label);
  }
  options = {
    duration, intensity: number("intensity") / 100, strength: number("strength") / 100,
    decay: number("decay"), scale: number("scale") / 100, quality: number("quality"),
    fps: number("fps"), fit: byId("fit").value,
  };
  // Build up over half the selected duration, leaving at least half of A clean.
  const lead = options.intensity && options.strength ? Math.min(cut, duration) / 2 : 0;
  options.start = cut - lead;
  if (total) {
    const track = byId("segments");
    track.style.setProperty("--start", options.start / total * 100 + "%");
    track.style.setProperty("--cut", cut / total * 100 + "%");
    track.style.setProperty("--end", (cut + duration) / total * 100 + "%");
  }
  prepared = false;
}

function drawVideo(ctx, video, fit = options.fit) {
  const { width, height } = ctx.canvas;
  const scale = (fit === "cover" ? Math.max : Math.min)(width / video.videoWidth, height / video.videoHeight);
  const w = video.videoWidth * scale;
  const h = video.videoHeight * scale;
  ctx.fillStyle = "black";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(video, (width - w) / 2, (height - h) / 2, w, h);
}

function waitFor(video, event, signal) {
  return new Promise((resolve, reject) => {
    function finish(e) {
      video.removeEventListener(event, finish);
      video.removeEventListener("error", finish);
      signal.removeEventListener("abort", finish);
      if (signal.aborted) reject(signal.reason);
      else if (e.type === "error") reject(new Error("Cannot decode video"));
      else resolve();
    }
    video.addEventListener(event, finish);
    video.addEventListener("error", finish);
    signal.addEventListener("abort", finish);
  });
}

function release(clip) {
  if (!clip) return;
  clip.loading.abort();
  clip.video.pause();
  clip.video.removeAttribute("src");
  clip.video.load();
  URL.revokeObjectURL(clip.url);
}

function displaySlot(index) {
  const clip = clips[index];
  const slot = slots[index];
  const ctx = slot.querySelector("canvas").getContext("2d");
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  slot.classList.toggle("loaded", !!clip?.ready);
  slot.querySelector("small").textContent = clip?.ready
    ? `${clip.video.duration.toFixed(2)}s · ${clip.name}`
    : clip ? "Loading…" : "Choose or drop video";
  slot.title = clip?.name || "Choose a local video";
  if (clip?.ready) ctx.drawImage(clip.thumbnail, 0, 0);
}

function configureClips() {
  prepared = false;
  cut = total = 0;
  rawA = rawB = null;
  stage.clearRect(0, 0, canvas.width, canvas.height);
  const ready = clips.every(clip => clip?.ready);
  if (ready) {
    const a = clips[0].video;
    cut = a.duration;
    total = cut + clips[1].video.duration;
    canvas.width = a.videoWidth;
    canvas.height = a.videoHeight;
    rawA = canvasContext(canvas.width, canvas.height);
    rawB = canvasContext(canvas.width, canvas.height);
  }
  byId("segments").hidden = !ready;
  byId("dimensions").textContent = ready ? `${canvas.width} × ${canvas.height}` : "A → B";
  byId("cut").textContent = ready ? `Cut · ${cut.toFixed(2)}s` : "Jump to cut";
  byId("total").textContent = total.toFixed(2) + "s";
  timeline.max = total || 1;
  readSettings();
  updateTime(0);
  updateControls();
  if (ready) run(0);
  else status("Select clips");
}

async function loadClip(index, file) {
  if (!file || exporting) return;
  halt();
  release(clips[index]);
  const video = document.createElement("video");
  const clip = { video, name: file.name, url: URL.createObjectURL(file), loading: new AbortController() };
  clips[index] = clip;
  displaySlot(index);
  configureClips();
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = clip.url;
  try {
    await waitFor(video, "loadeddata", clip.loading.signal);
    // Chunked MediaRecorder WebMs can omit duration metadata. Let the
    // browser discover the end of the local file before taking its thumbnail.
    if (video.duration === Infinity) {
      await seek(video, 1e9, clip.loading.signal);
      await seek(video, 0, clip.loading.signal);
    }
    if (!video.videoWidth || !Number.isFinite(video.duration) || video.duration <= 0) {
      throw new Error("Choose a video with a finite duration");
    }
    const thumb = canvasContext(144, 90);
    drawVideo(thumb, video, "cover");
    clip.thumbnail = thumb.canvas;
    clip.ready = true;
    displaySlot(index);
    configureClips();
  } catch (error) {
    if (clip.loading.signal.aborted) return;
    release(clip);
    clips[index] = null;
    displaySlot(index);
    status(`Clip ${index ? "B" : "A"} · ${error.message}`, true);
  }
}

// Stay inside the last frame's presentation interval. Seeking directly to the
// duration can leave a video without an image to draw.
async function seek(video, time, signal) {
  signal.throwIfAborted();
  const target = Math.max(0, Math.min(time, video.duration - 0.000001));
  if (!video.seeking && Math.abs(video.currentTime - target) < 0.00001) return;
  video.currentTime = target;
  await waitFor(video, "seeked", signal);
  signal.throwIfAborted();
}

function releaseEffect() {
  effect?.close();
  effect = null;
}

async function renderA(time, present = true) {
  const video = clips[0].video;
  if (video.readyState >= 2) drawVideo(rawA, video);
  if (time < options.start || options.start === cut) {
    if (present) stage.drawImage(rawA.canvas, 0, 0);
    return;
  }
  effect ??= createTransitionBuffer(stage, options);
  const elapsed = time - options.start;
  await effect.advanceA(rawA.canvas, elapsed, elapsed / (cut - options.start), present);
}

async function seed(present = true) {
  if (!options.intensity) {
    stage.drawImage(rawB.canvas, 0, 0);
    return;
  }
  effect ??= createTransitionBuffer(stage, options);
  await effect.seed(rawA.canvas, rawB.canvas, present);
}

async function renderB(time, present = true) {
  drawVideo(rawB, clips[1].video);
  if (time < options.duration && options.intensity) {
    await effect.advance(rawB.canvas, time, present);
  } else {
    releaseEffect();
    stage.drawImage(rawB.canvas, 0, 0);
  }
}

// Scrubbing inside either side of the transition needs the decoder history
// from A's lead-in. Only paint the requested frame while rebuilding it.
async function prepareA(target, signal) {
  const video = clips[0].video;
  const start = Math.min(target, options.start);
  for (let i = 0; ; i++) {
    const t = Math.min(target, start + i / options.fps);
    if (t === cut) {
      // Some WebMs give the last frame less than a millisecond. Play the
      // final interval through ended to read the actual last decoded image.
      await seek(video, Math.max(0, cut - 0.075), signal);
      signal.throwIfAborted();
      await Promise.all([video.play(), waitFor(video, "ended", signal)]);
    } else {
      await seek(video, t, signal);
    }
    signal.throwIfAborted();
    await renderA(t, t === target && t < cut);
    signal.throwIfAborted();
    if (t === target) return;
  }
}

async function prepare(target, signal) {
  const b = clips[1].video;
  prepared = false;
  const elapsed = target - cut;
  if (elapsed >= options.duration || (elapsed >= 0 && !options.intensity)) {
    await seek(b, elapsed, signal);
    signal.throwIfAborted();
    await renderB(elapsed);
  } else {
    // Decode B in advance and keep its first untouched frame ready for the cut.
    await Promise.all([prepareA(Math.min(target, cut), signal), seek(b, 0, signal)]);
    signal.throwIfAborted();
    drawVideo(rawB, b);
    if (elapsed >= 0) {
      await seed(elapsed === 0);
      // The decoder needs the full delta sequence. Rebuild it in order using
      // bounded memory, including the exact requested time between FPS ticks.
      for (let i = 1; (i - 1) / options.fps < elapsed; i++) {
        const t = Math.min(elapsed, i / options.fps);
        await seek(b, t, signal);
        signal.throwIfAborted();
        await renderB(t, t === elapsed);
      }
    }
  }
  signal.throwIfAborted();
  prepared = true;
  updateTime(target);
}

async function playSegment(index, signal) {
  const video = clips[index].video;
  const offset = index ? cut : 0;
  let nextTime = position - offset + 1 / options.fps;
  let callback;
  let previousFrame;
  const useVideoClock = !!video.requestVideoFrameCallback;
  const schedule = () => {
    callback = useVideoClock ? video.requestVideoFrameCallback(draw) : requestAnimationFrame(draw);
  };
  let rendering;
  async function draw(now, metadata) {
    if (signal.aborted || video.ended) return;
    try {
      rendering = renderFrame(metadata);
      await rendering;
      if (!signal.aborted && !video.ended) schedule();
    } catch (error) {
      if (signal.aborted) return;
      halt();
      status(error.message, true);
    }
  }
  async function renderFrame(metadata) {
    const t = metadata?.mediaTime ?? video.currentTime;
    const frame = metadata?.presentedFrames ?? video.getVideoPlaybackQuality?.().totalVideoFrames;
    if (video.seeking || video.readyState < 2 || t + 0.001 < nextTime ||
        (frame !== undefined && frame === previousFrame)) return;
    previousFrame = frame;
    nextTime = (Math.floor((t + 0.001) * options.fps) + 1) / options.fps;
    if (index) await renderB(t);
    else await renderA(t);
    if (!signal.aborted) updateTime(offset + t);
  }

  status(exporting ? "Exporting" : index ? "Playing B" : "Playing A");
  schedule();
  try {
    await Promise.all([video.play(), waitFor(video, "ended", signal)]);
    await rendering;
    signal.throwIfAborted();
  } finally {
    if (useVideoClock) video.cancelVideoFrameCallback(callback);
    else cancelAnimationFrame(callback);
  }
  // Read the actual final decoded image even when the FPS cap skipped it.
  if (!index) {
    await renderA(cut, false);
    signal.throwIfAborted();
    await seed();
    signal.throwIfAborted();
    updateTime(cut);
  } else {
    releaseEffect();
    if (video.readyState >= 2) drawVideo(rawB, video);
    stage.drawImage(rawB.canvas, 0, 0);
    updateTime(total);
  }
}

function startExport(signal) {
  const stream = canvas.captureStream(options.fps);
  let recorder;
  const chunks = [];
  const releaseStream = () => stream.getTracks().forEach(track => track.stop());
  try {
    recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8_000_000 });
    recorder.ondataavailable = event => {
      if (event.data.size) chunks.push(event.data);
    };
    recorder.onerror = () => {
      if (!signal.aborted) {
        halt();
        status("Recording failed", true);
      }
    };
    recorder.onstop = () => {
      releaseStream();
      if (signal.aborted) return;
      const blob = new Blob(chunks, { type: mimeType });
      if (blob.size) downloadRecording(blob, "datamosh-transition");
      status(blob.size ? "Export saved" : "Empty recording", !blob.size);
      exporting = false;
      updateControls();
    };
    signal.addEventListener("abort", () => {
      if (recorder.state !== "inactive") recorder.stop();
      releaseStream();
    }, { once: true });
    // A single recording lets the browser finalize WebM duration metadata.
    recorder.start();
    stage.drawImage(rawA.canvas, 0, 0);
    return recorder;
  } catch (error) {
    releaseStream();
    throw error;
  }
}

function halt() {
  clearTimeout(pendingSeek);
  session?.abort();
  if (effect) {
    prepared = false;
    releaseEffect();
  }
  for (const clip of clips) clip?.video.pause();
  playing = exporting = false;
  updateControls();
}

// One session owns all pending seeks, playback callbacks, and recording.
async function run(target, play = false, record = false, resume = false) {
  halt();
  if (!hasCodecs && options.intensity) {
    status("VP8 requires WebCodecs on localhost or HTTPS", true);
    return;
  }
  session = new AbortController();
  const { signal } = session;
  playing = play;
  exporting = record;
  updateControls();
  try {
    if (!resume || !prepared) {
      status("Preparing");
      await prepare(target, signal);
      signal.throwIfAborted();
    }
    if (!play) {
      status("Ready");
      return;
    }
    const recorder = record ? startExport(signal) : null;
    do {
      if (position < cut) await playSegment(0, signal);
      signal.throwIfAborted();
      await playSegment(1, signal);
      signal.throwIfAborted();
      if (record || !byId("loop").checked) break;
      await prepare(0, signal);
      signal.throwIfAborted();
    } while (true);
    playing = false;
    if (recorder) recorder.stop();
    else status("Finished");
    updateControls();
  } catch (error) {
    if (signal.aborted) return;
    halt();
    status(error.message, true);
  }
}

inputs.forEach((input, index) => {
  const slot = slots[index];
  slot.onclick = () => input.click();
  input.onchange = () => {
    loadClip(index, input.files[0]);
    input.value = "";
  };
  slot.ondragover = event => {
    event.preventDefault();
    if (!exporting) slot.classList.add("over");
  };
  slot.ondragleave = () => slot.classList.remove("over");
  slot.ondrop = event => {
    event.preventDefault();
    slot.classList.remove("over");
    loadClip(index, event.dataTransfer.files[0]);
  };
});

byId("swap").onclick = () => {
  halt();
  clips.reverse();
  displaySlot(0);
  displaySlot(1);
  configureClips();
};
playButton.onclick = () => {
  if (playing) {
    halt();
    status("Paused");
  } else if (position >= total) run(0, true);
  else run(position, true, false, true);
};
byId("restart").onclick = () => run(0, true);
byId("cut").onclick = () => run(cut);
timeline.oninput = () => {
  halt();
  prepared = false;
  updateTime(timeline.valueAsNumber);
  status("Seeking");
  pendingSeek = setTimeout(() => run(position), 65);
};
function refreshSettings() {
  const resume = playing;
  halt();
  readSettings();
  if (total) run(position, resume);
}
settings.oninput = refreshSettings;
byId("reset-settings").onclick = () => {
  settings.reset();
  refreshSettings();
};
exportButton.onclick = () => {
  if (exporting) {
    halt();
    status("Export canceled");
  } else run(0, true, true);
};
window.addEventListener("pagehide", () => {
  halt();
  clips.forEach(release);
  clips.fill(null);
  slots.forEach((_, i) => displaySlot(i));
  configureClips();
});
if (!canRecord) byId("export-note").textContent = "WebM recording unavailable in this browser";
updateControls();
readSettings();
