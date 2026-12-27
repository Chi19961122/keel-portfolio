import type { MOOD_OPTIONS } from '@/lib/dailySummary';

type Mood = (typeof MOOD_OPTIONS)[number];

const faces: Record<Mood, string> = {
  Calm: 'M6.2 10q1.7 2 3.5 0m4.6 0q1.7 2 3.5 0M9 15q3 2.8 6 0',
  Patient: 'M8 9h.1m7.8 0h.1M8.5 15.5h7',
  Greedy: 'M6.3 8 10 9.7 6.3 11.4m11.4-3.4L14 9.7l3.7 1.7M8 15h8q-1.2 3.2-4 3.2T8 15Z',
  Fearful: 'M6 9q2-1.6 3.2-1.6M18 9q-2-1.6-3.2-1.6M8 11v.6M16 11v.6M8.3 17q3.7-3.5 7.4 0',
  FOMO: 'M7.8 9.5h.1m7.9 0h.1M9.7 16a2.3 2.7 0 1 0 4.6 0 2.3 2.7 0 1 0-4.6 0Z',
  Confident: 'M6.5 10q2-2.7 4 0m3 0q2-2.7 4 0M7 14q5 7 10 0',
};

/** 與情緒欄位一對一，避免以三種泛用表情改寫六種既有紀錄。 */
export function MoodGlyph({ mood }: { mood: Mood }) {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" focusable="false"
      stroke="currentColor" fill="none" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <path d={faces[mood]} />
    </svg>
  );
}
