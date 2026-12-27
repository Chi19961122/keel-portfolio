import type { CSSProperties } from 'react';
import { Icon } from '@/components/Icon/Icon';
import { DonutRing } from '@/components/DonutRing/DonutRing';
import { AverageAmount, KpiLabel, KpiNote, type KpiCardVM } from './KpiCard';
import styles from './Dashboard.module.css';

/** 手機與桌面共用可見卡片。收起損益主卡後，仍被勾選的餘額和回撤回到清單。 */
export function MobileMetrics({ cards }: { cards: KpiCardVM[] }) {
  const main = cards.find((item) => item.key === 'netpnl');
  const secondary = main ? cards.filter((item) => item.key === 'balance' || item.key === 'maxdd') : [];
  const others = cards.filter((item) => item !== main && !secondary.includes(item));
  const split = secondary.length === 1;
  return (
    <div className={styles.mKpi}>
      {main && (
        <div className={`${styles.mHero} ${split ? styles.splitHero : ''}`}>
          <div>
            <div className={styles.mHeroLabel}><KpiLabel vm={main} /></div>
            <div className={`${styles.mHeroValue} mono`}
              style={{ color: `var(--${main.valueColor})`, '--digits': main.value.length } as CSSProperties}>
              {main.value}
            </div>
          </div>
          {secondary.length > 0 && (
            <div className={styles.mHeroSub}>
              {secondary.map((item) => {
                const Body = item.onClick ? 'button' : 'div';
                return (
                  <Body key={item.key} onClick={item.onClick} className={styles.subMetric}
                    aria-label={item.onClick ? [item.label, item.value, item.note, item.actionHint].filter(Boolean).join(' ') : undefined}>
                    <span className={styles.mHeroSubLabel}>
                      <KpiLabel vm={item} />
                      {item.actionHint && <Icon name="chevronRight" size={13} />}
                    </span>
                    <span className={`${styles.mHeroSubValue} mono`} style={{ color: `var(--${item.valueColor})`, '--digits': item.value.length } as CSSProperties}>
                      {item.value}
                    </span>
                    {item.note && <span className={styles.mCardNote}><KpiNote vm={item} /></span>}
                  </Body>
                );
              })}
            </div>
          )}
        </div>
      )}
      {others.length > 0 && (
        <div className={styles.mCards}>
          {others.map((vm) => {
            const Body = vm.onClick ? 'button' : 'div';
            const wide = vm.key === 'avgwl';
            return (
              <Body key={vm.key} onClick={vm.onClick}
                aria-label={vm.onClick ? [vm.label, vm.value, vm.note, vm.actionHint].filter(Boolean).join(' ') : undefined}
                className={`${styles.mCard} ${wide ? styles.mCardFull : ''}`}>
                <span className={styles.mCardInfo}>
                  <span className={styles.mCardLabel}><KpiLabel vm={vm} /></span>
                  <span className={`${styles.mCardValue} mono`} style={{ color: `var(--${vm.valueColor})`, '--digits': vm.value.length } as CSSProperties}>
                    {vm.value}
                  </span>
                  {vm.note && <span className={styles.mCardNote}><KpiNote vm={vm} /></span>}
                  {vm.avgWinText && (
                    <span className={`${styles.mCardRatio} mono`}>
                      <AverageAmount side="win" amount={vm.avgWinText} labelClass={styles.mCardWlTag} />
                      <span className={styles.mCardSep}>/</span>
                      <AverageAmount side="loss" amount={vm.avgLossText} labelClass={styles.mCardWlTag} />
                    </span>
                  )}
                </span>
                {vm.actionHint && <span className={styles.mCardAction}><Icon name="chevronRight" size={15} /></span>}
                {vm.ringFraction != null && <DonutRing label={vm.label} fraction={vm.ringFraction} neutralFraction={vm.neutralFraction} size={38} />}
              </Body>
            );
          })}
        </div>
      )}
    </div>
  );
}
