import { InvestmentModal } from './InvestmentModal';
import { PORTFOLIO } from '@/lib/apiConfig';
import { events, isStrategy, mergeStrategies, rankStrategies, strategyLabel } from '@/lib/strategy';
import { TimePicker } from '@/components/TimePicker/TimePicker';
import { pnlColor } from '@/lib/outcomes';
import { flushSync } from 'react-dom';
import { useId, useMemo, useState, type CSSProperties } from 'react';
import { useIsDemoAccount } from '@/features/auth/useIsDemoAccount';
import { useTranslation } from 'react-i18next';
import { newWriteId } from '@/lib/writeId';
import { Modal } from '@/components/Modal/Modal';
import { useManualForm } from '@/components/ConfirmDialog/useManualForm';
import { ActionButton } from '@/components/Icon/ActionButton';
import { Icon, type IconName } from '@/components/Icon/Icon';
import { useTradeFieldVisibility } from './useTradeFieldVisibility';
import { TradeDeleteDialog } from './TradeDeleteDialog';
import { Dropdown } from '@/components/Dropdown/Dropdown';
import { SingleDatePicker } from '@/components/SingleDatePicker/SingleDatePicker';
import { SegmentedControl } from '@/components/SegmentedControl/SegmentedControl';
import { useUiStore } from '@/store/uiStore';
import { useToastStore } from '@/store/toastStore';
import { useTradeMutations } from '@/features/trades/useTradeMutations';
import { useAverageLoss } from '@/features/trades/useAverageLoss';
import {
  combineLocalDateTime,
  formatR,
  computeTradeFields,
  parseTradeDecimal,
  parseTradeQuantity,
  type TradeFormInput,
  isDifferentLocalDay,
  applyPreferredOrder,
  mostUsedSymbol,
  needsOvernightResolution,
  prefillAccountId,
  sortSymbolsByUsage,
  toLocalTimeInput,
} from '@/lib/tradeForm';
import { isLegacyPnl } from '@/lib/metrics';
import { fmtPrice } from '@/lib/priceFormat';
import { tradeElapsedMs } from '@/lib/tradeTime';
import { buildAccountOptions, findAccountLabel } from '@/lib/accountLabel';
import { findInstrument } from '@/lib/instruments';
import { writeFailureText } from '@/lib/apiError';
import { useTrades } from '@/features/trades/useTrades';
import { useInstruments } from '@/features/instruments/useInstruments';
import { fmtMoneyExact } from '@/lib/format';
import { todayISO } from '@/lib/today';
import { TradeSymbolPicker } from './TradeSymbolPicker';
import { toMetricsLang } from '@/i18n';
import { NAME_TRANSLATIONS } from '@/store/uiStore';
import type { Trade, TradeSide, TradeTimeField } from '@/types/trade';
import styles from './AddEditTradeModal.module.css';

/**
 * 交易備註字元上限。與後端 validator 一致（超過回 400，errors.Notes 帶可顯示的訊息）——
 * 兩邊必須同步，改一邊就要改另一邊。前端擋在使用者打完之前，後端是最後防線。
 */
const TRADE_NOTES_MAX = 200;
type InputKey = 'entry' | 'exit' | 'qty' | 'pnl' | 'charges' | 'entryTime' | 'exitTime';

type Detail = 'time' | 'notes' | 'amounts';

interface Props {
  open: boolean;
  onClose: () => void;
  onSaved?: (trade: Trade) => void;
  /** 編輯模式帶入的交易；null 為新增模式。 */
  editing: Trade | null;
  initialDate?: string | null;
  initialFocus?: TradeTimeField | null;
}

export function AddEditTradeModal(props: Props) {
  if (!props.open) return null;
  if (PORTFOLIO) return (
    <InvestmentModal key={props.editing?.id ?? props.initialDate ?? 'new'} editing={props.editing}
      initialDate={props.initialDate} onClose={props.onClose} />
  );
  return <TradeForm key={props.editing?.id ?? props.initialDate ?? 'new'} {...props} />;
}

function TradeForm({ open, onClose, onSaved, editing, initialDate, initialFocus }: Props) {
  const { t, i18n } = useTranslation();
  const demo = useIsDemoAccount();
  const errorId = useId();
  const countId = useId();
  const [partial, setPartial] = useState<Partial<Record<InputKey, boolean>>>({});
  const detailId = useId();
  const [details, setDetails] = useState<{ active: Detail | null; mounted: Partial<Record<Detail, boolean>> }>({
    active: initialFocus ? 'time' : null,
    mounted: { time: !!initialFocus },
  });
  const { active: detail, mounted } = details;
  function setDetail(active: Detail | null) {
    setDetails(prev => ({ active, mounted: active ? { ...prev.mounted, [active]: true } : prev.mounted }));
  }
  const { formRef, saveDockRef } = useTradeFieldVisibility();
  const tagsList = useUiStore((s) => s.tagsList);
  const activeAccountIds = useUiStore((s) => s.activeAccountIds);
  const platforms = useUiStore((s) => s.platforms);
  const openJournalModal = useUiStore((s) => s.openJournalModal);
  // 平台／帳戶示範名稱依語言顯示（沿用 Topbar 帳戶切換器同一套規則：只有 demo 名稱有中文對照）。
  const displayName = (name: string) => (toMetricsLang(i18n.language) === 'zh' ? (NAME_TRANSLATIONS[name] ?? name) : name);
  // 封存帳戶不給選（避免新資料誤記進去）；編輯舊交易時其原帳戶即使封存也保留。
  const accountOptions = useMemo(
    () =>
      buildAccountOptions(platforms, displayName, {
        excludeArchived: true,
        keepIds: editing ? [editing.accountId] : [],
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- displayName 的行為完全由 i18n.language 決定（已在依賴中），不必列它本身
    [platforms, i18n.language, editing],
  );
  const [requestId] = useState(newWriteId);
  const { create, update } = useTradeMutations();
  const showToast = useToastStore((s) => s.show);
  // R 值即時預覽用（2026-07 改版：R = pnl ÷ 使用者全部歷史平均虧損，不隨帳戶/日期篩選變動）。
  const { data: averageLossData } = useAverageLoss();
  const averageLoss = averageLossData?.averageLoss ?? null;
  const { data: instruments = [], isLoading: loadingSpecs, isPaused: specsPaused, isError: specError, refetch: retrySpecs } = useInstruments();
  const { data: trades = [] } = useTrades(activeAccountIds);
  // 商品選單排序：先套基準偏好序（PREFERRED_SYMBOL_ORDER 八檔在前），
  // 再依使用頻率排——沒有交易紀錄時就是基準序，開始交易後常用者浮到最前。
  const instrumentSymbols = useMemo(
    () => sortSymbolsByUsage(applyPreferredOrder(instruments.map((i) => i.symbol)), trades),
    [instruments, trades],
  );

  // 只在開啟時帶入最常用商品及當時選取的帳戶。背景資料更新、切換版面不會覆蓋草稿。
  const { draft, change, requestExit, confirmation } = useManualForm(() => ({
    accountId: editing?.accountId ?? prefillAccountId(activeAccountIds),
    sym: editing?.sym ?? mostUsedSymbol(trades) ?? '',
    side: editing?.side ?? 'Long' as TradeSide,
    entry: editing ? fmtPrice(editing.entry) : '',
    exit: editing ? fmtPrice(editing.exit) : '',
    qty: String(editing?.qty ?? 1),
    date: editing?.date ?? initialDate ?? todayISO(),
    tag: editing?.tags.find(isStrategy) ?? '',
    market: events.filter(id => editing?.tags.includes(id)),
    extraTags: editing?.tags.filter(isStrategy).slice(1) ?? [],
    pnl: String(editing?.pnl ?? ''),
    charges: String(editing?.charges ?? ''),
    recalculate: false,
    entryTime: editing ? toLocalTimeInput(editing.openedAt) : '',
    exitTime: editing ? toLocalTimeInput(editing.closedAt) : '',
    overnight: !!editing?.openedAt && !!editing.closedAt && isDifferentLocalDay(editing.openedAt, editing.closedAt),
    notes: editing?.notes ?? '',
  }), Object.values(partial).some(Boolean));
  const {
    accountId, sym, side, entry, exit, qty, date, tag, extraTags, market, pnl: pnlOverride, charges: chargesOverride,
    recalculate, entryTime, exitTime, overnight, notes,
  } = draft;
  const [confirmedTerms, setConfirmedTerms] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // 搜尋只過濾選項，不算編輯。
  const [symbolQuery, setSymbolQuery] = useState('');

  // 三種時間輸入情境，只有第三種要擋（邏輯見 lib/tradeForm.needsOvernightResolution，已有測試釘住）：
  // (a) 出場＝進場（如都填 09:30）——不擋。type="time" 是分鐘精度，同分鐘內進出的快速 scalp
  //     是真實存在的交易，0 分鐘在這個精度下是誠實答案，不是編造。我們要防的是「系統發明使用者
  //     沒輸入的數字」（SeededRand／seed 假值那類），不是「使用者自己打的、看起來不合理的值」——
  //     他是自己那筆交易的唯一權威，擋掉等於我們比他更懂他做了什麼。
  // (b) 只填一邊——不擋。進場時段分析只需要 openedAt；持倉時間分析需要兩者皆有，
  //     缺一邊時 computeTradeFields 本就回傳 null（不編造），不需要在這裡額外阻擋。
  // (c) 出場早於進場——歧義（缺日期的 time-only 輸入無法自行表達跨夜）：就地顯示
  //     「隔日平倉」勾選框解歧義；勾了才視為有效跨夜，沒勾就擋住儲存（見 canSave）。
  const timeAmbiguous = needsOvernightResolution(entryTime, exitTime);

  // 目前的 accountId 能不能在帳戶清單裡解到（解不到＝帳戶已被刪除，或清單尚未落地）。
  const accountResolvable = accountOptions.some((o) => o.id === accountId);
  // 編輯模式下「使用者有沒有真的動過帳戶」——這是**全前端唯一**的帳戶變更判準，
  // handleSave 與 canSave 都讀它，不另外各判一次（見 UpdateVars.accountId 的註解）。
  const accountChanged = editing !== null && accountId !== editing.accountId;
  // 帳戶判準（「id 能在 accountOptions 解到」）在新增模式一律生效；編輯模式**只在帳戶被
  // 變更時**生效——否則「帳戶事後被刪除，但這筆交易其他欄位（例如打錯的價格）想修」
  // 這種合法編輯會被永久擋住，而那筆交易的帳戶其實根本不會被送出。
  const accountValid = editing ? (accountChanged ? accountResolvable : true) : accountResolvable;

  const instrument = useMemo(() => findInstrument(sym, instruments), [sym, instruments]);
  const selecting = symbolQuery.trim() !== '';
  // 不可把搜尋中的舊選取或尚未載入規格的 1× 價差當作有效預覽。
  const quantity = parseTradeQuantity(qty);
  const entryPrice = parseTradeDecimal(entry, 8);
  const exitPrice = parseTradeDecimal(exit, 8);
  const pnl = partial.pnl ? null : pnlOverride ? parseTradeDecimal(pnlOverride, 2) : undefined;
  const charges = partial.charges ? null : chargesOverride ? parseTradeDecimal(chargesOverride, 2) : undefined;
  const invalidAmount = pnl === null || charges === null || (charges != null && charges < 0);
  const terms = JSON.stringify([sym, side, entryPrice, exitPrice, quantity]);
  const termsChanged = editing && (sym !== editing.sym || side !== editing.side || entryPrice !== editing.entry
    || exitPrice !== editing.exit || quantity !== editing.qty);
  const needsDecision = termsChanged && confirmedTerms !== terms;

  // 未編輯時間就沿用伺服器的瞬間，包含秒、小數秒、時區與跨日資訊。
  const keepDate = editing && date === editing.date;
  const originalOvernight = !!editing?.openedAt && !!editing.closedAt && isDifferentLocalDay(editing.openedAt, editing.closedAt);
  const openedAt = keepDate && entryTime === toLocalTimeInput(editing.openedAt)
    ? editing.openedAt ?? undefined : combineLocalDateTime(date, entryTime);
  const closedAt = keepDate && exitTime === toLocalTimeInput(editing.closedAt) && overnight === originalOvernight
    ? editing.closedAt ?? undefined : combineLocalDateTime(date, exitTime, overnight ? 1 : 0);
  const reversedTime = openedAt && closedAt && tradeElapsedMs(openedAt, closedAt) < 0;

  const missing = {
    account: !accountValid,
    sym: sym.trim() === '',
    entry: entryPrice === null || entryPrice <= 0,
    exit: exitPrice === null || exitPrice <= 0,
    qty: quantity === null,
    date: date === '',
  };
  const missingRequired = Object.values(missing).some(Boolean);
  // 預覽與送出使用同一份已驗證的值，避免顯示的口數或淨額與儲存結果不同。
  const input: TradeFormInput | null = quantity == null || !entryPrice || !exitPrice
    || missing.entry || missing.exit || invalidAmount || missing.sym ? null : {
      sym, side, entry: entryPrice, exit: exitPrice, qty: quantity, date,
      tags: mergeStrategies(editing?.tags ?? [], [tag, ...extraTags], market),
      pnl: pnl ?? undefined, charges: charges ?? undefined, openedAt, closedAt,
      notes: notes.trim() || null,
      ...(editing ? {
        replaceTimes: true,
        recalculatePnl: recalculate || pnl === undefined || (charges === undefined && editing.charges != null),
      } : {}),
    };
  const specMissing = !instrument && (!editing || pnl == null);
  const computed = input && !selecting && !specMissing ? computeTradeFields(input, instrument, editing ?? undefined) : null;
  const preview = computed?.amountIssue ? null : computed;
  const automatic = input && editing && instrument && !selecting
    ? computeTradeFields({ ...input, pnl: undefined, charges: undefined }, instrument) : null;
  const recalculated = automatic?.amountIssue ? null : automatic;
  const canSave = !demo && !!input && !!preview && !missingRequired && !needsDecision && !reversedTime
    && !partial.entryTime && !partial.exitTime && !(timeAmbiguous && !overnight) && notes.length <= TRADE_NOTES_MAX;

  function chooseAmounts(auto: boolean) {
    if (!editing) return;
    setPartial((previous) => ({ ...previous, pnl: false, charges: false }));
    setConfirmedTerms(terms);
    change({
      recalculate: auto,
      pnl: auto ? '' : String(editing.pnl),
      charges: auto ? '' : String(editing.charges ?? ''),
    });
  }

  // 驗證提示只在使用者嘗試儲存後出現（不在打字途中就滿版紅框）；重開表單歸零。
  const [showErrors, setShowErrors] = useState(false);
  /**
   * 存檔失敗時就地顯示的訊息（null＝沒有失敗）。
   *
   * 舊行為是「送出即關窗」：請求還沒回來表單就關了，失敗時（斷線、500、登入過期、
   * 示範帳號的 403）使用者看到的是「視窗關了、清單沒變」，填的內容也沒了，而畫面上
   * 沒有任何一個字說明發生什麼事。現在改成成功才關窗；失敗就留在表單上、內容原封不動，
   * 把原因寫在 Save 旁邊。
   */
  const [saveError, setSaveError] = useState<string | null>(null);
  // 請求進行中鎖住 Save：成功才關窗之後，表單會在等待期間留在畫面上，連點會送出兩筆。
  const saving = create.isPending === true || update.isPending === true;
  /**
   * Save 不用 disabled 而用 aria-disabled＋onClick 守門：disabled 按鈕點了毫無反應也不可聚焦，
   * 使用者（尤其讀屏）拿不到「為什麼存不了」的訊號——點擊無效的 Save 改為點亮缺漏欄位＋
   * role=alert 訊息（隔日歧義與備註超長已各有自己的就地說明，不重複）。
   */
  const handleSaveAttempt = () => {
    if (!canSave) {
      flushSync(() => setShowErrors(true));
      const target = formRef.current?.querySelector<HTMLElement>(
        '[aria-invalid="true"]:not(:disabled), [data-review-required="true"]',
      );
      // 收合只改變可見性。若錯誤在收合的欄位內，先展開再交給瀏覽器聚焦。
      const group = target?.closest<HTMLElement>('[data-detail]')?.dataset.detail;
      if (group === 'time' || group === 'notes' || group === 'amounts') flushSync(() => setDetail(group));
      target?.focus();
      return;
    }
    handleSave();
  };
  /** 嘗試儲存後，缺漏欄位的標示開關。 */
  const fieldErr = (key: keyof typeof missing) => showErrors && missing[key];

  // 預覽 R：不快取，每次由當下 preview.pnl 與 averageLoss 現算（見 computeR 註解）。
  const previewR = preview ? formatR(preview.pnl, averageLoss) : '—';

  const tagChoices = useMemo(
    () => rankStrategies(editing ? [...editing.tags, ...tagsList] : tagsList, trades),
    [tagsList, editing, trades],
  );

  function selectSymbol(symbol: string) {
    change({ sym: symbol });
    setSymbolQuery('');
  }

  const handleSave = () => {
    if (!canSave || saving || !input) return;
    setSaveError(null);
    const showSaveFailure = (err: unknown) => setSaveError(writeFailureText(err, editing ? 'save' : 'create', (key) => t(key)));
    if (editing) {
      // 帳戶未變更（含「帳戶已被刪除、使用者沒動下拉」）一律不帶 accountId——
      // 後端契約是「不送＝沿用原帳戶」，帶上去只會多一次不必要的歸屬檢查與搬移語意。
      const movedTo = accountChanged ? accountId : undefined;
      update.mutate(
        { id: editing.id, input, accountId: movedTo },
        {
          onSuccess: (trade) => {
            onSaved?.(trade);
            // 搬到目前沒被勾選的帳戶時，交易會從畫面上「消失」——必須點名它去了哪裡，
            // 否則看起來就像存檔把資料弄丟了。
            if (!onSaved && movedTo !== undefined && activeAccountIds.includes(movedTo) === false) {
              showToast(t('toast.tradeMovedToHiddenAccount', {
                account: findAccountLabel(movedTo, platforms, displayName) ?? movedTo,
              }));
            }
            onClose();
          },
          // 失敗不關窗：留在表單上、內容不動，就地顯示原因（見 saveError 的註解）。
          onError: showSaveFailure,
        },
      );
      return;
    }

    // accountId 來自使用者在表單上的選擇（見 accountId state），不再是
    // activeAccountIds[0]——canSave 已擋掉 accountId 為空的情況，這裡不必再判一次。
    // 成功才關窗、失敗留在表單上（同上面的編輯分支）。
    create.mutate({ accountId, input, requestId }, {
      onSuccess: (trade) => {
        onSaved?.(trade);
        if (!onSaved && !activeAccountIds.includes(accountId)) {
          showToast(t('toast.tradeAddedToHiddenAccount', {
            account: findAccountLabel(accountId, platforms, displayName) ?? accountId,
          }));
        }
        onClose();
      },
      onError: showSaveFailure,
    });
  };

  // 編輯模式的「開啟日誌」捷徑：關閉編輯 modal，切到同一筆交易的 Journal（全域 journalModal，
  // 桌面緊湊 modal／手機 sheet 由 JournalModal 自行依寬度切換）。
  const handleOpenJournal = () => {
    if (!editing) return;
    requestExit(() => {
      onClose();
      openJournalModal(editing, 'notes');
    });
  };

  const deleteButton = editing && (
    <ActionButton icon="trash" tone="danger" label={t('tradeForm.delete')} disabled={saving}
      onClick={() => setConfirmingDelete(true)} />
  );

  // 只用帳戶 ID 對應選項。保留已封存帳戶，無法解析時也不能靜默改存至第一個選項。
  const accountMissing = editing !== null && accountResolvable === false;
  // 僅供對話框第一次取焦。編輯時沿用報表指定的欄位，載入規格也不搶走輸入中的焦點。
  const firstField = initialFocus ?? (editing ? null : !accountValid ? 'account' : sym ? 'entry' : 'symbol');
  const accountField = (
    <div className={styles.account}>
      {/* Dropdown 不吃 className：缺漏標示由外層 .fieldInvalid 的後代選擇器染到 trigger */}
      <Dropdown filterIcon="wallet"
        label={t('tradeForm.account')}
        initialFocus={firstField === 'account'}
        invalid={fieldErr('account')}
        describedBy={fieldErr('account') ? errorId : undefined}
        required={!accountMissing}
        options={accountOptions.map((o) => ({ value: o.id, label: o.label }))}
        value={accountResolvable ? accountId : ''}
        onChange={(accountId) => change({ accountId })}
        placeholder={accountMissing ? t('tradeForm.accountMissing') : t('tradeForm.selectAccount')}
      />
    </div>
  );

  // 跨夜部位保留原來的明示選擇，修改時間後也能取消。
  const overnightToggle = (timeAmbiguous || overnight) && (
    <label className={styles.overnightRow} data-hint={t('tradeForm.overnightPosition')}>
      <input type="checkbox" data-check checked={overnight} aria-label={t('tradeForm.overnightPosition')}
        onChange={(e) => change({ overnight: e.target.checked })} />
      {t('tradeForm.nextDayShort')}
    </label>
  );

  const notesOver = notes.length > TRADE_NOTES_MAX;
  const showBooked = preview ? isLegacyPnl(preview) : !!editing && isLegacyPnl(editing);
  const previewText = preview ? fmtMoneyExact(preview.pnl) : '—';
  const previewColor = preview ? pnlColor(preview.pnl) : 'var(--sub)';
  const amountChoice = editing && input && !selecting && (recalculated || needsDecision) && (
    <div className={styles.amountChoice}>
      <div className={styles.actionsRow} role="group" aria-label={recalculated ? t('tradeForm.compare', {
        original: fmtMoneyExact(editing.pnl), next: fmtMoneyExact(recalculated.pnl),
        diff: fmtMoneyExact(recalculated.pnl - editing.pnl),
      }) : t('tradeForm.keep')}>
        <button type="button" data-review-required={!!needsDecision} aria-label={t('tradeForm.keep')}
          aria-description={fmtMoneyExact(editing.pnl)}
          aria-pressed={!needsDecision && pnl === editing.pnl && charges === (editing.charges ?? undefined)}
          onClick={() => chooseAmounts(false)}>
          <Icon name="history" size={18} /> {fmtMoneyExact(editing.pnl)}
        </button>
        {recalculated && (
          <button type="button" aria-label={t('tradeForm.recalculate')} aria-description={fmtMoneyExact(recalculated.pnl)}
            aria-pressed={!needsDecision && pnl === undefined && charges === undefined}
            onClick={() => chooseAmounts(true)}>
            <Icon name="calculate" size={18} /> {fmtMoneyExact(recalculated.pnl)}
          </button>
        )}
        {recalculated && (
          <span className="mono" aria-hidden="true">Δ {fmtMoneyExact(recalculated.pnl - editing.pnl)}</span>
        )}
      </div>
    </div>
  );

  const otherTags = extraTags.length > 0 && (
    <div className={styles.actionsRow}>
      {extraTags.map((value) => (
        <button type="button" key={value} aria-label={t('tradeForm.removeTag', { tag: strategyLabel(value, t) })}
          onClick={() => change({ extraTags: extraTags.filter((v) => v !== value) })}>{strategyLabel(value, t)} <Icon name="close" size={14} /></button>
      ))}
    </div>
  );

  const requiredHint = showErrors ? t('tradeForm.requiredHint') : undefined;
  const priceHint = (value: string, bad: boolean, partial?: boolean) =>
    bad ? value || partial ? t('tradeForm.priceHint') : requiredHint : undefined;
  const errors: Record<InputKey, string | undefined> = {
    entry: priceHint(entry, missing.entry, partial.entry),
    exit: priceHint(exit, missing.exit, partial.exit),
    qty: missing.qty ? t('tradeForm.qtyHint') : computed?.amountIssue ? t('tradeForm.amountRange') : undefined,
    pnl: pnl === null ? t('tradeForm.amountHint') : undefined,
    charges: charges === null || (charges != null && charges < 0) ? t('tradeForm.amountHint') : undefined,
    entryTime: partial.entryTime ? t('tradeForm.timeHint') : undefined,
    exitTime: partial.exitTime ? t('tradeForm.timeHint')
      : timeAmbiguous && !overnight ? t('tradeForm.overnightHint')
      : reversedTime ? t('tradeForm.timeHint') : undefined,
  };
  const inputError = fieldErr('account') || fieldErr('sym') ? requiredHint
    : showErrors && selecting ? t('tradeForm.symbolPending')
    : Object.values(errors).find(Boolean)
      ?? (missingRequired ? requiredHint : undefined)
      ?? (notesOver ? t('tradeForm.noteLimit', { limit: TRADE_NOTES_MAX }) : undefined);
  const inputHint = inputError && (
    <div className={styles.validationHint} id={errorId} role="alert">{inputError}</div>
  );

  const valueField = (name: InputKey) => {
    const value = draft[name];
    const label = t(name === 'pnl' && showBooked ? 'tradeForm.booked' : `tradeForm.${name}`);
    const isTime = name === 'entryTime' || name === 'exitTime';
    const isPrice = name === 'entry' || name === 'exit';
    const isQty = name === 'qty';
    const caption = name === 'pnl' && !showBooked ? t('kpi.netpnl')
      : name === 'charges' ? t('tradeForm.caption.charges')
      : isTime || isQty ? t(`tradeForm.details.${name}`) : label;
    const next = name === 'entry' ? 'exit' : name === 'exit' ? 'qty' : isQty ? 'charges' : null;
    const error = errors[name];
    const help = isQty ? t('tradeForm.qtyHint') : isPrice ? t('tradeForm.priceHint')
      : isTime ? t('tradeForm.timeHelp') : t('tradeForm.amountHint');
    const placeholder = name === 'pnl' ? preview?.pnl.toFixed(2) ?? '0.00'
      : name === 'charges' ? preview?.charges?.toFixed(2) ?? '0.00'
      : isTime ? undefined : isQty ? '0' : '0.00';
    // type=number 在「-」與「3e」等中間狀態會回傳空字串，甚至不觸發 change。
    // 只允許真正留白的選填欄使用自動試算值。
    const inspect = (e: React.SyntheticEvent<HTMLInputElement>) => {
      const bad = e.currentTarget.validity.badInput;
      setPartial((current) => !!current[name] === bad ? current : { ...current, [name]: bad });
    };
    const control = (
      <input
        id={isTime ? errorId + '-' + name : undefined}
        className={styles.input}
        type={isTime ? 'time' : 'number'}
        data-initial-focus={firstField === name || undefined}
        data-trade-field={name}
        inputMode={isTime ? undefined : isQty ? 'numeric' : 'decimal'}
        step={isTime ? undefined : isQty ? 1 : isPrice ? 'any' : '0.01'}
        min={isQty ? 1 : name === 'charges' ? 0 : undefined}
        required={isPrice || isQty}
        placeholder={placeholder}
        aria-label={label}
        aria-invalid={!!error}
        aria-describedby={error && error === inputError ? errorId : undefined}
        aria-description={error && error === inputError ? undefined : error ?? help}
        value={value}
        enterKeyHint={next ? 'next' : name === 'charges' ? 'done' : undefined}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229
            || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
          if (!next && name !== 'charges') return;
          event.preventDefault();
          if (next === 'charges') flushSync(() => setDetail('amounts'));
          if (next) formRef.current?.querySelector<HTMLInputElement>(`[data-trade-field="${next}"]`)?.focus();
          else event.currentTarget.blur();
        }}
        onInput={inspect}
        onBlur={inspect}
        onKeyUp={isTime ? inspect : undefined}
        onChange={(e) => change({ [name]: e.target.value })}
      />
    );
    if (isQty) {
      const step = (delta: -1 | 1) => {
        const value = quantity == null || partial.qty ? null : parseTradeQuantity(String(quantity + delta));
        return (
          <button type="button" disabled={value == null || saving}
            aria-label={t(delta === 1 ? 'tradeForm.increaseQty' : 'tradeForm.decreaseQty')}
            onClick={() => { if (value != null) change({ qty: String(value) }); }}>
            <Icon name={delta === 1 ? 'plus' : 'minus'} size={17} />
          </button>
        );
      };
      return (
        <div className={styles.field}>
          <span className={styles.label} data-hint={label}>
            {caption}
            {value.length > 6 && quantity != null && <span aria-hidden="true" className={styles.qtyReview}>{quantity}</span>}
          </span>
          <div className={styles.stepper} data-long={value.length > 4 || undefined}>
            {step(-1)}
            {control}
            {step(1)}
          </div>
        </div>
      );
    }
    const hint = caption === label ? undefined : label;
    if (isTime) return (
      <div className={styles.field}>
        <div className={styles.timeHeading}>
          <label className={styles.label} data-hint={hint} htmlFor={errorId + '-' + name}>{caption}</label>
          {name === 'exitTime' && overnightToggle}
        </div>
        <TimePicker label={t(name === 'entryTime' ? 'tradeForm.pickEntryTime' : 'tradeForm.pickExitTime')}
          disabled={saving} value={value} onChange={nextTime => {
            setPartial(current => current[name] ? { ...current, [name]: false } : current);
            change({ [name]: nextTime });
          }}>
          {control}
        </TimePicker>
      </div>
    );
    return (
      <label className={styles.field}>
        <span className={styles.label} data-hint={hint}>{caption}</span>
        {control}
      </label>
    );
  };

  const symbolStatus = specsPaused ? t('state.source_paused', { names: t('state.instruments') })
    : loadingSpecs ? t('state.loading')
    : specError && !instruments.length ? t('tradeForm.specError')
    : selecting ? t('tradeForm.symbolPending')
    : sym && !instrument ? t('tradeForm.specUnavailable', { symbol: sym })
    : null;
  const symbolPicker = (
    <TradeSymbolPicker
      symbol={sym}
      symbols={instrumentSymbols}
      query={symbolQuery}
      onQuery={setSymbolQuery}
      onSelect={selectSymbol}
      initialFocus={firstField === 'symbol'}
      invalid={fieldErr('sym') || (showErrors && (selecting || specMissing))}
      describedBy={fieldErr('sym') && !fieldErr('account') ? errorId : undefined}
    >
      <div className={styles.pointValue}>
        {symbolStatus ? (
          <span role={specError ? 'alert' : 'status'}>{symbolStatus}</span>
        ) : instrument ? t('tradeForm.pointValue', { value: instrument.pointValue.toLocaleString('en-US') })
          : t('tradeForm.selectSymbol')}
        {specError && !instruments.length && <ActionButton size="sm" icon="retry" onClick={() => void retrySpecs()} label={t('state.retry')} />}
      </div>
    </TradeSymbolPicker>
  );

  const decisionHint = needsDecision && amountChoice && !inputError && (
    <div className={styles.validationHint} role="alert">{t('tradeForm.choose')}</div>
  );
  const saveMessage = saveError !== null && (
    <div className={styles.validationHint} role="alert">{saveError}</div>
  );
  const directionPicker = (
    <div className={styles.direction}>
      <SegmentedControl showLabels
        label={t('tradeForm.side')}
        value={side}
        onChange={(side) => change({ side })}
        options={[
          { key: 'Long', label: t('side.long'), icon: 'arrowUpRight' },
          { key: 'Short', label: t('side.short'), icon: 'arrowDownRight' },
        ]}
      />
    </div>
  );
  const saveButton = (
    <ActionButton icon="check" tone="primary" label={t('tradeForm.save')} busy={saving}
      size="lg" disabled={demo} aria-disabled={!canSave || saving}
      onClick={handleSaveAttempt} />
  );

  // 首次展開才建立欄位，之後收合仍保留瀏覽器未輸完的數字。驗證時一併建立，讓舊資料錯誤也能被聚焦。
  function detailButton(key: Detail, icon: IconName, filled: boolean, invalid: boolean) {
    const caption = key === 'notes' ? t('tradeForm.notes') : t(`tradeForm.details.${key}`);
    const label = key === 'amounts' ? t('tradeForm.details.adjust') : caption;
    const expanded = detail === key;
    return (
      <button type="button" aria-expanded={expanded} aria-controls={detailId + key}
        aria-label={label} data-hint={label} data-filled={filled || undefined} data-error={invalid || undefined}
        aria-description={invalid ? inputError : filled ? t('tradeForm.details.hasData') : undefined}
        onClick={() => {
          flushSync(() => setDetail(expanded ? null : key));
          if (expanded) return;
          const group = document.getElementById(detailId + key);
          const first = group?.querySelector<HTMLElement>('[aria-invalid="true"]')
            ?? group?.querySelector<HTMLElement>('input, textarea');
          first?.focus({ preventScroll: true });
        }}>
        <Icon name={icon} size={17} /><span>{caption}</span>
      </button>
    );
  }

  const notice = inputHint || saveMessage || decisionHint || null;
  const previewContent = (
    <div className={styles.preview} aria-live="polite" aria-atomic="true">
      <div className={styles.result}>
        <span className={styles.summary}>
          {showBooked ? t('tradeForm.booked') : t('kpi.netpnl')}
          {!selecting && sym && <span className={styles.summarySymbol}>{sym}</span>}
          {preview && previewR !== '—' && <span>{previewR}</span>}
        </span>
        <strong style={{ color: previewColor, '--length': previewText.length } as CSSProperties}>
          {previewText}
        </strong>
      </div>
      <div className={styles.breakdown}>
        {notice ?? <>
          {preview && instrument && <span>{t('tradeForm.breakdown', {
            gross: fmtMoneyExact(preview.grossPnl),
            fees: preview.charges == null ? '—' : '$' + preview.charges.toFixed(2),
          })}</span>}
          {preview?.pnlSource === 'provided' && <span>{t('tradeForm.provided')}</span>}
          {preview && showBooked && <span>{t('tradeForm.legacy')}</span>}
        </>}
      </div>
    </div>
  );

  const footer = (
    <div className={styles.dock} ref={saveDockRef}>
      {previewContent}
      {saveButton}
    </div>
  );

  return (
    <Modal
      open={open}
      onClose={() => { if (!saving) requestExit(onClose); }}
      title={
        editing ? (
          <span className={styles.titleRow}>
            {t('tradeForm.editTitle')}
            {deleteButton}
            <ActionButton icon="notebook" tone="soft" label={t('tradeForm.openJournal')}
              size="sm" disabled={saving} onClick={handleOpenJournal} />
          </span>
        ) : (
          t('tradeForm.addTitle')
        )
      }
      subtitle={demo && t('shell.demoShort')}
      footer={footer}
      stickyFooter
      width={568}
    >
      <div className={styles.form} ref={formRef}>
        <div className={styles.context}>
          {accountField}
          <div className={styles.date}>
            <Icon name="calendar" size={16} hint={t('tradeForm.date')} />
            <SingleDatePicker
              value={date}
              onChange={(date) => change({ date })}
              triggerClassName={styles.dateButton}
              placeholder={t('tradeForm.date')}
            />
          </div>
        </div>
        <div className={styles.market}>
          {symbolPicker}
          {directionPicker}
        </div>
        <div className={styles.prices}>
          {valueField('entry')}
          <Icon name="arrowRight" size={17} className={styles.to} />
          {valueField('exit')}
          {valueField('qty')}
        </div>
        {editing && <div className={styles.decision}>{amountChoice}</div>}
        <div className={styles.tools} role="group" aria-label={t('tradeForm.details.additional')}>
          {detailButton('time', 'clock', !!(entryTime || exitTime), !!(errors.entryTime || errors.exitTime))}
          <div className={styles.tag} data-filled={!!(tag || extraTags.length) || undefined}>
            <Dropdown
              filterIcon="tags"
              label={t('tradeForm.tag')}
              triggerText={!tag ? t('tradeForm.tag') : undefined}
              options={[
                { value: '', label: t(extraTags.length ? 'tradeForm.noPrimaryTag' : 'tradeForm.noTag') },
                ...tagChoices.map((value) => ({ value, label: strategyLabel(value, t) })),
              ]}
              value={tag}
              onChange={(tag) => change({ tag, extraTags: extraTags.filter(value => value !== tag) })}
            />
          </div>
          <div className={styles.tag} data-filled={!!market.length || undefined}>
            <Dropdown filterIcon="calendar" label={t('gallery.market')}
              triggerText={!market.length ? t('gallery.market') : undefined}
              options={['', ...events, events.join('+')].map(value => ({ value, label: value
                ? value.split('+').map(key => strategyLabel(key, t)).join(' · ') : t('gallery.none') }))}
              value={events.filter(id => market.includes(id)).join('+')}
              onChange={value => change({ market: value ? value.split('+') : [] })} />
          </div>
          {detailButton('notes', 'pencil', !!notes.trim(), notesOver)}
          {detailButton('amounts', 'sliders', !!(pnlOverride || chargesOverride), invalidAmount)}
        </div>
        {otherTags}
        <div className={styles.detail} id={detailId + 'time'} data-detail="time" hidden={detail !== 'time'}>
          {(mounted.time || showErrors) && <>{valueField('entryTime')}{valueField('exitTime')}</>}
        </div>
        <div className={styles.detail} id={detailId + 'amounts'} data-detail="amounts" hidden={detail !== 'amounts'}>
          {(mounted.amounts || showErrors) && <>{valueField('pnl')}{valueField('charges')}</>}
        </div>
        <div className={styles.detail} id={detailId + 'notes'} data-detail="notes" hidden={detail !== 'notes'}>
          {(mounted.notes || showErrors) && <>
            <textarea
              data-trade-field="notes"
              className={styles.notesInput}
              rows={2}
              value={notes}
              placeholder={t('tradeForm.notesPlaceholder')}
              onChange={(e) => change({ notes: e.target.value })}
              aria-label={t('tradeForm.notes')}
              aria-describedby={countId}
              aria-invalid={notesOver}
            />
            <div id={countId} className={styles.notesCount} data-error={notesOver}>{notes.length} / {TRADE_NOTES_MAX}</div>
          </>}
        </div>
      </div>

      {confirmation}
      {confirmingDelete && editing && (
        <TradeDeleteDialog
          trade={editing}
          onDeleted={() => { setConfirmingDelete(false); onClose(); }}
          onCancel={() => setConfirmingDelete(false)}
        />
      )}
    </Modal>
  );
}
