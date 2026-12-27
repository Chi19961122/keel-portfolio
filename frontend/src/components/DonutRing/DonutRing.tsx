interface Props {
  fraction: number;
  neutralFraction?: number;
  size?: number;
  label?: string;
}

/** 用真實占比繪製。沒有該類交易就不畫弧，持平用中性色，避免全勝時殘留紅點。 */
export function DonutRing({ fraction, neutralFraction = 0, size = 44, label }: Props) {
  const wins = Math.max(0, Math.min(1, fraction));
  const flat = Math.max(0, Math.min(1 - wins, neutralFraction));
  const segments = [
    { part: wins, start: 0, color: 'var(--chart-green)' },
    { part: 1 - wins - flat, start: wins, color: 'var(--chart-red)' },
    { part: flat, start: 1 - flat, color: 'var(--line-strong)' },
  ].filter(({ part }) => part > Number.EPSILON);
  return (
    <svg width={size} height={size} viewBox="0 0 44 44" aria-hidden="true" data-hint={label}>
      {segments.map(({ part, start, color }) => {
        const gap = segments.length > 1 ? Math.min(3.5, part * 20) : 0;
        return (
          <circle key={color} cx={22} cy={22} r={16} fill="none" stroke={color} strokeWidth={5}
            pathLength={100} strokeDasharray={`${part * 100 - gap} 100`}
            strokeDashoffset={-start * 100 - gap / 2} transform="rotate(-90 22 22)" />
        );
      })}
    </svg>
  );
}
