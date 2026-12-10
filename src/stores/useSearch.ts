import { defineStore } from 'pinia';

// Whether the search dialog is open, so that a page can open it as well as the search button.
export const useSearch = defineStore('search', {
  state: () => {
    return {
      open: false,
    };
  },
  actions: {
    show() {
      this.open = true;
    },
    hide() {
      this.open = false;
    },
  },
});
