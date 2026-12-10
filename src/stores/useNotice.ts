import { defineStore } from 'pinia';

// One short message at the foot of the screen. A new message replaces the one showing, and its timer too,
// so an older message cannot remove the newer one.
let timer: ReturnType<typeof setTimeout> | null = null;

export const useNotice = defineStore('notice', {
  state: () => {
    return {
      text: '',
      kind: 'info' as 'info' | 'warn',
    };
  },
  actions: {
    show(text: string, kind: 'info' | 'warn' = 'info') {
      this.text = text;
      this.kind = kind;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        this.text = '';
        timer = null;
      }, 5200);
    },
  },
});
