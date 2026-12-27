import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { toMetricsLang } from '@/i18n';
import { buildAccountNames } from '@/lib/accountLabel';
import { NAME_TRANSLATIONS, useUiStore } from '@/store/uiStore';

/** 歷史資料也保留封存帳戶，全名翻譯與同名識別同時套用。 */
export function useAccountDirectory() {
  const { i18n } = useTranslation();
  const zh = toMetricsLang(i18n.language) === 'zh';
  const platforms = useUiStore((s) => s.platforms);
  return useMemo(() => {
    const names = buildAccountNames(platforms, (name) => zh ? NAME_TRANSLATIONS[name] ?? name : name);
    const labels = new Map(Array.from(names, ([id, { full }]) => [id, full]));
    return { names, labels };
  }, [platforms, zh]);
}

export function useAccountLabels() {
  return useAccountDirectory().labels;
}
