// 封面與日夜預覽的固定波形，與帳本資料完全分離。
export const coverWave = Array.from({ length: 30 }, (_, i) => Math.sin(i * Math.PI / 15 - 0.4) * 0.7 + 0.28 * Math.cos(i * Math.PI / 5));
export const coverDay = 23;
