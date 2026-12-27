import { create } from 'zustand';
import { PUBLIC_DEMO } from '@/features/auth/publicDemo';

// A convenience switch for the static edition. No identity, cookies or bearer tokens.
const key = 'keel.showcase.open';
const user = { name: 'Keel Demo', email: PUBLIC_DEMO.email, isAdmin: false };
function openInTab() {
  try { return sessionStorage.getItem(key) === 'yes'; } catch { return false; }
}
const open = openInTab();
export const useAuthStore = create(set => ({
  user: open ? user : null, isAuthenticated: open, storageFallback: false,
  loginError: null, sessionNotice: null,
  async login(email, password) {
    if (email !== PUBLIC_DEMO.email || password !== PUBLIC_DEMO.password) {
      set({ loginError: 'unauthorized' });
      return false;
    }
    try { sessionStorage.setItem(key, 'yes'); } catch { /* current view only */ }
    set({ user, isAuthenticated: true, loginError: null });
    return true;
  },
  logout() {
    try { sessionStorage.removeItem(key); } catch { /* current view only */ }
    set({ user: null, isAuthenticated: false, loginError: null });
  },
}));
