import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Icon/Icon';
import { AccountName } from '@/features/settings/AccountName';
import { useAccountDirectory } from '@/features/settings/useAccountLabels';
import { toMetricsLang } from '@/i18n';
import { etfName, etfSummary, twd } from '@/lib/etf';
import { useUiStore } from '@/store/uiStore';
import type { Trade } from '@/types/trade';
import { shareLabel } from './etfCalendar';
import styles from './InvestmentLot.module.css';

export function InvestmentLot({ lot, onOpen }: { lot: Trade; onOpen: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = toMetricsLang(i18n.language);
  const multi = useUiStore(s => s.activeAccountIds.length > 1);
  const { names } = useAccountDirectory();
  const { cost } = etfSummary([lot]);
  const quantity = shareLabel(lot.qty, lang === 'zh');
  return <button type="button" data-return-focus={lot.id} className={styles.lot} onClick={onOpen}>
    <span>
      <strong>{lot.sym}</strong>
      <small>{etfName(lot.sym, lang)}</small>
      {multi && <small><AccountName entry={names.get(lot.accountId)} /></small>}
    </span>
    <span>
      <strong>{twd(cost, 2)}</strong>
      <small>{quantity} × {twd(lot.entry, 2)}</small>
    </span>
    <Icon name="notebook" size={17} hint={t('journal.openTradeNote', { sym: lot.sym })} />
  </button>;
}
