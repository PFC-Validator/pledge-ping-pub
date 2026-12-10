import { onUnmounted, reactive, ref, type Ref } from 'vue';

// A popover under a button in the top bar or rail. One is open at a time. It closes on a press outside, on Escape,
// and whenever the route changes.
const POPOVER_WIDTH = 340;

let closeActive: (() => void) | null = null;

export function usePopover(anchor: Ref<HTMLElement | null | undefined>, align: 'left' | 'right' = 'right') {
  const open = ref(false);
  const panel = ref<HTMLElement | null>(null);
  const place = reactive({ top: '0px', left: 'auto', right: 'auto' });

  function position() {
    const rect = anchor.value?.getBoundingClientRect();
    if (!rect) return;
    place.top = `${Math.round(rect.bottom + 6)}px`;
    const edge = align === 'right' ? window.innerWidth - rect.right : rect.left;
    const room = Math.max(8, Math.min(edge, window.innerWidth - POPOVER_WIDTH - 8));
    place.left = align === 'left' ? `${room}px` : 'auto';
    place.right = align === 'right' ? `${room}px` : 'auto';
  }

  function onPointerDown(event: PointerEvent) {
    const target = event.target as Node;
    if (panel.value?.contains(target) || anchor.value?.contains(target)) return;
    close();
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') close();
  }

  function close() {
    if (!open.value) return;
    open.value = false;
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('keydown', onKeydown);
    if (closeActive === close) closeActive = null;
  }

  function show() {
    closeActive?.();
    position();
    open.value = true;
    closeActive = close;
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeydown);
  }

  onUnmounted(close);

  return { open, panel, place, close, show, toggle: () => (open.value ? close() : show()) };
}
