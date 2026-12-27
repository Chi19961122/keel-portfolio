import { useId, type KeyboardEvent } from 'react';

/** 橫向分頁只讓目前項目進入 Tab 順序。方向鍵循環並同步切換，Home / End 直達首末。 */
export function useTabs<Key extends string>(
  keys: readonly Key[], active: Key, onChange: (key: Key) => void,
) {
  const id = useId();
  const buttonId = (key: Key) => `${id}-tab-${key}`;
  const panelId = (key?: Key) => `${id}-panel-${key ?? 'shared'}`;

  function button(key: Key, shared = false) {
    return {
      id: buttonId(key),
      role: 'tab',
      'aria-controls': panelId(shared ? undefined : key),
      'aria-selected': key === active,
      tabIndex: key === active ? 0 : -1,
      onClick: () => onChange(key),
      onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
        if (event.altKey || event.metaKey || event.ctrlKey || event.nativeEvent.isComposing) return;
        let next = keys.indexOf(key);
        switch (event.key) {
          case 'ArrowLeft': next = (next + keys.length - 1) % keys.length; break;
          case 'ArrowRight': next = (next + 1) % keys.length; break;
          case 'Home': next = 0; break;
          case 'End': next = keys.length - 1; break;
          default: return;
        }
        event.preventDefault();
        onChange(keys[next]);
        document.getElementById(buttonId(keys[next]))?.focus();
      },
    };
  }

  function panel(key?: Key) {
    return {
      id: panelId(key),
      role: 'tabpanel',
      'aria-labelledby': buttonId(key ?? active),
      hidden: key != null && key !== active,
    };
  }

  return { button, panel };
}
