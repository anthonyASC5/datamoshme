(() => {
  const intro = document.getElementById("intro");
  const navigation = performance.getEntriesByType("navigation")[0]?.type;
  // Workspace links target the editor directly, even without session storage.
  const directToEditor = location.hash === "#editor";
  let seen = false;
  try {
    seen = sessionStorage.getItem("datamoshme-intro") === "seen";
    sessionStorage.setItem("datamoshme-intro", "seen");
  } catch {
    // Local files and private browsing can block storage.
  }
  if (navigation !== "reload" && (seen || directToEditor || navigation === "back_forward")) {
    intro.remove();
    return;
  }

  const title = intro.querySelector(".wordmark");
  const screen = document.getElementById("intro-monster").getContext("2d");
  const sprite = document.createElement("canvas");
  const ctx = sprite.getContext("2d");
  const pixels = document.createElement("canvas").getContext("2d");
  const ink = "#1b1511";
  const cream = "#fffaf0";
  const gentle = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let animation;
  let previousFrame;
  let elapsed = 0;

  screen.imageSmoothingEnabled = false;
  sprite.width = 384;
  sprite.height = 384;
  ctx.scale(2, 2);

  function progress(ms, from, to) {
    return Math.max(0, Math.min(1, (ms - from) / (to - from)));
  }

  function paint(path, fill, stroke = 0) {
    ctx.fillStyle = fill;
    ctx.fill(path);
    if (stroke) {
      ctx.strokeStyle = ink;
      ctx.lineWidth = stroke;
      ctx.stroke(path);
    }
  }

  function oval(x, y, rx, ry, color, stroke) {
    const path = new Path2D();
    path.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    paint(path, color, stroke);
  }

  const bite = 1430;
  const powered = bite + 540;

  function drawMonster(ms, open, chew) {
    ctx.clearRect(0, 0, 192, 192);
    ctx.save();
    ctx.translate(96, 164);
    ctx.lineJoin = "round";

    // Feet and swept horns, mirrored about the body.
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(side, 1);
      paint(new Path2D("M16 -21 Q15 4 19 4 H55 Q62 -9 42 -17 L39 -32Z"), "#f54200", 6);
      paint(new Path2D("M30 -110 Q51 -118 60 -139 Q71 -100 52 -82Z"), cream, 6);
      ctx.restore();
    }

    paint(new Path2D("M-66 -49 Q-61 -126 0 -126 Q61 -126 66 -49 Q80 -7 0 -7 Q-80 -7 -66 -49Z"), "#ff5500", 7);
    paint(new Path2D("M-62 -53 Q-51 -121 0 -122 Q32 -121 46 -97 Q-1 -120 -45 -58Z"), "#ffab19");
    paint(new Path2D("M-60 -30 Q-16 -5 39 -30 L61 -56 Q76 -10 0 -11 Q-46 -12 -60 -30"), "#c92b00");

    // Follow the file down to the mouth, then squeeze the eye shut on the bite.
    ctx.save();
    ctx.translate(0, -81 - 12 * open);
    if (chew > 0.75) {
      paint(new Path2D("M-29 5 Q0 -25 29 5 L25 10 Q0 -8 -25 10Z"), ink);
    } else {
      ctx.scale(1, (1 - 0.24 * open) * (1 - 0.92 * chew));
      oval(0, 0, 35, 34, cream, 6);
      const gaze = 12 * ease(progress(ms, 40, 320)) * (1 - ease(progress(ms, 840, 1090)));
      ctx.translate(0, 8 * ease(progress(ms, 820, 1090)) * (1 - chew));
      oval(gaze, 3, 19, 21, ink);
      oval(gaze - 6, -5, 6, 6, "#ffffff");
      oval(gaze + 6, 10, 2.5, 2.5, "#ffffff");
    }
    ctx.restore();

    ctx.translate(5 * open, -46 - 14 * open + 12 * chew);
    ctx.scale(1 - 0.08 * open, 1 + 0.53 * open - 0.73 * chew);
    paint(new Path2D("M-46 -6 Q0 8 46 -6 Q40 31 0 30 Q-40 31 -46 -6"), ink);
    paint(new Path2D("M-33 0 L-17 3 L-26 16Z M33 0 L17 3 L26 16Z"), cream);
    paint(new Path2D("M-19 23 Q-12 12 0 18 Q14 12 19 23 Q0 30 -19 23"), "#ff624e");
    ctx.restore();
  }

  // At the coarsest scale, place the eye and teeth by hand so they
  // stay distinct even when a single pixel spans most of a feature.
  const palette = { "#": ink, w: cream, y: "#ffab19", o: "#ff5500", s: "#c92b00", t: "#ff624e" };
  const lastPose = [
    "................",
    "..#..........#..",
    "..##..####..##..",
    "..#w##yyyy##w#..",
    "..##yy####oo##..",
    "..#yy#wwww#oo#..",
    "..#y#www##w#o#..",
    "..#y#ww###w#o#..",
    ".#oo#ww###w#oo#.",
    ".#ooo#wwww#oos#.",
    ".#oo########os#.",
    ".#so#w####w#ss#.",
    "..#ss##tt##ss#..",
    "...##########...",
    "...#oo#..#oo#...",
    "...####..####...",
  ];

  function drawFile(ms, travel) {
    // Show the file from frame one and hold it between the fangs before the bite.
    const swallow = ease(progress(ms, bite - 160, bite));
    const size = (1.12 - 0.52 * travel) * (1 - swallow);
    if (!size) return;

    screen.save();
    const arc = gentle ? 0 : Math.sin(Math.PI * travel);
    screen.translate(101 + (gentle ? 120 : 144) * (1 - travel),
      124 - 20 * (1 - travel) - 12 * arc + 9 * swallow);
    screen.rotate(-0.32 * arc);
    screen.scale(size, size);
    // A folded page with a video play badge, readable even as it shrinks.
    screen.fillStyle = "white";
    screen.strokeStyle = ink;
    screen.lineWidth = 4;
    screen.lineJoin = "round";
    const page = new Path2D("M-23 -30 H7 L23 -14 V30 H-23Z");
    screen.fill(page);
    screen.stroke(page);
    screen.fillStyle = "#ff6500";
    const fold = new Path2D("M7 -30 V-14 H23Z");
    screen.fill(fold);
    screen.stroke(fold);
    screen.fillStyle = ink;
    screen.fillRect(-16, -6, 32, 24);
    screen.fillStyle = "white";
    screen.fill(new Path2D("M-5 -2 L8 6 L-5 14Z"));
    screen.restore();
  }

  function drawBurst(ms) {
    const t = progress(ms, bite + 110, powered + 200);
    if (t === 0 || t === 1) return;
    const distance = 70 + 68 * (1 - (1 - t) ** 3);
    for (let i = 0; i < 6; i++) {
      const angle = Math.floor(i / 2) * 0.7 - 0.8;
      const side = i % 2 ? 1 : -1;
      const x = Math.round(side * distance * Math.cos(angle));
      const y = Math.round(distance * Math.sin(angle));
      const r = Math.round((i % 3 ? 3 : 5) * Math.sin(t * Math.PI));
      screen.fillStyle = i % 3 ? "#ff6500" : "#ffac19";
      screen.fillRect(x - r, y - 3 * r, 2 * r, 6 * r);
      screen.fillRect(x - 3 * r, y - r, 6 * r, 2 * r);
    }
  }

  function drawPixels(ms, open, chew) {
    if (ms >= powered) {
      // Scale the whole pose together so the landing can't open seams between cells.
      if (pixels.canvas.width !== 16) {
        pixels.canvas.width = pixels.canvas.height = 16;
        lastPose.forEach((row, y) => {
          for (let x = 0; x < row.length; x++) {
            if (row[x] === ".") continue;
            pixels.fillStyle = palette[row[x]];
            pixels.fillRect(x, y, 1, 1);
          }
        });
      }
      screen.drawImage(pixels.canvas, 16, 11, 160, 160);
      return;
    }
    // Quantize the very first frame too. Each step enlarges the pixels
    // without enlarging the character or softening its edges.
    const resolution = ms < bite ? 56 : ms < bite + 190 ? 40 : ms < bite + 370 ? 32 : 24;
    drawMonster(ms, open, chew);
    if (pixels.canvas.width !== resolution) {
      pixels.canvas.width = pixels.canvas.height = resolution;
      pixels.imageSmoothingEnabled = false;
    }
    pixels.clearRect(0, 0, resolution, resolution);
    pixels.drawImage(sprite, 0, 0, resolution, resolution);
    if (gentle || ms < bite) {
      screen.drawImage(pixels.canvas, 0, 0, 192, 192);
      return;
    }

    // One small displacement travels down the pixel grid as the title arrives.
    const sweep = progress(ms, bite, powered);
    const cell = 192 / resolution;
    for (let row = 0; row < resolution; row++) {
      const distance = row / resolution - sweep;
      let offset = 0;
      if (distance >= 0 && distance < 0.08) offset = 2;
      if (distance < 0 && distance > -0.06) offset = -1;
      const top = Math.round(row * cell);
      screen.drawImage(pixels.canvas, 0, row, resolution, 1,
        Math.round(offset * cell), top, 192, Math.round((row + 1) * cell) - top);
    }
  }

  function animateMonster(ms) {
    const travel = ease(progress(ms, 570, 1090));
    const open = ease(progress(ms, 490, 910)) * (1 - ease(progress(ms, bite - 150, bite)));
    const chew = ease(progress(ms, bite - 110, bite)) * (1 - ease(progress(ms, bite + 60, bite + 210)));
    // Reduced motion keeps the bite and pixel changes without the jump or burst.
    const jump = gentle ? 0 : progress(ms, bite + 80, powered + 70);
    const lift = 4 * jump * (1 - jump);
    const land = Math.sin(Math.PI * progress(ms, powered + 70, powered + 270));
    const squash = gentle ? 0 : 0.16 * chew + 0.08 * land;
    const grow = 1 + 0.18 * lift;
    const center = gentle ? 192 : 144 + 48 * ease(progress(ms, 580, 1190));

    screen.clearRect(0, 0, screen.canvas.width, screen.canvas.height);
    screen.save();
    screen.translate(Math.round(center), 132);
    if (!gentle) drawBurst(ms);
    // Squash about the feet so the bite and landing stay grounded.
    screen.translate(0, Math.round(72 * squash - 31 * lift));
    screen.scale(grow + squash, grow - squash);
    screen.translate(-96, -96);
    drawPixels(ms, open, chew);
    if (ms < bite) drawFile(ms, travel);
    screen.restore();
  }

  function ease(t) {
    return t * t * (3 - 2 * t);
  }

  function render(now) {
    // Don't skip the bite if the tab was hidden or the first paint stalled.
    if (previousFrame !== undefined) elapsed += Math.min(now - previousFrame, 100);
    previousFrame = now;
    const ms = elapsed;
    if (ms >= 3000) {
      finish();
      return;
    }
    animateMonster(ms);
    const reveal = ease(progress(ms, 1680, 2130));
    title.style.opacity = reveal;
    if (!gentle) {
      screen.canvas.style.transform = `translateY(${12 * (1 - ease(progress(ms, bite, powered)))}px)`;
      title.style.transform = `translateY(${7 * (1 - reveal)}px)`;
    }
    intro.style.opacity = 1 - ease(progress(ms, 2750, 3000));
    animation = requestAnimationFrame(render);
  }

  function finish() {
    cancelAnimationFrame(animation);
    document.removeEventListener("keydown", skip);
    window.removeEventListener("pagehide", finish);
    intro.remove();
  }

  function skip(event) {
    if (["Escape", "Enter", " ", "Tab"].includes(event.key)) {
      if (event.key !== "Tab") event.preventDefault();
      finish();
    }
  }

  intro.hidden = false;
  intro.addEventListener("click", finish);
  document.addEventListener("keydown", skip);
  window.addEventListener("pagehide", finish, { once: true });
  animation = requestAnimationFrame(render);
})();
