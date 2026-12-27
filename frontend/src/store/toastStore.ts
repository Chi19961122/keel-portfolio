import { create } from 'zustand';

export interface ToastMessage {
  id: number;
  text: string;
}

interface ToastState {
  messages: ToastMessage[];
  /** 加入一則 toast；回傳其 id，供呼叫端排自動消失計時器用。 */
  show: (text: string) => number;
  dismiss: (id: number) => void;
}

let counter = 0;

/**
 * 全域 toast 佇列。目前唯一使用場景：刪除交易連帶刪掉日記時「照實告知」——
 * 不是條件式警告（那是刪除確認框的職責），是事後的事實陳述。
 *
 * 放 Zustand 而非元件 local state：觸發點在 `useTradeMutations`（mutation 的 onSuccess），
 * 顯示點在 App 殼層的 `<ToastViewport>`，兩者不在同一棵元件樹的直系路徑上。
 */
export const useToastStore = create<ToastState>((set) => ({
  messages: [],
  show: (text) => {
    const id = ++counter;
    set((s) => ({ messages: [...s.messages, { id, text }] }));
    return id;
  },
  dismiss: (id) => set((s) => ({ messages: s.messages.filter((m) => m.id !== id) })),
}));
