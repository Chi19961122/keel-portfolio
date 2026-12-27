// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { useUiStore } from './uiStore';

describe('uiStore — 當日頁', () => {
  beforeEach(() => {
    useUiStore.setState({ tab: 'calendar', dayPageDate: null, journalPageTrade: null, journalPageGuard: null });
  });

  it('openDayPage／closeDayPage：只動 dayPageDate，來源分頁 tab 不變（關閉即回來源分頁）', () => {
    useUiStore.getState().openDayPage('2026-10-20');
    expect(useUiStore.getState().dayPageDate).toBe('2026-10-20');
    expect(useUiStore.getState().tab).toBe('calendar');

    useUiStore.getState().closeDayPage();
    expect(useUiStore.getState().dayPageDate).toBeNull();
    expect(useUiStore.getState().tab).toBe('calendar');
  });

  it('前後一天導覽：openDayPage 直接換日期', () => {
    useUiStore.getState().openDayPage('2026-10-20');
    useUiStore.getState().openDayPage('2026-10-21');
    expect(useUiStore.getState().dayPageDate).toBe('2026-10-21');
  });

  it('當日頁跨月換日不改原本的月曆選取，切換身分會清空', () => {
    const ui = useUiStore.getState();
    ui.openDayPage('2026-10-31');
    ui.openDayPage('2026-11-01');
    expect(useUiStore.getState().calendarSelectedDate).toBe('2026-10-31');
    ui.resetPageState();
    expect(useUiStore.getState().calendarSelectedDate).toBeNull();
  });

  it('跨頁保留補寫日，清除工作階段時不帶到下一位使用者', () => {
    const ui = useUiStore.getState();
    ui.setJournalWritingDate('2026-12-07');
    ui.setTab('settings');
    ui.setTab('journal');
    expect(useUiStore.getState().journalWritingDate).toBe('2026-12-07');
    ui.resetPageState();
    expect(useUiStore.getState().journalWritingDate).toBeNull();
  });

  it('補登指定日期只用於本次新增，關閉、編輯或從其他分頁新增不沿用', () => {
    const ui = useUiStore.getState();
    ui.openTradeModal(null, '2026-10-02');
    expect(useUiStore.getState().tradeModalDate).toBe('2026-10-02');
    ui.closeTradeModal();
    expect(useUiStore.getState().tradeModalDate).toBeNull();
    ui.openTradeModal(null);
    expect(useUiStore.getState().tradeModalDate).toBeNull();
  });

  it('setTab 一併關閉當日頁——點導覽列不能被卡在當日頁', () => {
    useUiStore.getState().openDayPage('2026-10-20');
    useUiStore.getState().setTab('reports');
    expect(useUiStore.getState().tab).toBe('reports');
    expect(useUiStore.getState().dayPageDate).toBeNull();
  });
});
