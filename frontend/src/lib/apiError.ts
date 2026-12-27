/**
 * 後端錯誤回應的解析。
 *
 * 後端的 FluentValidation 失敗會回標準 `ValidationProblemDetails`：
 * ```json
 * { "status": 400, "errors": { "Notes": ["筆記內容過長（含內嵌圖片上限約 8 MB）…"] } }
 * ```
 * 訊息本身已是可直接顯示的繁中，所以前端**原樣顯示、不自己解讀語意**——
 * 後端才知道自己為什麼拒絕，前端猜測只會在兩邊訊息不同步時誤導使用者。
 *
 * 刻意不另外定義一套錯誤碼：多一套碼就是多一個要前後端同步的東西，
 * 而這個專案已經有兩份 CSP 與兩份消毒白名單要同步了。
 */

/** 帶有後端欄位驗證訊息的錯誤。 */
export class ApiValidationError extends Error {
  /** 欄位名 → 訊息清單（欄位名維持後端原樣，查詢請用 <see cref="fieldMessage"/>）。 */
  readonly errors: Record<string, string[]>;
  readonly status: number;

  constructor(status: number, errors: Record<string, string[]>, message: string) {
    super(message);
    this.name = 'ApiValidationError';
    this.status = status;
    this.errors = errors;
  }

  /**
   * 取某欄位的第一則訊息（欄位名不分大小寫——ASP.NET 的 key 大小寫取決於
   * 序列化設定與屬性命名，寫死 `Notes` 或 `notes` 都可能在設定改變時靜默失效）。
   */
  fieldMessage(field: string): string | null {
    const wanted = field.toLowerCase();
    for (const [key, messages] of Object.entries(this.errors)) {
      if (key.toLowerCase() === wanted && messages.length > 0) return messages[0];
    }
    return null;
  }
}

/**
 * 回應非 2xx 時丟出錯誤；能解析出 `ValidationProblemDetails` 就丟
 * <see cref="ApiValidationError"/>，否則丟一般 Error。
 *
 * 讀 body 用 try/catch 包住：body 可能不是 JSON（502 的 HTML 錯誤頁、被 proxy 截斷等），
 * 那種情況不該把「解析失敗」變成另一個錯誤蓋掉原本的 HTTP 狀態。
 */
export async function throwIfNotOk(res: Response, fallbackMessage: string): Promise<void> {
  if (res.ok) return;
  try {
    const body = (await res.json()) as { errors?: Record<string, string[]> } | null;
    if (body?.errors && typeof body.errors === 'object') {
      throw new ApiValidationError(res.status, body.errors, `${fallbackMessage}：${res.status}`);
    }
  } catch (err) {
    if (err instanceof ApiValidationError) throw err;
    // 落到下面丟一般錯誤。
  }
  throw new ApiStatusError(res.status, `${fallbackMessage}：${res.status}`);
}

/**
 * 帶 HTTP 狀態碼的一般失敗（不是欄位驗證、也不是 409 衝突）。
 *
 * 存在的理由只有一個：呼叫端要能分辨 **403**——寫入端點的 403 來自後端全域的
 * `DemoAccountWriteFilter`（示範帳號唯讀），那是「這個帳號本來就不能存」，
 * 跟「存檔時出了狀況、再試一次可能會好」是兩句不同的話，不能用同一則通用文案帶過。
 */
export class ApiStatusError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiStatusError';
    this.status = status;
  }
}

export type WriteFailureKey = 'common.readOnlyDemo' | 'common.saveFailed' | 'common.deleteFailed'
  | 'common.saveUnconfirmed' | 'common.writeConflict';

/** 連線中斷或中介服務失敗，不能從狀態碼判斷這次新增是否入帳。 */
export function writeUnconfirmed(err: unknown): boolean {
  if (err instanceof ApiStatusError || err instanceof ApiValidationError) return err.status >= 500 || err.status === 408;
  return true;
}

/** 已完成的操作與本次輸入有差異。其他 409 可能是帳戶階段或刪除限制。 */
export function isWriteConflict(err: unknown): boolean {
  return err instanceof ApiValidationError && err.status === 409 && !!err.fieldMessage('RequestId');
}

/** 寫入失敗時優先顯示欄位訊息；新增需區分結果未明與請求遭拒。 */
export function writeFailureText(
  err: unknown,
  kind: 'create' | 'save' | 'delete',
  translate: (key: WriteFailureKey) => string,
): string {
  if (err instanceof ApiStatusError && err.status === 403) return translate('common.readOnlyDemo');
  if (isWriteConflict(err)) return translate('common.writeConflict');
  if (err instanceof ApiValidationError) {
    const first = Object.values(err.errors).flat()[0];
    if (typeof first === 'string' && first.trim() !== '') return first;
  }
  if (kind === 'create' && writeUnconfirmed(err)) return translate('common.saveUnconfirmed');
  return translate(kind === 'delete' ? 'common.deleteFailed' : 'common.saveFailed');
}

/**
 * 把儲存失敗的錯誤轉成要顯示給使用者的訊息。
 * 後端有針對該欄位的說明就用它（它知道真正的原因，例如超過長度上限）；
 * 否則回 null 由呼叫端顯示通用文案。
 */
export function saveErrorMessage(err: unknown, field = 'Notes'): string | null {
  return err instanceof ApiValidationError ? err.fieldMessage(field) : null;
}

/**
 * 通用 409 衝突錯誤（後端 ProblemDetails 形狀：`{ title, detail, status }`）。
 *
 * 「detail」是後端給的、可以直接顯示給使用者的說明——前端**原樣顯示、不自己解讀語意**
 * （同 `ApiValidationError` 的理由：後端才知道真正的衝突原因，例如平台底下帳戶仍有
 * 資金紀錄還是交易紀錄，兩者文案不同）。跨功能共用（目前 useTradeMutations 的日記鍵
 * 衝突、useSettingsController 的刪帳戶/平台衝突都用它）——不要各自造一套「409 + detail」
 * 的錯誤型別，那樣關窗/回滾判斷會需要對每一套各判一次，遲早漏掉一個。
 */
export class ApiConflictError extends Error {
  readonly status = 409;

  /** 要顯示給使用者的說明（優先取後端 ProblemDetails 的 detail，解析失敗才退回呼叫端預設）。 */
  readonly detail: string;

  constructor(detail: string) {
    super(detail);
    this.name = 'ApiConflictError';
    this.detail = detail;
  }
}

/** 這個錯誤是不是「409 衝突」（型別守衛，供呼叫端分支判斷是否顯示 detail）。 */
export function isApiConflictError(error: unknown): error is ApiConflictError {
  return error instanceof ApiConflictError;
}

/**
 * 從 409 回應解析後端 ProblemDetails 的 `detail`。
 *
 * 解析不出來時退回呼叫端給的預設文案——**絕不吞掉 409 本身**：訊息不夠好看只是可惜，
 * 把 409 當成一般失敗才是災難（可能觸發不該發生的樂觀更新回滾以外的副作用，
 * 或讓呼叫端誤判成「純網路錯誤」而不是「操作本身被拒絕」）。
 */
export async function parseConflictDetail(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { detail?: unknown };
    return typeof data.detail === 'string' && data.detail.trim() !== '' ? data.detail : fallback;
  } catch {
    return fallback;
  }
}
