export const phases = ['before', 'entry', 'exit', 'after'] as const;
export interface Pin { x: number; y: number; text: string }
export interface Review { time?: string; phase: typeof phases[number]; pins: Pin[] }
export const MAX_PINS = 24;
export const MAX_CAPTION = 500;

// JSON 只以 DOM 屬性寫入。舊截圖沒有標記，仍可直接檢視和編輯。
export function readReview(raw: string | undefined, index: number): Review {
  const fallback = { phase: phases[Math.min(index, phases.length - 1)], pins: [] };
  if (!raw || raw.length > 100000) return fallback;
  try {
    const review = JSON.parse(raw);
    if (review?.version !== 1 || !phases.includes(review.phase) || !Array.isArray(review.pins)) return fallback;
    const pins = review.pins.slice(0, MAX_PINS).filter((p: Pin) =>
      Number.isFinite(p?.x) && p.x >= 0 && p.x <= 1 &&
      Number.isFinite(p.y) && p.y >= 0 && p.y <= 1 && typeof p.text === 'string'
    ).map(({ x, y, text }: Pin) => ({ x, y, text: text.slice(0, text.length > MAX_CAPTION && /[\uD800-\uDBFF]/.test(text[MAX_CAPTION - 1]) ? MAX_CAPTION - 1 : MAX_CAPTION) }));
    const time = typeof review.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(review.time) ? review.time : undefined;
    return { phase: review.phase, pins, time };
  } catch {
    return fallback;
  }
}

export function serializeReview(review: Review) {
  return JSON.stringify({ version: 1, time: review.time, phase: review.phase, pins: review.pins });
}
