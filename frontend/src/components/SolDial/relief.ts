import { polar as point, solFolds, SOL_SIZE, SOL_TURN as circle } from '@/lib/solDial';

type Context = CanvasRenderingContext2D;
const inner = 138;

function context2d(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D');
  return context;
}

/** 日輪的紙材與光照。顏料係數和色票在同一處調整，幾何與資料無關。 */
export function relief(canvas: HTMLCanvasElement) {
  const surface = context2d(canvas);
  // 不動的紙面和陰影只算一次。拖曳時只需換掉手指下的那一片。
  const paper = document.createElement('canvas');
  const ctx = context2d(paper);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let opening = true;
  let showTicks = true;
  let geometry: ReturnType<typeof solFolds> = [];
  let step: number, pitch: number, dark: boolean, scale: number;
  let frame = 0;
  let selected = -1;
  const clamp = (n: number) => Math.min(255, Math.max(0, n));
  const rgb = (...values: number[]) => 'rgb(' + values.map(clamp).join(',') + ')';
  function pigment(light: number, accent: boolean) {
    if (accent)
      return dark
        ? rgb(74 + light, light * 0.65 - 24, light * 0.25 - 17)
        : rgb(31 + light * 1.24, light * 0.585 - 41, light * 0.14 - 20);
    if (dark) return rgb(light * 0.73 - 68, light * 0.74 - 68, light * 0.76 - 68);
    return rgb(light + 1, light, light - 3);
  }
  function gradient(c: Context, coords: [number, number, number, number], ...stops: [number, string][]) {
    const paint = c.createLinearGradient(...coords);
    stops.forEach(([at, color]) => paint.addColorStop(at, color));
    return paint;
  }
  function pathFor(outer: number, from: number, to: number, inset = inner) {
    const path = new Path2D();
    path.moveTo(...point(inset, from));
    path.lineTo(...point(outer, from));
    path.lineTo(...point(outer, to));
    path.lineTo(...point(inset, to));
    path.closePath();
    return path;
  }
  function paint(c: Context, path: Path2D, fill: string | CanvasGradient | null, stroke?: string, width = 1) {
    if (fill) {
      c.fillStyle = fill;
      c.fill(path);
    }
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = width;
      c.stroke(path);
    }
  }
  function slat(c: Context, i: number, lift = 0, accent = false) {
    const angle = i * step;
    const height = geometry[i].height + lift;
    c.save();
    c.rotate(angle);
    const color = (value: number) => pigment(value + (!accent ? lift * 1.5 : 0), accent);
    const solid = pathFor(height, -step / 2, step / 2);
    // 斜光下紙張的厚度。選中的一片在其他日期上方投影。
    c.save();
    c.translate(
      (0.8 + lift * 0.085) * Math.cos(angle) + (3 + lift * 0.177) * Math.sin(angle),
      -(0.8 + lift * 0.085) * Math.sin(angle) + (3 + lift * 0.177) * Math.cos(angle),
    );
    if (lift) {
      c.shadowBlur = scale * (accent ? 12 : 7);
      c.shadowColor = accent ? 'rgba(26,12,0,.3)' : 'rgba(25,17,8,.17)';
    }
    const edge = color(143 - 31 * Math.cos(angle - 0.1) - lift * 2);
    paint(c, solid, edge, edge, 0.8);
    c.restore();
    paint(c, solid, edge);
    for (let fold = -1; fold <= 1; fold++) {
      c.save();
      c.rotate(fold * pitch);
      const t = angle + fold * pitch;
      const main = 219 + 18 * Math.cos(t + 0.72);
      const glint = Math.cos(t - 0.67);
      const crease = -0.206 * pitch;
      function plane(from: number, to: number, light: number, shaded: boolean) {
        const face = pathFor(height, from, to);
        const axial = gradient(
          c,
          [0, -height, 0, -inner],
          [0, color(light + (dark ? 56 : 29))],
          [0.27, color(light + 3)],
          [0.62, color(light - 3)],
          [0.94, color(light - 14)],
          [1, color(light - 36)],
        );
        paint(c, face, axial);
        const mid = (height + inner) / 2;
        const occlusion = gradient(
          c,
          [...point(mid, from), ...point(mid, to)],
          [0, shaded ? 'rgba(33,21,8,.23)' : 'rgba(33,21,8,0)'],
          [0.48, 'rgba(36,24,13,.016)'],
          [1, shaded ? 'rgba(58,46,36,0)' : 'rgba(58,46,36,.11)'],
        );
        paint(c, face, occlusion);
      }
      plane(-0.508 * pitch, crease + 0.01 * pitch, main - 42 - glint * 55, true);
      plane(crease, 0.51 * pitch, main + glint * (dark ? 44 : 33), false);
      const shine = dark && !accent ? 'rgba(234,244,255,.29)' : 'rgba(255,255,249,.52)';
      const ridge = new Path2D();
      ridge.moveTo(...point(inner, crease));
      ridge.lineTo(...point(height, crease));
      paint(c, ridge, null, shine, 0.8);
      const lip = new Path2D();
      lip.moveTo(...point(height, -pitch / 2));
      lip.lineTo(...point(height, pitch / 2));
      paint(c, lip, null, shine, 1);
      c.restore();
    }
    c.restore();
  }

  function prepare(values: readonly (number | null)[], hidden: boolean, night: boolean, decorative: boolean,
    pixels = canvas.getBoundingClientRect().width * Math.max(2, devicePixelRatio)) {
    dark = night;
    showTicks = !decorative;
    geometry = solFolds(values, hidden);
    step = circle / values.length;
    pitch = step / 3;
    const size = Math.round(Math.max(decorative ? 360 : 900, Math.min(1920, pixels)));
    canvas.width = canvas.height = paper.width = paper.height = size;
    scale = size / SOL_SIZE;
    ctx.setTransform(scale, 0, 0, scale, size / 2, size / 2);
    const ring = new Path2D();
    geometry.forEach(({ height }, i) => {
      ring.addPath(pathFor(height, -step / 2, step / 2), new DOMMatrix().rotate((i * 360) / values.length));
    });
    // 陰影本身就要模糊，只用一半精度算投影。刻度與紙面仍保留高解析度。
    const shadow = document.createElement('canvas');
    shadow.width = shadow.height = 504;
    const shade = context2d(shadow);
    shade.setTransform(0.7, 0, 0, 0.7, 252, 252);
    for (const [x, y, blur, opacity] of [
      [14, 22, 16, 0.21],
      [6, 10, 7, 0.22],
      [1, 3, 2, 0.17],
    ]) {
      shade.save();
      shade.translate(x, y);
      shade.filter = 'blur(' + blur * 0.7 + 'px)';
      paint(shade, ring, dark ? 'rgba(0,0,0,.49)' : 'rgba(44,31,19,' + opacity + ')');
      shade.restore();
    }
    ctx.drawImage(shadow, -360, -360, 720, 720);
    geometry.forEach((_, i) => slat(ctx, i));
    if (showTicks) geometry.forEach(({ traded, sign }, i) => {
      ctx.save();
      ctx.rotate(i * step);
      for (let tick = -2; tick <= 2; tick++) {
        ctx.save();
        ctx.rotate((tick * step) / 5);
        const strong = tick === 0 && traded;
        ctx.lineWidth = strong ? 1.65 : 1;
        ctx.strokeStyle = strong ? (dark ? '#e6e6e2' : '#262522') : dark ? '#666769' : '#aeada7';
        ctx.beginPath();
        if (strong && sign) {
          ctx.translate(0, -300);
          ctx.rotate(-i * step);
          ctx.moveTo(-4.3, 0);
          ctx.lineTo(4.3, 0);
          if (sign > 0) {
            ctx.moveTo(0, -4.3);
            ctx.lineTo(0, 4.3);
          }
        } else {
          ctx.moveTo(0, -295);
          ctx.lineTo(0, strong ? -305 : -298);
        }
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    });
    selected = -1;
  }

  function select(index: number, hover = -1, spring = false) {
    cancelAnimationFrame(frame);
    const start = performance.now();
    const animate = spring && selected >= 0 && selected !== index && !reduce.matches;
    const unfold = opening && !reduce.matches;
    opening = false;
    selected = index;
    function draw(now: number) {
      const t = animate ? Math.min(1, Math.max(0, (now - start) / 280)) : 1;
      const ease = t === 1 ? 1 : 1 - Math.exp(-6 * t) * Math.cos(9 * t);
      surface.clearRect(0, 0, canvas.width, canvas.height);
      surface.drawImage(paper, 0, 0);
      surface.save();
      surface.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2);
      // 首次進入時，紙面從選中日依序輕抬一次。第一次操作立即中止。
      const phase = unfold ? Math.min(1, (now - start) / 870) : 1;
      if (phase < 1) {
        const crest = phase * (geometry.length + 5) - 2.5;
        for (let i = 1; i < geometry.length; i++) {
          const distance = Math.abs(i - crest);
          if (distance < 3)
            slat(surface, (i + index) % geometry.length, 5.6 * (1 + Math.cos((distance * Math.PI) / 3)));
        }
      }
      if (hover >= 0 && hover !== index) slat(surface, hover, 7);
      slat(surface, index, 14 * ease, true);
      if (showTicks) {
        surface.rotate(step * index);
        surface.clearRect(-6, -306, 12, 12);
        surface.fillStyle = dark ? '#ff7137' : '#ff4b0b';
        surface.fillRect(-1.75, -307, 3.5, 14);
      }
      surface.restore();
      if (t < 1 || phase < 1) frame = requestAnimationFrame(draw);
    }
    draw(start);
  }
  return { prepare, select, dispose: () => cancelAnimationFrame(frame) };
}
