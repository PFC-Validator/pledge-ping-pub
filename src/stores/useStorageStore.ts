import { defineStore } from 'pinia';
import type { WalletConnected } from '@/types';

const PREFERENCE_KEY = 'storage-preference';

export const useStorageStore = defineStore('storageStore', {
  state: () => {
    const preference: 'session' | 'local' = localStorage.getItem(PREFERENCE_KEY) === 'local' ? 'local' : 'session';
    // Older builds copied session connections into local storage for every chain.
    if (preference === 'session') {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && /^m\/44'\/\d+'?\/0'\/0\/0$/.test(key)) {
          try {
            const old = JSON.parse(localStorage.getItem(key) || 'null');
            if (old?.cosmosAddress || old?.hdPath) localStorage.removeItem(key);
          } catch {
            // Only clear recognized connection records.
          }
        }
      }
    }
    return { preference };
  },
  getters: {
    currentStorage(): Storage {
      return this.preference === 'session' ? sessionStorage : localStorage;
    },
    isSession(): boolean {
      return this.preference === 'session';
    },
  },
  actions: {
    saveWallet(key: string, value: WalletConnected) {
      this.currentStorage.setItem(key, JSON.stringify(value));
      const other = this.isSession ? localStorage : sessionStorage;
      other.removeItem(key);
    },
    toggle() {
      const newPreference = this.preference === 'session' ? 'local' : 'session';
      const oldStorage: Storage = newPreference === 'session' ? localStorage : sessionStorage;
      const newStorage: Storage = newPreference === 'session' ? sessionStorage : localStorage;

      const walletKeys: string[] = [];
      for (let i = 0; i < oldStorage.length; i++) {
        const key = oldStorage.key(i);
        if (key && (key.startsWith('m/44') || key === 'imported-addresses')) {
          walletKeys.push(key);
        }
      }

      walletKeys.forEach((key) => {
        const value = oldStorage.getItem(key);
        if (value) {
          newStorage.setItem(key, value);
          oldStorage.removeItem(key);
        }
      });

      this.preference = newPreference;
      localStorage.setItem(PREFERENCE_KEY, newPreference);
    },
  },
});
