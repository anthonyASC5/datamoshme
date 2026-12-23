// Estimate motion on a small grid. Each 8x8 block samples 16 points, using
// progressively smaller search steps to find its previous location.
const BLOCK = 8;

function matchBlock(current, previous, x, y, width, height, block, result) {
  const samples = (block / 2) ** 2;
  let bestX = x;
  let bestY = y;
  let bestError = Infinity;
  for (let step = 4; step >= 1; step /= 2) {
    const centerX = bestX;
    const centerY = bestY;
    for (let sy = centerY - step; sy <= centerY + step; sy += step) {
      if (sy < 0 || sy + block > height) continue;
      for (let sx = centerX - step; sx <= centerX + step; sx += step) {
        if (sx < 0 || sx + block > width) continue;
        // Favor small displacements in flat or noisy areas.
        let error = samples / 2 * (Math.abs(sx - x) + Math.abs(sy - y));
        for (let row = 0; row < block && error < bestError; row += 2) {
          const a = (y + row) * width + x;
          const b = (sy + row) * width + sx;
          for (let col = 0; col < block; col += 2) {
            error += Math.abs(current[a + col] - previous[b + col]);
          }
        }
        if (error < bestError) {
          bestError = error;
          bestX = sx;
          bestY = sy;
        }
      }
    }
  }
  result[0] = bestX;
  result[1] = bestY;
  return result;
}

function readBrightness(sample, source, current) {
  const { width, height } = sample.canvas;
  sample.drawImage(source, 0, 0, width, height);
  const pixels = sample.getImageData(0, 0, width, height).data;
  for (let i = 0; i < current.length; i++) {
    const p = i * 4;
    current[i] = (pixels[p] + 2 * pixels[p + 1] + pixels[p + 2]) >> 2;
  }
}

export function createMotionBuffer({ block = BLOCK, strength = 1 } = {}) {
  const sample = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  let front = document.createElement("canvas").getContext("2d", { alpha: false });
  let back = document.createElement("canvas").getContext("2d", { alpha: false });
  let current;
  let previous;
  let lastTime = null;
  const match = new Float32Array(2);

  function reset() {
    lastTime = null;
  }

  function resize(width, height) {
    for (const ctx of [front, back]) {
      ctx.canvas.width = width;
      ctx.canvas.height = height;
      ctx.imageSmoothingEnabled = false;
    }
    const scale = Math.min(1, 256 / Math.max(width, height));
    sample.canvas.width = Math.max(1, Math.round(width * scale / block)) * block;
    sample.canvas.height = Math.max(1, Math.round(height * scale / block)) * block;
    current = new Uint8Array(sample.canvas.width * sample.canvas.height);
    previous = new Uint8Array(current.length);
    reset();
  }

  // At a cut, carry A's pixels but measure all motion against B.
  function seed(image, reference, time = 0) {
    for (const ctx of [front, back]) {
      ctx.drawImage(image, 0, 0, ctx.canvas.width, ctx.canvas.height);
    }
    readBrightness(sample, reference, previous);
    lastTime = time;
  }

  function update(video, time, decaySeconds, recovery = 1) {
    const { width, height } = sample.canvas;
    const w = front.canvas.width;
    const h = front.canvas.height;
    readBrightness(sample, video, current);

    if (lastTime !== null && time > lastTime) {
      // Carry the old image along the source's motion vectors, omitting
      // prediction corrections. Fade in fresh detail on the media clock.
      back.drawImage(front.canvas, 0, 0);
      for (let y = 0; y < height; y += block) {
        const top = Math.round(y * h / height);
        const bh = Math.round((y + block) * h / height) - top;
        for (let x = 0; x < width; x += block) {
          const [sx, sy] = matchBlock(current, previous, x, y, width, height, block, match);
          if (sx === x && sy === y) continue;
          const left = Math.round(x * w / width);
          const bw = Math.round((x + block) * w / width) - left;
          // Move each rectangle as a unit. Keep amplified offsets inside the image.
          const fromX = Math.round((x + (sx - x) * strength) * w / width);
          const fromY = Math.round((y + (sy - y) * strength) * h / height);
          back.drawImage(front.canvas,
            Math.max(0, Math.min(w - bw, fromX)), Math.max(0, Math.min(h - bh, fromY)),
            bw, bh, left, top, bw, bh);
        }
      }
      back.globalAlpha = (1 - Math.exp(-(time - lastTime) / decaySeconds)) * recovery;
    }
    back.drawImage(video, 0, 0, w, h);
    back.globalAlpha = 1;
    [front, back] = [back, front];
    [current, previous] = [previous, current];
    lastTime = time;
  }

  return { reset, resize, seed, update, get frame() { return lastTime === null ? null : front.canvas; } };
}
