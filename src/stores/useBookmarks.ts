import { defineStore } from 'pinia';
import { edition } from '@/libs/edition';

// Addresses a reader keeps at hand: an account, a contract, a validator. They stay in the reader's browser, and
// the search dialog lists them.
export interface Bookmark {
  chain: string;
  address: string;
  name: string;
}

// Each edition keeps its own, as a reader of both would not want one's addresses offered in the other.
const KEY = `bookmarks-${edition.edition}`;
const KEEP = 200;

function read(): Bookmark[] {
  try {
    const rows = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(rows)
      ? rows
          .filter((row) => row && typeof row.address === 'string' && typeof row.chain === 'string')
          .map((row) => ({ chain: row.chain, address: row.address, name: String(row.name || row.address) }))
      : [];
  } catch (error) {
    return [];
  }
}

export const useBookmarks = defineStore('bookmarks', {
  state: () => ({
    rows: read(),
  }),
  getters: {
    // The bookmark of one address on one chain, where it is kept.
    of(): (chain: string, address: string) => Bookmark | undefined {
      return (chain, address) => this.rows.find((row) => row.chain === chain && row.address === address);
    },
  },
  actions: {
    // Keeps the address, or stops keeping it. Says whether it is kept now.
    toggle(chain: string, address: string, name: string): boolean {
      if (this.of(chain, address)) {
        this.rows = this.rows.filter((row) => !(row.chain === chain && row.address === address));
      } else {
        this.rows = [{ chain, address, name }, ...this.rows].slice(0, KEEP);
      }
      try {
        localStorage.setItem(KEY, JSON.stringify(this.rows));
      } catch (error) {
        // A browser that refuses to keep them keeps them for the visit all the same.
      }
      return !!this.of(chain, address);
    },
  },
});
