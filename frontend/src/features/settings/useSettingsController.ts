import { isStrategy, strategyLabel } from '@/lib/strategy';
import { useLayoutEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useUiStore } from '@/store/uiStore';
import { useToastStore } from '@/store/toastStore';
import { API_BASE_URL } from '@/lib/apiConfig';
import { accountPreferences } from './accountPreferences';
import { ApiStatusError, isApiConflictError, writeFailureText } from '@/lib/apiError';
import {
  type AccountDetails,
  apiAddTag,
  apiCreateAccount,
  apiCreatePlatform,
  apiDeleteAccount,
  apiDeletePlatform,
  apiGetSettings,
  apiRemoveTag,
  apiRenamePlatform,
  apiUpdateAccount,
} from './settingsApi';

/** mock 模式用的簡易唯一 id。 */
function genId(prefix: string): string {
  return prefix + Math.random().toString(36).slice(2, 10);
}

/** 登入後在掛載各頁、交易表單及帳戶選單之前先載入設定，直接開啟深連結也適用。 */
export function useInitialSettings() {
  const [ready, setReady] = useState(false);
  const [preference] = useState(accountPreferences);
  const initialized = useRef(false);
  const { t } = useTranslation();
  const { data, isError, refetch } = useQuery({
    queryKey: ['settings', 'initial'],
    queryFn: ({ signal }) => apiGetSettings(signal),
    enabled: !!API_BASE_URL && !ready,
    retry: false,
    networkMode: 'always',
    staleTime: Infinity,
    gcTime: 0,
  });
  useLayoutEffect(() => {
    if (initialized.current || (API_BASE_URL && !data)) return;
    initialized.current = true;
    const ui = useUiStore.getState();
    const ids = preference?.ids ?? [];
    ui.setSettings(data ?? { platforms: ui.platforms, tags: ui.tagsList }, ids, preference?.dashboard);
    const active = useUiStore.getState().activeAccountIds;
    if (ids.some((id) => !active.includes(id))) {
      useToastStore.getState().show(t('shell.scopeAdjusted'));
      preference?.save(active);
    }
    setReady(true);
  }, [data, preference, t]);

  useLayoutEffect(() => {
    if (!ready || !preference) return;
    const version = useUiStore.getState().settingsVersion;
    return useUiStore.subscribe((state, prev) => {
      // 登出會先清除記憶體。不要把預設值寫回原使用者的瀏覽器偏好。
      if (state.settingsVersion !== version) return;
      if (prev.activeAccountIds !== state.activeAccountIds) preference.save(state.activeAccountIds);
      if (prev.kpiVisible !== state.kpiVisible || prev.weeklyRead !== state.weeklyRead || prev.showCents !== state.showCents) {
        preference.saveDashboard(state);
      }
    });
  }, [ready, preference]);
  return { ready, isError, refetch };
}

/**
 * 提供 Settings 頁使用的設定維護動作。首次載入由 useInitialSettings 統一處理。
 * - API 模式：呼叫後端，並以後端結果更新 store（新增類使用後端產生的 id）。
 * - mock 模式：直接更新本地 store（id 由前端產生）。
 */
export function useSettingsController() {
  const { t } = useTranslation();
  const showToast = useToastStore((s) => s.show);

  const store = useUiStore.getState;
  const version = useUiStore((s) => s.settingsVersion);
  const current = () => store().settingsVersion === version;

  const saveFailure = (error: unknown) => writeFailureText(error, 'save', (key) => t(key));
  const notifyFailure = (error: unknown, fallback: string) => {
    if (!current()) return;
    if (isApiConflictError(error)) showToast(error.detail);
    else showToast(error instanceof ApiStatusError && error.status === 403 ? t('common.readOnlyDemo') : fallback);
  };

  // 先送出再改清單，保留被拒絕的目標和使用者輸入，避免跨登入套用過期回應。
  async function remove(kind: 'platform' | 'account', id: string) {
    try {
      if (API_BASE_URL) {
        if (kind === 'platform') await apiDeletePlatform(id, t('settings.deletePlatformConflict'));
        else await apiDeleteAccount(id, t('settings.deleteAccountConflict'));
      }
      if (!current()) return false;
      if (kind === 'platform') store().removePlatform(id);
      else store().removeAccount(id);
      return true;
    } catch (error) {
      notifyFailure(error, t('settings.deleteFailed'));
      return false;
    }
  }

  return {
    async addPlatform(name: string) {
      const clean = name.trim();
      if (!clean) return t('settings.nameRequired');
      try {
        const platform = API_BASE_URL
          ? await apiCreatePlatform(clean)
          : { id: genId('p'), name: clean, accounts: [] };
        if (current()) store().addPlatform(platform);
        return null;
      } catch (error) {
        return saveFailure(error);
      }
    },

    removePlatform: (id: string) => remove('platform', id),

    async renamePlatform(id: string, name: string) {
      const clean = name.trim();
      if (!clean) return t('settings.nameRequired');
      try {
        if (API_BASE_URL) await apiRenamePlatform(id, clean);
        if (current()) store().renamePlatform(id, clean);
        return null;
      } catch (error) {
        return saveFailure(error);
      }
    },

    async addAccount(platformId: string, details: AccountDetails) {
      if (!details.name.trim()) return t('settings.nameRequired');
      try {
        const account = API_BASE_URL
          ? await apiCreateAccount(platformId, details)
          : { id: genId('a'), ...details };
        if (current()) store().addAccount(platformId, account);
        return null;
      } catch (error) {
        return saveFailure(error);
      }
    },

    removeAccount: (id: string) => remove('account', id),

    async updateAccount(id: string, patch: AccountDetails) {
      if (!patch.name.trim()) return t('settings.nameRequired');
      try {
        const saved = API_BASE_URL
          ? await apiUpdateAccount(id, {
            ...patch,
            clearPlanSize: patch.planSize === null || undefined,
            clearOpenedOn: patch.openedOn === null || undefined,
          })
          : patch;
        if (current()) store().updateAccount(id, saved);
        return null;
      } catch (error) {
        return saveFailure(error);
      }
    },

    async setAccountArchived(id: string, archived: boolean) {
      const account = store().platforms.flatMap((p) => p.accounts).find((a) => a.id === id);
      if (!account) return false;
      try {
        const saved = API_BASE_URL
          ? await apiUpdateAccount(id, { name: account.name, archived })
          : { archivedAt: archived ? new Date().toISOString() : null };
        if (!current()) return false;
        store().updateAccount(id, saved);
        return true;
      } catch (error) {
        notifyFailure(error, t(archived ? 'settings.archiveFailed' : 'settings.unarchiveFailed'));
        return false;
      }
    },

    async addTag(tag: string): Promise<string | null> {
      const clean = tag.trim();
      if (!clean || [...clean].length > 64) return t('settings.tagLimit');
      if (!isStrategy(clean) || store().tagsList.some(key => key === clean || strategyLabel(key, t) === clean)) return t('settings.tagDuplicate');
      try {
        if (API_BASE_URL) await apiAddTag(clean);
        if (current()) store().addTag(clean);
        return null;
      } catch (error) {
        return writeFailureText(error, 'save', (key) => t(key));
      }
    },
    async removeTag(tag: string): Promise<string | null> {
      try {
        if (API_BASE_URL) await apiRemoveTag(tag);
        if (current()) store().removeTag(tag);
        return null;
      } catch (error) {
        return writeFailureText(error, 'delete', (key) => t(key));
      }
    },
  };
}
