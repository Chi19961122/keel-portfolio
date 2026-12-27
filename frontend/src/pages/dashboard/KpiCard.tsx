import { SolAmount } from '@/components/SolDial/SolAmount';
import { StatMark } from '@/components/StatMark/StatMark';
import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { DonutRing } from '@/components/DonutRing/DonutRing';
import { Icon, type IconName } from '@/components/Icon/Icon';
import styles from './KpiCard.module.css';

export interface KpiCardVM {
  key: string;
  label: string;
  caption?: string;
  icon?: IconName;
  allTime?: boolean;
  value: string;
  valueColor: 'ink' | 'green' | 'red';
  ringFraction?: number;
  neutralFraction?: number;
  note?: string;
  avgWinText?: string;
  avgLossText?: string;
  /** 有值時卡片可點擊（例：Dashboard 的 Net Cashflow 卡點擊切到 Funding 分頁）。 */
  onClick?: () => void;
  /** 可點卡常駐提示文字，搭配箭頭讓觸控與鍵盤也能發現。 */
  actionHint?: string;
}

/** 畫面僅顯示符號或短名，讀屏與自訂清單沿用完整的指標名稱。 */
export function KpiLabel({ vm }: { vm: KpiCardVM }) {
  if (vm.icon) return <StatMark icon={vm.icon} label={vm.label} />;
  if (vm.caption && vm.caption !== vm.label) return <abbr aria-label={vm.label}>{vm.caption}</abbr>;
  return vm.label;
}

export function KpiNote({ vm }: { vm: KpiCardVM }) {
  return vm.allTime && vm.note ? <StatMark icon="infinity" label={vm.note} /> : vm.note;
}

/** 字首與金額共用一個停留區，讀屏也能辨別 W、L 各自的用途。 */
export function AverageAmount({ side, amount = '—', labelClass }: {
  side: 'win' | 'loss';
  amount?: string;
  labelClass: string;
}) {
  const { t } = useTranslation();
  const win = side === 'win';
  const label = t(win ? 'kpi.avgWin' : 'kpi.avgLoss');
  const color = amount === '—' ? 'var(--sub)' : win ? 'var(--green)' : 'var(--red)';
  return (
    <span data-hint={label}>
      <abbr className={labelClass} aria-label={label}>{t(win ? 'kpi.avgWinShort' : 'kpi.avgLossShort')}</abbr>
      <span style={{ color }}>{amount}</span>
    </span>
  );
}

export function KpiCard({
  vm,
  compact = false,
  rowStart = false,
}: {
  vm: KpiCardVM;
  compact?: boolean;
  /** 桌面兩行排列（T-903）：此卡是該行第一張，去左 hairline／內距。 */
  rowStart?: boolean;
}) {
  const valueColorVar =
    vm.valueColor === 'green' ? 'var(--green)' : vm.valueColor === 'red' ? 'var(--red)' : 'var(--ink)';
  const valueStyle = { color: valueColorVar, '--digits': Math.max(1, vm.value.length) } as CSSProperties;

  // 精簡版（手機 Reports，照設計稿 05 的小 tile）：僅標籤＋數值，無環、無賺賠比列。
  if (compact) {
    const Tile = vm.onClick ? 'button' : 'div';
    return (
      <Tile className={`${styles.cardCompact} ${vm.onClick ? styles.cardClickable : ''}`}
        onClick={vm.onClick} type={vm.onClick ? 'button' : undefined}
        aria-label={vm.onClick ? [vm.label, vm.value, vm.actionHint].join(' ') : undefined}>
        <div className={styles.labelCompact}>
          <KpiLabel vm={vm} />{vm.onClick && <Icon name="chevronRight" size={11} />}
        </div>
        <div className={styles.valueCompact} style={valueStyle}>
          {vm.value}
        </div>
        {vm.note && <div className={styles.note}><KpiNote vm={vm} /></div>}
      </Tile>
    );
  }

  const content = (
    <>
      <div className={styles.label}><KpiLabel vm={vm} />{vm.onClick && <Icon name="chevronRight" size={13} />}</div>

      <div className={styles.valueRow}>
        <div className={styles.figure}>
          <div className={styles.value} style={valueStyle}><SolAmount text={vm.value} /></div>
        </div>
        {vm.ringFraction != null && <DonutRing label={vm.label} fraction={vm.ringFraction} neutralFraction={vm.neutralFraction} />}
      </div>

      {!vm.avgWinText && (
        <div className={styles.note}>
          <KpiNote vm={vm} />
        </div>
      )}
      {vm.avgWinText && (
        <div className={styles.avgWl}>
          <AverageAmount side="win" amount={vm.avgWinText} labelClass={styles.avgWlTag} />
          <AverageAmount side="loss" amount={vm.avgLossText} labelClass={styles.avgWlTag} />
        </div>
      )}
    </>
  );

  const rowStartClass = rowStart ? styles.rowStart : '';

  if (vm.onClick) {
    return (
      <button
        type="button"
        className={`${styles.card} ${styles.cardClickable} ${rowStartClass}`}
        onClick={vm.onClick}
        aria-label={[vm.label, vm.value, vm.note, vm.actionHint].filter(Boolean).join(' ')}
      >
        {content}
      </button>
    );
  }

  return <div className={`${styles.card} ${rowStartClass}`}>{content}</div>;
}
