// Paints the drawing commands of scene.js on a Canvas 2D context. The compass and the turn arrows use it too.

/** Set in css.js through the FontFace API; the names after it are what Windows and Android bring along. */
export const ODIA_FONT = '"Old Town Odia", "Nirmala UI", "Noto Sans Oriya"';
export const TEXT_FONT = '"Segoe UI", system-ui, "Noto Sans", sans-serif';

const BASELINE = 0.35; // of the letter height: from the middle of a line down to its baseline

const fontOf = (size, odia, weight) => `${weight} ${size}px ${odia ? `${ODIA_FONT}, ${TEXT_FONT}` : TEXT_FONT}`;

/** Text widths for the label placement, remembered per text. forget() after a font has arrived. */
export function createMeasure(ctx) {
  const known = new Map();
  const measure = (text, { size, odia, weight = 400 }) => {
    const key = `${size}|${odia ? 1 : 0}|${weight}|${text}`;
    let w = known.get(key);
    if (w === undefined) {
      ctx.font = fontOf(size, odia, weight);
      w = ctx.measureText(text).width;
      known.set(key, w);
    }
    return w;
  };
  measure.forget = () => known.clear();
  return measure;
}

/** make() -> an empty Path2D. */
export function createPainter(ctx, make) {
  // Outlines of the town never change: each list of rings or lines becomes one Path2D, once.
  const made = new WeakMap();
  function pathOf(list, closed) {
    let p = made.get(list);
    if (!p) {
      p = make();
      for (const pts of list) {
        pts.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
        if (closed) p.closePath();
      }
      made.set(list, p);
    }
    return p;
  }

  /** view = see view.js; ratio = device pixels per CSS pixel. */
  return function paint(view, commands, ratio = 1) {
    const { scale: k, cx, cz, width, height } = view;
    const flat = () => ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const world = () => ctx.setTransform(ratio * k, 0, 0, ratio * k, ratio * (width / 2 - cx * k), ratio * (height / 2 - cz * k));
    ctx.lineJoin = 'round';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';

    for (const c of commands) {
      if (c.op === 'clear') {
        flat();
        ctx.fillStyle = c.fill;
        ctx.fillRect(0, 0, width, height);
      } else if (c.op === 'area') {
        world();
        const p = pathOf(c.rings, true);
        if (c.fill) {
          ctx.fillStyle = c.fill;
          ctx.fill(p);
        }
        if (c.stroke) line(p, c.stroke, c.width / k, c.dash?.map((d) => d / k));
      } else if (c.op === 'lines') {
        world();
        ctx.lineCap = c.cap;
        line(pathOf(c.lines, false), c.color, c.width / k, c.dash?.map((d) => d / k));
      } else if (c.op === 'poly' || c.op === 'disc') {
        flat();
        ctx.beginPath();
        if (c.op === 'disc') ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
        else {
          c.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
          ctx.closePath();
        }
        ctx.globalAlpha = c.alpha ?? 1;
        if (c.fill) {
          ctx.fillStyle = c.fill;
          ctx.fill();
        }
        if (c.stroke) line(null, c.stroke, c.width);
        ctx.globalAlpha = 1;
      } else if (c.op === 'text') {
        const [s, r] = [Math.sin(c.angle), Math.cos(c.angle)];
        ctx.setTransform(ratio * r, ratio * s, -ratio * s, ratio * r, ratio * c.x, ratio * c.y);
        ctx.font = fontOf(c.size, c.odia, c.weight);
        if (c.halo) {
          ctx.strokeStyle = c.halo;
          ctx.lineWidth = c.size * 0.28;
          ctx.strokeText(c.text, 0, c.size * BASELINE);
        }
        ctx.fillStyle = c.color;
        ctx.fillText(c.text, 0, c.size * BASELINE);
      }
    }
    flat();
  };

  function line(path, color, width, dash) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash ?? []);
    if (path) ctx.stroke(path);
    else ctx.stroke();
    if (dash) ctx.setLineDash([]);
  }
}

/** Fits a canvas element to its size on the page. Returns { width, height, ratio } in CSS pixels. */
export function fitCanvas(canvas, width, height, ratio) {
  const [w, h] = [Math.max(1, Math.round(width * ratio)), Math.max(1, Math.round(height * ratio))];
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  return { width, height, ratio };
}
