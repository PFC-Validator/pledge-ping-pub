import { useNotice } from '@/stores/useNotice';

// Puts text on the clipboard and says so, in the notice the shell shows.
export function useCopy() {
  const notice = useNotice();
  return async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notice.show('Copied.');
    } catch (error) {
      notice.show('The browser did not allow the copy.', 'warn');
    }
  };
}
