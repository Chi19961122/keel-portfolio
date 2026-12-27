import type { CSSProperties } from 'react';

// 潮汐的 24 點線條圖示。方向、狀態和選取由呼叫端補上可讀名稱。
const paths = {
  home: 'm2.5 10 8-6.8a2.2 2.2 0 0 1 3 0l8 6.8M5 8v11q0 2 2 2h3v-6a2 2 0 0 1 4 0v6h3q2 0 2-2V8',
  trades: 'M3 7h17l-4-4m5 14H4l4 4M3 7v0m18 10v0',
  calendar: 'M6 5h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V8q0-3 3-3ZM3 10h18M8 3v4m8-4v4M8 14h.2m3.7 0h.2m3.7 0h.2M8 17.5h.2m3.7 0h.2',
  notebook: 'M4.5 19a2.5 2.5 0 0 1 2.5-2.5h12V3H7a2.5 2.5 0 0 0-2.5 2.5V19Zm0 0A2.5 2.5 0 0 0 7 21.5h12m-1.5-5V21M9 7.5h6M9 11h4',
  chart: 'M3 20.5V15a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v5.5H3Zm7 0V9a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v11.5h-4Zm7 0V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v16.5h-4Z',
  cash: 'M3 5h18q1 0 1 1v12q0 1-1 1H3q-1 0-1-1V6q0-1 1-1ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM5 12h.2m13.6 0h.2',
  cashIn: 'M3 12v7q0 2 2 2h14q2 0 2-2v-7M3 14h5l2 3h4l2-3h5M12 2v10m-4-4 4 4 4-4',
  cashOut: 'M3 12v7q0 2 2 2h14q2 0 2-2v-7M3 14h5l2 3h4l2-3h5M12 12V2M8 6l4-4 4 4',
  trophy: 'M6.5 4h11v4q0 7-5.5 7T6.5 8V4Zm0 2H3v2q0 4 5 4m9.5-6H21v2q0 4-5 4m-4 3v5m-4 1h8',
  candle: 'M5 3v4m0 8v5M3 7h4v8H3ZM12 2v2m0 8v6M10 4h4v8h-4ZM19 6v5m0 7v4m-2-11h4v7h-4Z',
  enter: 'M12 4h7q2 0 2 2v12q0 2-2 2h-7M3 12h12m-5-5 5 5-5 5',
  exit: 'M12 4H5q-2 0-2 2v12q0 2 2 2h7M9 12h12m-5-5 5 5-5 5',
  quantity: 'M5 3v17m4-17v17m4-17v17m4-17v17M2 16 22 7',
  plusMinus: 'M3 7h10M8 2v10m-4 9L20 3m-9 14h10',
  sum: 'M19 7V4H5l7 8-7 8h14v-3',
  wallet: 'M4 7h14q3 0 3 3v8q0 2-2 2H6a3 3 0 0 1-3-3V7a2 2 0 0 1 1.6-2l11-2q2-.4 2 1.6V7m3.4 4h-4a2.5 2.5 0 0 0 0 5h4m-4-2.5h.2',
  gear: 'M9.5 3.5 10 2h4l.5 1.5a2.4 2.4 0 0 0 3.2 1.3l1.4-.7 2.7 3-1 1.2a2.4 2.4 0 0 0 1.2 3.2v2a2.4 2.4 0 0 0-1.4 3l.8 1.5-3 2.5-1.3-.8a2.4 2.4 0 0 0-2.8 1l-.4 1.3h-4l-.4-1.3a2.4 2.4 0 0 0-2.8-1l-1.3.8-3-2.5.8-1.5a2.4 2.4 0 0 0-1.2-3v-2a2.4 2.4 0 0 0 1.2-3.2l-1-1.2 2.7-3 1.4.7a2.4 2.4 0 0 0 3.2-1.3ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Z',
  chevronDown: 'm6 9 6 6 6-6',
  chevronUp: 'm6 15 6-6 6 6',
  chevronLeft: 'm15 5-7 7 7 7',
  chevronRight: 'm9 5 7 7-7 7',
  arrowLeft: 'M20 12H4m7-7-7 7 7 7',
  arrowRight: 'M4 12h16m-7-7 7 7-7 7',
  arrowUpRight: 'M5 19 19 5M6 5h13v13',
  arrowDownRight: 'M5 5l14 14M6 19h13V6',
  highest: 'M4 3h16M12 21V7m-5 5 5-5 5 5',
  lowest: 'M4 21h16M12 3v14m-5-5 5 5 5-5',
  arrowDown: 'M12 3v17m-7-7 7 7 7-7',
  arrowUp: 'M12 21V4m-7 7 7-7 7 7',
  close: 'M5 5l14 14M19 5 5 19',
  circleX: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM8.5 8.5l7 7m0-7-7 7',
  check: 'm4 12 5 5L20 6',
  plus: 'M12 4v16M4 12h16',
  minus: 'M4 12h16',
  sun: 'M16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 1 1 9 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  moon: 'M21 14A9.3 9.3 0 0 1 10 3a9.2 9.2 0 1 0 11 11Z',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2c-5.5 4.7-5.5 15.3 0 20 5.5-4.7 5.5-15.3 0-20Z',
  expand: 'M14 4h6v6M4 14v6h6M20 4l-6 6M4 20l6-6',
  bell: 'M18 8a6 6 0 1 0-12 0c0 6-2.5 6.8-2.5 8q0 1 1.5 1h14q1.5 0 1.5-1C20.5 14.8 18 14 18 8ZM10 20q2 3 4 0',
  trash: 'M3 6h18M5.5 6l1 13q.2 2 2 2h7q1.8 0 2-2l1-13M9 6V4q0-1 1-1h4q1 0 1 1v2m-5 4v7m4-7v7',
  pencil: 'M14 21h7M4.5 15 16 3.5a2.8 2.8 0 0 1 4 4L8.5 19 3 20.5 4.5 15ZM14 5.5l4 4',
  download: 'M3 15v4q0 2 2 2h14q2 0 2-2v-4M7 11l5 5 5-5M12 16V3',
  upload: 'M3 15v4q0 2 2 2h14q2 0 2-2v-4M7 8l5-5 5 5m-5-5v13',
  clipboard: 'M8 5H6q-2 0-2 2v13q0 2 2 2h12q2 0 2-2V7q0-2-2-2h-2M9 2h6q1 0 1 1v3H8V3q0-1 1-1Zm-1 9h8m-8 5h5',
  image: 'M6 3h12q3 0 3 3v12q0 3-3 3H6q-3 0-3-3V6q0-3 3-3Zm4 5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0ZM5.5 20l10-10 5.5 5.5',
  search: 'M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM16 16l5 5',
  person: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 6.5 0 0 1 16 0Z',
  personAdd: 'M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM2 21q.2-6 7-6t7 6H2Zm17-14v6m-3-3h6',
  signOut: 'M14 4H6q-2 0-2 2v12q0 2 2 2h8M10 12h12l-4-4m4 4-4 4',
  key: 'M14 13a6 6 0 1 0-3-3L3 18v3h4v-3h3v-2l4-3ZM17 7h.2',
  lock: 'M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2Zm1 0V7a5 5 0 1 1 10 0v3m-5 4v3',
  eye: 'M2 12Q6 5 12 5t10 7q-4 7-10 7T2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  eyeOff: 'M3 3l18 18M6 6.5Q3.5 8.5 2 12q4 7 10 7 2.7 0 5-1.5M10 5.2 12 5q6 0 10 7l-2 3M9 10a3.5 3.5 0 0 0 5 5',
  selectAll: 'M4 9H2V6q0-4 4-4h3M15 2h3q4 0 4 4v3m0 6v3q0 4-4 4h-3m-6 0H6q-4 0-4-4v-3m5-3 3 3 7-7',
  target: 'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM12 2v3m0 14v3M2 12h3m14 0h3',
  archive: 'M3 4h18v4H3V4Zm1 4v11q0 2 2 2h12q2 0 2-2V8m-9 5h6',
  reload: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4M3 8h18M6 5.5h.2m2.6 0H9M21 15a5 5 0 1 0-.8 5M21 11v4h-4',
  retry: 'M20 11a8 8 0 1 0-1 5m1-11v6h-6',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 6v6l4 2',
  history: 'M3 10a9 9 0 1 1 1 7M3 4v6h6m3-3v5l3 2',
  undo: 'M3 9h11q7 0 7 6t-7 6M9 3 3 9l6 6',
  play: 'M6 4q0-2 2-1l13 8q1.5 1 0 2L8 21q-2 1-2-1Z',
  send: 'M2 10 22 2l-8 20-3-9-9-3Zm9 3L22 2',
  sliders: 'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm6 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  filter: 'M2 4h20l-8 9v6l-4 2v-8Z',
  more: 'M5 12h.2m6.7 0h.2m6.7 0h.2',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0Zm-11-1h1v6m-1.5 0H14M12 7v.15',
  infinity: 'M12 12C9 8 8 7 6 7a5 5 0 0 0 0 10c2 0 3-1 6-5 3-4 4-5 6-5a5 5 0 0 1 0 10c-2 0-3-1-6-5Z',
  tags: 'M3 4h9l10 10-8 8L3 11V4ZM8 7.5a1 1 0 1 1-2 0 1 1 0 1 1 2 0Z',
  list: 'M8 5h13M8 12h13M8 19h13M3 5h.5M3 12h.5M3 19h.5',
  dial: 'M12 2v5m5-3.65-2.5 4.32M20.65 7l-4.32 2.5M22 12h-5m3.65 5-4.32-2.5M17 20.65l-2.5-4.32M12 22v-5m-5 3.65 2.5-4.32M3.35 17l4.32-2.5M2 12h5M3.35 7l4.32 2.5M7 3.35l2.5 4.32',
  grid: 'M3 3h7v7H3Zm11 0h7v7h-7Zm0 11h7v7h-7ZM3 14h7v7H3Z',
  buildingAdd: 'M2 8 11 2l9 6H2Zm3 3v7m5-7v7m5-7v2M2 21h10m6-7v8m-4-4h8',
  transfer: 'M3 8l5-5 5 5M8 3v17m3-4 5 5 5-5m-5 5V4',
  link: 'M10 14l4-4m-6 1-2 2a4.2 4.2 0 0 0 6 6l3-3m-6-8 3-3a4.2 4.2 0 0 1 6 6l-2 2',
  pulse: 'M2 12h5l3-9 4 18 3-9h5',
  checkCircle: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0Zm-15 0 3 3 7-7',
  trendDown: 'm3 6 6 6 4-4 8 10m-7 0h7v-7',
  building: 'm2 8 10-6 10 6H2Zm3 3v7m5-7v7m4-7v7m5-7v7M2 21h20',
  calculate: 'M6 2h12q2 0 2 2v16q0 2-2 2H6q-2 0-2-2V4q0-2 2-2Zm2 5h8m-8 5h.2m3.7 0h.2m3.7 0h.2M8 17h.2m3.7 0h.2m3.7 0h.2',
  copy: 'M10 8h9q2 0 2 2v9q0 2-2 2h-9q-2 0-2-2v-9q0-2 2-2ZM4 15H3V5q0-2 2-2h10v1',
  reset: 'M3 9a9 9 0 1 1 0 7m0-13v6h6m0 0 6 6m0-6-6 6',
  folder: 'M2 7q0-3 3-3h5l2 3h7q3 0 3 3v8q0 2-2 2H4q-2 0-2-2V7Zm0 4h20',
  shield: 'M12 2q5 3 9 3c0 9-2 13-9 17C5 18 3 14 3 5q4 0 9-3ZM8 12l3 3 5-6',
  people: 'M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM2 21q0-6 7-6t7 6H2ZM16 3q3 .5 3 4t-3 4m2 4q4 1 4 6',
  document: 'M4 5q0-3 3-3h7l6 6v11q0 3-3 3H7q-3 0-3-3V5Zm10-3v6h6M8 12h8m-8 4h5',
  pie: 'M10 3a9 9 0 1 0 11 11H10V3Zm4-1v8h8a9 9 0 0 0-8-8Z',
  flag: 'M4 22V4c6-5 9 5 16 0v11c-7 5-10-5-16 0',
  pin: 'm4 14 4-3 3-6-1-2h10l-1 2-3 6 1 3H4Zm7 0-4 8',
  zoom: 'M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM16 16l5 5M8 10.5h5M10.5 8v5',
  bold: 'M7 4h6a4 4 0 0 1 0 8H7zm0 8h7a4 4 0 1 1 0 8H7V4',
  italic: 'M10 4h9M5 20h9M14.5 4l-5 16',
  underline: 'M6 3v8a6 6 0 1 0 12 0V3M4 21h16',
  fit: 'M8 3v5H3m13-5v5h5M3 16h5v5m8 0v-5h5',
  warning: 'M10.4 4a1.85 1.85 0 0 1 3.2 0l8.2 14a1.9 1.9 0 0 1-1.6 3H3.8a1.9 1.9 0 0 1-1.6-3ZM12 9v5m0 3v.3',
  spinner: 'M21 12a9 9 0 1 1-9-9',
};

export type IconName = keyof typeof paths;

interface Props {
  name: IconName;
  hint?: string;
  size?: number;
  className?: string;
  style?: CSSProperties;
}

export function Icon({ name, size = 18, className, style, hint }: Props) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" data-hint={hint}
      fill="none" stroke="currentColor" strokeWidth={name === 'more' ? 3.4 : 1.75}
      strokeLinecap="round" strokeLinejoin="round" className={className} style={style}>
      <path d={paths[name]} />
    </svg>
  );
}
