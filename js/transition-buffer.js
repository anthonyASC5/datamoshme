// The VP8 keyframe / repeated delta decoder from datamoshalg.txt, adapted
// to two local videos. Only the encoder sees the first clean image of B.
export function canvasContext(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext("2d", { alpha: false });
}

export function createTransitionBuffer(stage, options) {
  const { scale, fps, quality, strength, intensity, duration, decay } = options;
  const { width, height } = stage.canvas;
  const input = canvasContext(Math.max(2, Math.round(width * scale)), Math.max(2, Math.round(height * scale)));
  const feedback = canvasContext(width, height);
  const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  probe.canvas.width = 96;
  probe.canvas.height = 54;
  let referenceSample, frozen;
  const config = {
    codec: "vp8",
    width: input.canvas.width,
    height: input.canvas.height,
    framerate: fps,
    bitrate: Math.round(Math.max(500_000, input.canvas.width * input.canvas.height * fps * quality)),
    latencyMode: "realtime",
    // VP8 temporal layers allow prediction updates to be repeated without
    // depending on the entropy state of B's withheld keyframe.
    scalabilityMode: "L1T2",
    hardwareAcceleration: "prefer-software",
  };
  let chunk;
  let failure;
  let pending;
  let repeatBudget = 0;
  let time = 0;

  function fail(error) {
    failure = error;
    pending?.reject(error);
    pending = null;
  }

  const encoder = new VideoEncoder({
    output: encoded => { chunk = encoded; },
    error: fail,
  });
  const decoder = new VideoDecoder({
    output(frame) {
      try {
        if (!pending || --pending.remaining > 0) return;
        // All repeats update the decoder reference. Present just one result
        // per source frame so neither preview nor recording speeds up.
        feedback.drawImage(frame, 0, 0, width, height);
        pending.resolve();
        pending = null;
      } catch (error) {
        fail(error);
      } finally {
        frame.close();
      }
    },
    error: fail,
  });

  // Even a static VP8 delta can refresh a macroblock. Skip unchanged
  // frames, resetting the comparison at the cut so A never drives B.
  function sample(source) {
    const { width, height } = probe.canvas;
    probe.drawImage(source, 0, 0, width, height);
    return probe.getImageData(0, 0, width, height).data;
  }

  function hasChanged(source) {
    const next = sample(source);
    for (let i = 0; i < next.length; i++) {
      if (Math.abs(next[i] - referenceSample[i]) > 5) {
        referenceSample = next;
        return true;
      }
    }
    return false;
  }

  async function encode(source, timestamp, keyFrame) {
    if (failure) throw failure;
    input.drawImage(source, 0, 0, config.width, config.height);
    const frame = new VideoFrame(input.canvas, { timestamp: Math.round(timestamp * 1e6) });
    chunk = null;
    try {
      encoder.encode(frame, { keyFrame });
    } finally {
      frame.close();
    }
    // Bound the queue even when reconstructing a scrubbed frame at full speed.
    await encoder.flush();
    if (failure) throw failure;
    return chunk;
  }

  function decode(encoded, count) {
    return new Promise((resolve, reject) => {
      pending = { remaining: count, resolve, reject };
      for (let i = 0; i < count; i++) decoder.decode(encoded);
    });
  }

  function presentFrame(source, image, amount) {
    stage.drawImage(source, 0, 0);
    stage.globalAlpha = intensity * amount;
    stage.drawImage(image, 0, 0);
    stage.globalAlpha = 1;
  }

  function presentB(rawB, image) {
    const u = time / duration;
    // Let VP8 carry the image on its own for the first 30%. Ease back to
    // the original B frames so the end of the transition is clean.
    const t = Math.max(0, Math.min(1, (u - 0.3) / 0.7));
    const eased = t / (t + (1 - t) * decay / 1.8);
    presentFrame(rawB, image, 1 - eased * eased * (3 - 2 * eased));
  }

  async function startA(rawA) {
    frozen = rawA;
    referenceSample = sample(rawA);
    encoder.configure(config);
    decoder.configure({ codec: "vp8", optimizeForLatency: true, hardwareAcceleration: "prefer-software" });
    const key = await encode(rawA, 0, true);
    if (key?.type !== "key") throw new Error("Missing VP8 keyframe for A");
    await decode(key, 1);
  }

  async function advanceA(rawA, elapsed, progress, present = true) {
    if (encoder.state === "unconfigured") {
      await startA(rawA);
    } else if (hasChanged(rawA)) {
      await applyDelta(rawA, elapsed);
    }
    if (present) presentFrame(rawA, frozen || feedback.canvas, progress * progress * (3 - 2 * progress));
  }

  async function seed(lastA, firstB, present = true) {
    if (encoder.state === "unconfigured") await startA(lastA);
    time = repeatBudget = 0;
    // Keep A's last distorted image until the first moving frame of B.
    frozen = frozen || feedback.canvas;
    referenceSample = sample(firstB);
    if (present) presentB(firstB, frozen);

    // Freeze the decoder on A. Reset only the encoder so its first delta
    // describes B1 relative to B0, never B0 relative to A.
    encoder.reset();
    encoder.configure(config);
    const first = await encode(firstB, 0, true);
    if (first?.type !== "key") throw new Error("Missing VP8 keyframe for B");
  }

  async function applyDelta(source, elapsed) {
    frozen = null;
    const encoded = await encode(source, elapsed, false);
    // Withhold even automatic keyframes during the effect. At the default
    // strength each delta is decoded twice, exactly as in datamoshalg.txt.
    if (encoded?.type === "delta") {
      repeatBudget += 2 * strength;
      const count = Math.floor(repeatBudget + 1e-8);
      repeatBudget -= count;
      if (count) await decode(encoded, count);
    }
    if (failure) throw failure;
  }

  async function advance(rawB, elapsed, present = true) {
    if (elapsed <= time) return;
    if (strength && (!frozen || hasChanged(rawB))) await applyDelta(rawB, elapsed);
    time = elapsed;
    if (present) presentB(rawB, frozen || feedback.canvas);
  }

  function close() {
    fail(new DOMException("Transition stopped", "AbortError"));
    if (encoder.state !== "closed") encoder.close();
    if (decoder.state !== "closed") decoder.close();
  }

  return { advanceA, seed, advance, close };
}
