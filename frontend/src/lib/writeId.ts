/** 每個新增視窗或批次只建立一次，重試使用同一識別碼，關閉後不留在瀏覽器儲存空間。 */
export function newWriteId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // 部分區域網路頁面只提供 getRandomValues，依 UUID v4 設定版本及變體。
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}
