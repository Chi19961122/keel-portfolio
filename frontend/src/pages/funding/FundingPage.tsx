import { FoldScale } from '@/components/SolDial/FoldScale';
import { SolAmount } from '@/components/SolDial/SolAmount';
import { AppliedFilters, type AppliedFilter } from '@/components/AppliedFilters/AppliedFilters';
import { FilterSelect } from '@/components/FilterSelect/FilterSelect';
import { loadIssue } from '@/lib/loadIssue';
import { useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocalDate } from '@/lib/useLocalDate';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { SearchField } from '@/components/SearchField/SearchField';
import { SegmentedControl } from '@/components/SegmentedControl/SegmentedControl';
import { useSavedRecord } from '@/components/SavedRecord/useSavedRecord';
import { TransactionDeleteDialog } from './TransactionDeleteDialog';
import { Icon, type IconName } from '@/components/Icon/Icon';
import { ActionButton } from '@/components/Icon/ActionButton';
import { PageHeading } from '@/components/PageHeading/PageHeading';
import { PageLoadState } from '@/components/QueryState/QueryState';
import { useTransactions } from '@/features/transactions/useTransactions';
import { useAccountDirectory } from '@/features/settings/useAccountLabels';
import { AccountName } from '@/features/settings/AccountName';
import { pnlColor, pnlTone } from '@/lib/outcomes';
import { useUiStore, NAME_TRANSLATIONS } from '@/store/uiStore';
import {
  buildAccountLookup, computeFundingKpis, filterTransactions, fundingMonths, groupTransactions,
  type FundingFilters, type FundingGroupBy,
} from '@/lib/funding';
import { fmtFullDate, fmtMoneyExact, fmtMonthYear, fmtPct, fmtShortDate } from '@/lib/format';
import { toMetricsLang } from '@/i18n';
import { TRANSACTION_TYPES, type AccountTransaction, type TransactionType } from '@/types/transaction';
import styles from './FundingPage.module.css';

/** 'yyyy-MM' → 語言化的月份標題（沿用 lib/format.fmtMonthYear）。 */
function monthGroupLabel(key: string, lang: 'en' | 'zh'): string {
  const [y, m] = key.split('-').map(Number);
  return fmtMonthYear(y, (m || 1) - 1, lang);
}

const categoryIcons: Record<TransactionType, IconName> = {
  eval_fee: 'target', activation_fee: 'key', reset_fee: 'retry', subscription_fee: 'calendar', payout: 'cashIn',
};

const noFilters: FundingFilters = { month: '', type: '', query: '' };

interface Props {
  quickAddRef: Ref<() => void>;
  onOpen: (transaction: AccountTransaction | null, initialType?: TransactionType) => void;
  saved: AccountTransaction | null;
  dismissSaved: () => void;
}

export function FundingPage({ quickAddRef, onOpen, saved, dismissSaved }: Props) {
  const { t, i18n } = useTranslation();
  // 跨年時，今年省略年份的帳目改為顯示完整日期。
  useLocalDate();
  const compact = useMediaQuery('(max-width: 900px)');
  const isZh = toMetricsLang(i18n.language) === 'zh';
  const dateLang = isZh ? 'zh' : 'en';
  const platforms = useUiStore((s) => s.platforms);
  const activeAccountIds = useUiStore((s) => s.activeAccountIds);
  // 與全站一致跟隨 Topbar 帳戶選取（Dashboard Net Cashflow 卡同一資料範圍，兩頁數字才會一致）；
  // 本頁的 firm／帳戶／月份分組是選取範圍內的顯示分組，不取代帳戶篩選。
  const transactionsQuery = useTransactions(activeAccountIds);
  const { data: transactions = [] } = transactionsQuery;
  const issue = loadIssue({ [t('state.funding')]: transactionsQuery });
  const { names, labels: accounts } = useAccountDirectory();
  const account = (id: string) => accounts.get(id) ?? t('funding.accountMissing');

  const [filters, setFilters] = useState(noFilters);
  // 頁首及頁內的加號都沿用明確的帳目類別。搜尋和歷史月份不帶入新帳目。
  const add = () => onOpen(null, filters.type && filters.type !== 'costs' ? filters.type : undefined);
  useImperativeHandle(quickAddRef, () => add);
  const [expanded, setExpanded] = useState(false);
  const monthInput = useRef<HTMLButtonElement>(null);
  const filterButton = useRef<HTMLButtonElement>(null);
  const [groupBy, setGroupBy] = useState<FundingGroupBy>('none');
  const [deleting, setDeleting] = useState<AccountTransaction | null>(null);

  const lookup = useMemo(() => buildAccountLookup(platforms), [platforms]);
  const months = useMemo(() => fundingMonths(transactions, filters.month), [transactions, filters.month]);
  const rows = useMemo(() => filterTransactions(transactions, filters, accounts), [transactions, filters, accounts]);
  const kpis = useMemo(() => computeFundingKpis(rows), [rows]);
  const groups = useMemo(() => groupTransactions(rows, groupBy, lookup), [rows, groupBy, lookup]);
  const applied: AppliedFilter[] = [];
  if (filters.month) applied.push({
    field: t('funding.month'), value: monthGroupLabel(filters.month, dateLang), icon: 'calendar',
    clear: () => setFilters(f => ({ ...f, month: '' })),
  });
  if (filters.type) applied.push({
    field: t('funding.filterType'),
    value: filters.type === 'costs' ? t('funding.costs') : t(`funding.type.${filters.type}`),
    icon: filters.type === 'costs' ? 'cashOut' : categoryIcons[filters.type],
    clear: () => setFilters(f => ({ ...f, type: '' })),
  });
  if (filters.query.trim()) applied.push({
    field: t('funding.search'), value: filters.query.trim(), icon: 'search',
    clear: () => setFilters(f => ({ ...f, query: '' })),
  });
  const filtered = applied.length > 0;
  const collapsed = compact && !expanded;
  const clear = () => {
    setFilters(noFilters);
    (collapsed ? filterButton : monthInput).current?.focus();
  };
  const receipt = useSavedRecord({
    saved, dismissSaved, title: t('funding.saved'),
    detail: saved ? [account(saved.accountId), fmtFullDate(saved.occurredOn, dateLang), fmtMoneyExact(saved.amount)].join(' · ') : '',
    filters, cleared: noFilters, change: setFilters, rows, ready: !issue && !transactionsQuery.isFetching,
    excluded: !!saved && !filterTransactions([saved], filters, accounts).length,
    controls: collapsed ? filterButton : monthInput,
  });
  const amount = (n: number) => filtered && !rows.length ? '—' : fmtMoneyExact(n);

  const displayName = (name: string) => (isZh ? (NAME_TRANSLATIONS[name] ?? name) : name);
  const groupLabel = (group: { key: string; label: string }) =>
    groupBy === 'month'
      ? monthGroupLabel(group.key, dateLang)
      : groupBy === 'account' ? account(group.key) : displayName(group.label);

  // 單戶時頁首已顯示帳戶。多戶查詢仍按每列實際歸屬呈現，避免把篩選結果誤認為單戶。
  const single = activeAccountIds.length === 1 && accounts.has(activeAccountIds[0])
    && rows.every(tx => tx.accountId === activeAccountIds[0]);
  const showAccount = !single && groupBy !== 'account';
  const showNote = transactions.some(tx => tx.note);

  const grouping = (
    <SegmentedControl
      size="sm"
      label={t('funding.groupBy')}
      value={groupBy}
      onChange={setGroupBy}
      options={[
        { key: 'none', icon: 'list', label: t('funding.groupNone') },
        { key: 'firm', icon: 'building', label: t('funding.groupFirm') },
        { key: 'account', icon: 'wallet', label: t('funding.groupAccount') },
        { key: 'month', icon: 'calendar', label: t('funding.groupMonth') },
      ]}
    />
  );
  const flows = [
    { type: 'costs', icon: 'cashOut', title: t('funding.totalCost'), caption: t('funding.groupFees'), value: -kpis.totalCost },
    { type: 'payout', icon: 'cashIn', title: t('funding.totalPayout'), caption: t('funding.groupPayouts'), value: kpis.totalPayout },
  ] as const;

  const category = (tx: AccountTransaction) => (
    <span className={styles.category} data-hint={t(`funding.type.${tx.type}`)} data-income={tx.type === 'payout' || undefined}>
      <Icon name={categoryIcons[tx.type]} size={17} />
      <span className="sr-only">{t(`funding.type.${tx.type}`)}</span>
      {tx.type !== 'payout' && <span aria-hidden="true">{t(`funding.shortType.${tx.type}`)}</span>}
    </span>
  );

  const actions = (tx: AccountTransaction) => {
    const detail = [account(tx.accountId), fmtFullDate(tx.occurredOn, dateLang), t(`funding.type.${tx.type}`), fmtMoneyExact(tx.amount)].join(' · ');
    return (
      <div className={styles.actions}>
        {tx.id === receipt.id && receipt.restoreButton}
        <ActionButton label={t('common.edit')} icon="pencil" size="sm"
          ref={tx.id === receipt.id ? receipt.edit : undefined} aria-description={detail}
          onClick={(e) => { e.stopPropagation(); onOpen(tx); }} />
        <ActionButton label={t('common.delete')} icon="trash" size="sm" tone="danger" aria-description={detail}
          onClick={(e) => { e.stopPropagation(); setDeleting(tx); }} />
      </div>
    );
  };

  if (issue) return <>{receipt.notice}<PageLoadState issue={issue} /></>;

  return (
    <div className={styles.page}>
      <PageHeading scene="funding" title={t('funding.title')} detail={
        <span className={styles.scope} role="status" data-hint={t(filtered ? 'funding.filtered' : 'funding.allTime')}>
          <Icon name={filtered ? 'filter' : 'list'} size={16} />
          <span className="sr-only">{t(filtered ? 'funding.filtered' : 'funding.allTime')} · {t('funding.count', { count: rows.length })}</span>
          <span aria-hidden="true" className="mono">{rows.length}</span>
        </span>
      }>
        {compact && (
          <ActionButton ref={filterButton} icon="sliders" label={t('funding.filterToggle')} tone="soft"
            count={applied.length} aria-expanded={expanded} aria-controls="funding-filters"
            onClick={() => setExpanded(!expanded)} />
        )}
        <ActionButton icon="plus" label={t('funding.addTransaction')} className={styles.addBtn}
          tone="primary" size="lg" onClick={add} />
      </PageHeading>
      {receipt.notice}
      <div className={styles.kpiRow} role="group" aria-label={t('funding.totals')}>
        <div className={styles.metric}>
          <span className={styles.caption}>
            <Icon name="wallet" hint={t('funding.netCashflow')} size={17} /><span aria-hidden="true">{t('funding.groupNet')}</span>
            <span className="sr-only">{t('funding.netCashflow')}</span>
          </span>
          <span className={styles.value} data-tone={pnlTone(kpis.netCashflow)}><SolAmount text={amount(kpis.netCashflow)} /></span>
        </div>
        {flows.map(({ type, icon, title, caption, value }) => (
          <button key={type} type="button" className={styles.metric} aria-pressed={filters.type === type}
            aria-label={title} aria-description={amount(value)}
            onClick={() => setFilters(f => ({ ...f, type: f.type === type ? '' : type }))}>
            <span className={styles.caption}>
              <Icon name={icon} size={18} />{caption}
              <Icon className={styles.indicator} name={filters.type === type ? 'checkCircle' : 'filter'} size={15} />
            </span>
            <data className={styles.value} data-tone={pnlTone(value)}
              value={filtered && rows.length === 0 ? '' : value}><SolAmount text={amount(value)} /></data>
            <FoldScale value={value} maximum={Math.max(kpis.totalCost, kpis.totalPayout)}
              active={filters.type === type} />
          </button>
        ))}
        <div className={styles.metric}>
          {filtered ? (
            <>
              <span className={styles.caption}><Icon name="list" size={17} />{t('funding.matched')}</span>
              <span className={styles.value}>{rows.length} / {transactions.length}</span>
            </>
          ) : (
            <>
              <span className={styles.caption} data-hint={t('funding.roiLabel')}><Icon name="pie" size={17} />{t('funding.roi')}</span>
              <span className={styles.value} data-tone={pnlTone(kpis.roi ?? 0)}>
                {kpis.roi == null ? '—' : fmtPct(kpis.roi * 100)}
              </span>
              {kpis.roi == null && <span className={styles.note}>{t('funding.noCost')}</span>}
            </>
          )}
        </div>
      </div>
      <div className={styles.toolbar}>
        {compact && grouping}
        <div className={styles.filterBar} hidden={collapsed && !filtered}>
          <div id="funding-filters" className={styles.filters} hidden={collapsed}>
            <FilterSelect icon="calendar" inputRef={monthInput} label={t('funding.month')} all={t('funding.allMonths')}
              options={months.map(month => ({ value: month, label: monthGroupLabel(month, dateLang) }))}
              value={filters.month} onChange={(month) => setFilters({ ...filters, month })} />
            <FilterSelect icon="filter" label={t('funding.filterType')} all={t('funding.allTypes')}
              options={[
                { value: 'costs', label: t('funding.costs') },
                ...TRANSACTION_TYPES.map(type => ({ value: type, label: t(`funding.type.${type}`) })),
              ]}
              value={filters.type} onChange={(type) => setFilters({ ...filters, type: type as FundingFilters['type'] })} />
            <SearchField label={t('funding.search')}
              description={t('funding.searchHint')} value={filters.query}
              onChange={(query) => setFilters({ ...filters, query })} />
          </div>
          {collapsed && filtered && (
            <div className={styles.applied}>
              <AppliedFilters filters={applied} label={t('funding.filterToggle')} trigger={filterButton} />
            </div>
          )}
          <span className={styles.reset}>
            {filtered && <ActionButton label={t('funding.reset')} icon="reset" onClick={clear} />}
          </span>
        </div>
        {!compact && grouping}
      </div>

      {groups.length === 0 && <div className={styles.empty}>{t(filtered ? 'funding.noMatch' : 'funding.empty')}</div>}

      {groups.map((group) => (
        <section key={group.key} className={styles.group} aria-label={groupBy === 'none' ? t('funding.entries') : groupLabel(group)}>
          {groupBy !== 'none' && (
            <div className={styles.groupHeader}>
              <div className={styles.groupInfo}>
                <h2 className={styles.groupLabel}>{groupLabel(group)}</h2>
                <span>{t('funding.count', { count: group.transactions.length })}</span>
              </div>
              <dl className={styles.subtotals}>
                {([
                  ['groupFees', -group.kpis.totalCost],
                  ['groupPayouts', group.kpis.totalPayout],
                  ['groupNet', group.kpis.netCashflow],
                ] as const).map(([key, n]) => (
                  <div key={key}>
                    <dt>{t(`funding.${key}`)}</dt>
                    <dd className="mono" style={{ color: pnlColor(n) }}>{fmtMoneyExact(n)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}

          {compact ? (
            <ul className={styles.cardList}>
              {group.transactions.map((tx) => (
                <li key={tx.id} data-located={receipt.id === tx.id || undefined} className={styles.txCard} onClick={() => onOpen(tx)}>
                  <div className={styles.txCardTop}>
                    <time dateTime={tx.occurredOn} className="mono">{fmtShortDate(tx.occurredOn, dateLang)}</time>
                    {category(tx)}
                    <strong className="mono" style={{ color: pnlColor(tx.amount) }}>{fmtMoneyExact(tx.amount)}</strong>
                  </div>
                  <div className={styles.txCardMeta}>
                    <div>
                      {showAccount && <span><AccountName entry={names.get(tx.accountId)} fallback={t('funding.accountMissing')} /></span>}
                      {tx.note && <div className={styles.note}>{tx.note}</div>}
                    </div>
                    {actions(tx)}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className={styles.tableCard}>
              <table className={styles.table}>
                <colgroup>
                  <col className={styles.dateCol} />
                  {showAccount && <col className={styles.accountCol} />}
                  <col className={styles.typeCol} />
                  <col className={styles.moneyCol} />
                  {showNote && <col />}
                  <col className={styles.actionsCol} />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col" aria-label={t('funding.colDate')}><Icon name="calendar" /></th>
                  {showAccount && <th scope="col" aria-label={t('funding.colAccount')}><Icon name="wallet" /></th>}
                  <th scope="col" aria-label={t('funding.colType')}><Icon name="tags" /></th>
                  <th scope="col" aria-label={t('funding.colAmount')} className={styles.num}><Icon name="cash" /></th>
                  {showNote && <th scope="col" aria-label={t('funding.colNote')}><Icon name="notebook" /></th>}
                    <th scope="col" className={styles.num}><span className="sr-only">{t('common.actions')}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {group.transactions.map((tx) => (
                    <tr key={tx.id} data-located={receipt.id === tx.id || undefined} className={styles.row} onClick={() => onOpen(tx)}>
                      <td className="mono">{fmtShortDate(tx.occurredOn, dateLang)}</td>
                      {showAccount && <td><AccountName entry={names.get(tx.accountId)} fallback={t('funding.accountMissing')} /></td>}
                      <td>{category(tx)}</td>
                      <td className={styles.mono} style={{ color: pnlColor(tx.amount) }}>{fmtMoneyExact(tx.amount)}</td>
                      {showNote && <td className={styles.note}>{tx.note}</td>}
                      <td>{actions(tx)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}

      {deleting && (
        <TransactionDeleteDialog
          transaction={deleting}
          onCancel={() => setDeleting(null)}
          onDeleted={() => { dismissSaved(); setDeleting(null); }}
        />
      )}
    </div>
  );
}
