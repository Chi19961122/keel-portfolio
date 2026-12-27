/** 公開作品集只提供示範登入及唯讀檢視，與本機可寫入的 mock 模式分開。 */
export const PORTFOLIO = import.meta.env.VITE_PORTFOLIO === 'true';

/** 公開版固定同源。一般版可指定網址，"/" 走同源，留空使用本機 mock。 */
const base = import.meta.env.VITE_API_BASE_URL;
export const API_BASE_URL = PORTFOLIO || base === '/' ? window.location.origin : base;
