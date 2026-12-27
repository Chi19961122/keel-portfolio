import { Bar, BarChart, CartesianGrid, Cell, ReferenceDot, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import type { BarDatum } from './BarBlock';

interface Props {
  id: string;
  data: BarDatum[];
  month: boolean;
  axisWidth: number;
  percent?: boolean;
  showAllLabels?: boolean;
  yFmt?: (value: number) => string;
  setPosition: (index: number) => void;
}

// 保留圖形與座標。外層只用 CSS 變數標記目前的長條，拖曳游標不重建 SVG。
export function BarPlot({ id, data, month, axisWidth, percent, showAllLabels, yFmt, setPosition }: Props) {
  const colors = [...new Set(data.map(d => d.color))];
  // 讓圖上小於約 2px 的月份仍有定位點，不拉長原有資料。
  const dotThreshold = month ? data.reduce((v, d) => Math.max(v, Math.abs(d.value ?? 0)), 0) / 80 : 0;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart accessibilityLayer={false} data={data} margin={{ top: 8, right: 4, bottom: 0, left: 4 }}>
        <defs>
          <linearGradient id={`${id}-fold`}>
            <stop stopColor="var(--paper-crease)" />
            <stop offset=".27" stopColor="var(--paper-lip)" stopOpacity=".46" />
            <stop offset=".36" stopColor="var(--paper-lip)" stopOpacity=".22" />
            <stop offset=".92" stopColor="var(--paper-crease)" stopOpacity=".54" />
            <stop offset="1" stopColor="var(--paper-crease)" />
          </linearGradient>
          {[...colors, ...(percent ? ['var(--sun)'] : [])].map((color, i) => (
            <pattern key={color} id={`${id}-paper-${i === colors.length ? 'focus' : i}`} patternUnits="userSpaceOnUse" width="8" height="8">
              <rect width="8" height="8" fill={color} />
              <rect width="8" height="8" fill={`url(#${id}-fold)`} />
            </pattern>
          ))}
        </defs>
        <CartesianGrid stroke="var(--line)" vertical={false} />
        <XAxis
          dataKey="label"
          tick={{ fill: 'var(--sub)', fontSize: showAllLabels ? 10.5 : 11 }}
          axisLine={{ stroke: 'var(--line)' }}
          tickLine={false}
          minTickGap={8}
          interval={showAllLabels ? 0 : 'preserveStartEnd'}
        />
        <YAxis
          domain={percent ? [0, 100] : undefined}
          width={axisWidth}
          allowDecimals={Boolean(yFmt)}
          tickFormatter={yFmt ? (value: number) => yFmt(value) : undefined}
          tick={{ fill: 'var(--sub)', fontSize: 10.5, fontFamily: 'var(--font-mono)' }}
          axisLine={false}
          tickLine={false}
        />
        <Bar dataKey="value" radius={1} maxBarSize={54} isAnimationActive={false}
          onMouseEnter={(_, i) => setPosition(i)}>
          {data.map((d, i) => (
            <Cell key={i} fill={`var(--bar-ink-${i}, url(#${id}-paper-${colors.indexOf(d.color)}))`}
              fillOpacity={`var(--bar-opacity-${i}, .76)`} onClick={d.action?.run}
              cursor={d.action ? 'pointer' : undefined} />
          ))}
        </Bar>
        {month && data.map(d => d.value !== null && Math.abs(d.value) <= dotThreshold && (
          <ReferenceDot key={d.label} x={d.label} y={d.value} r={3}
            fill={d.value === 0 ? 'var(--bg)' : d.color} stroke={d.color} strokeWidth={1.5}
            isFront />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}
