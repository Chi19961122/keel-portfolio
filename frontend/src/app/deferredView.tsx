import { memo, useSyncExternalStore, type ComponentType } from 'react';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/Modal/Modal';
import { ErrorState, LoadingState, PageLoadState } from '@/components/QueryState/QueryState';

function subscribeNetwork(notify: () => void) {
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
  return () => {
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
}

const connected = () => navigator.onLine !== false;

/**
 * 只快取模組，不快取元件實例或表單資料。重回已開啟的頁面時同步取得元件，保留捲動還原的時機。
 * 離線先不發出 import。模組下載失敗會被瀏覽器記在當前文件，重跑相同的 import 不會發出請求。
 * 保留導覽及關閉動作，讓使用者可以先處理草稿，再從相同網址重新載入。
 */
export function deferredView<P extends object>(
  name: string,
  load: () => Promise<ComponentType<P>>,
  getClose?: (props: P) => () => void,
) {
  const query = {
    queryKey: ['view', name],
    queryFn: async () => ({ View: await load() }),
    staleTime: Infinity,
    gcTime: Infinity,
    networkMode: 'always' as const,
    retry: false,
    retryOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  };

  function preload(client: QueryClient) {
    if (!connected() || client.getQueryState(query.queryKey)?.status === 'error') return Promise.resolve();
    return client.prefetchQuery(query);
  }

  const View = memo(function DeferredView(props: P) {
    const { t } = useTranslation();
    const online = useSyncExternalStore(subscribeNetwork, connected);
    const { data, isError } = useQuery({ ...query, enabled: online });
    if (data) return <data.View {...props} />;

    const close = getClose?.(props);
    const status = !online ? (
      <PageLoadState issue={{ kind: 'paused', names: [t('state.screen')] }} />
    ) : isError ? (
      <ErrorState
        message={t('state.screenError')}
        secondaryAction={{ icon: 'reload', label: t('errorBoundary.reload'), onClick: () => window.location.reload() }}
      />
    ) : <LoadingState />;

    return close
      ? <Modal open pending={online && !isError} onClose={close} title={t('state.form')}>{status}</Modal>
      : status;
  });
  return Object.assign(View, { preload });
}
