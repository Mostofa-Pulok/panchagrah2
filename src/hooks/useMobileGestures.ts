import { useEffect, useRef, type TouchEvent } from 'react';

/**
 * Returns true when a touch event starts inside an interactive form field,
 * an explicitly opted-out container (`data-no-swipe`), or a horizontally
 * scrollable container that actually has horizontal overflow.
 */
export function isInsideSwipeProtectedArea(
  target: EventTarget | null,
  boundary: HTMLElement | null
): boolean {
  let node = target instanceof HTMLElement ? target : null;
  while (node && node !== boundary) {
    const tag = node.tagName;
    if (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      tag === 'OPTION' ||
      node.isContentEditable ||
      node.hasAttribute('data-no-swipe')
    ) {
      return true;
    }

    const style = window.getComputedStyle(node);
    const overflowX = style.overflowX;
    if (
      (overflowX === 'auto' || overflowX === 'scroll') &&
      node.scrollWidth > node.clientWidth + 4
    ) {
      return true;
    }

    node = node.parentElement;
  }
  return false;
}

/**
 * Keeps slide-over drawers and modals responsive to:
 * 1. Mobile hardware/browser Back button & OS edge back-swipe (`popstate`).
 * 2. Smooth right-swipe gesture on the drawer panel itself.
 */
export function useDrawerBackAndSwipe(
  isOpen: boolean,
  onClose: () => void,
  drawerKey: string
) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const pushedHistoryRef = useRef(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const touchStateRef = useRef<{
    startX: number;
    startY: number;
    dragging: boolean;
    active: boolean;
  } | null>(null);

  // Sync browser history so pressing Back / swiping edge closes the drawer instead of leaving the site
  useEffect(() => {
    if (!isOpen) return;

    const token = `${drawerKey}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    try {
      window.history.pushState({ ...(window.history.state ?? {}), __drawerToken: token }, '');
      pushedHistoryRef.current = true;
    } catch {
      pushedHistoryRef.current = false;
    }

    const handlePopState = () => {
      if (!pushedHistoryRef.current) return;
      pushedHistoryRef.current = false;
      onCloseRef.current();
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (pushedHistoryRef.current) {
        pushedHistoryRef.current = false;
        const currentState = window.history.state as { __drawerToken?: string } | null;
        if (currentState?.__drawerToken === token) {
          try {
            window.history.back();
          } catch {
            // ignore history errors inside restricted iframes
          }
        }
      }
    };
  }, [isOpen, drawerKey]);

  const resetPanelTransform = (animate: boolean) => {
    const el = panelRef.current;
    if (!el) return;
    el.style.transition = animate ? 'transform 180ms ease-out' : '';
    el.style.transform = '';
  };

  const onTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const panel = panelRef.current;
    if (isInsideSwipeProtectedArea(e.target, panel)) {
      touchStateRef.current = null;
      return;
    }
    const t = e.touches[0];
    touchStateRef.current = {
      startX: t.clientX,
      startY: t.clientY,
      dragging: false,
      active: true,
    };
    if (panel) {
      panel.style.transition = '';
    }
  };

  const onTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const state = touchStateRef.current;
    if (!state || !state.active || e.touches.length !== 1) return;

    const t = e.touches[0];
    const dx = t.clientX - state.startX;
    const dy = t.clientY - state.startY;

    if (!state.dragging) {
      // Cancel swipe immediately if user intends to scroll vertically or swipe left
      if (Math.abs(dy) > 14 && Math.abs(dy) >= Math.abs(dx)) {
        state.active = false;
        return;
      }
      if (dx > 12 && dx > Math.abs(dy) * 1.4) {
        state.dragging = true;
      } else {
        return;
      }
    }

    const panel = panelRef.current;
    if (panel) {
      panel.style.transform = `translateX(${Math.max(0, dx)}px)`;
    }
  };

  const onTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    const state = touchStateRef.current;
    touchStateRef.current = null;
    if (!state || !state.dragging) {
      resetPanelTransform(false);
      return;
    }

    const t = e.changedTouches[0];
    const dx = t.clientX - state.startX;
    const dy = t.clientY - state.startY;

    if (dx >= 85 && dx > Math.abs(dy) * 1.25) {
      const panel = panelRef.current;
      if (panel) {
        panel.style.transition = 'transform 160ms ease-out';
        panel.style.transform = 'translateX(100%)';
      }
      onCloseRef.current();
    } else {
      resetPanelTransform(true);
    }
  };

  const onTouchCancel = () => {
    touchStateRef.current = null;
    resetPanelTransform(true);
  };

  return {
    panelRef,
    swipeHandlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel,
    },
  };
}

/**
 * Enables left/right touch swipe navigation between top tabs on mobile viewports.
 * Automatically ignores swipes inside open dialogs, inputs, or scrollable tables.
 */
export function useHorizontalTabSwipe(
  activeIndex: number,
  totalCount: number,
  onSelectIndex: (index: number) => void
) {
  const startRef = useRef<{ x: number; y: number; time: number } | null>(null);

  const onTouchStart = (e: TouchEvent<HTMLElement>) => {
    if (window.innerWidth >= 768) return;
    if (e.touches.length !== 1) return;
    if (document.querySelector('[role="dialog"]')) return;
    if (isInsideSwipeProtectedArea(e.target, e.currentTarget)) {
      startRef.current = null;
      return;
    }
    const t = e.touches[0];
    startRef.current = { x: t.clientX, y: t.clientY, time: Date.now() };
  };

  const onTouchEnd = (e: TouchEvent<HTMLElement>) => {
    const start = startRef.current;
    startRef.current = null;
    if (!start || activeIndex < 0) return;
    if (window.innerWidth >= 768) return;
    if (document.querySelector('[role="dialog"]')) return;

    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    const elapsed = Date.now() - start.time;

    // Require deliberate horizontal swipe (avoid accidental vertical scroll switches)
    if (elapsed > 750) return;
    if (Math.abs(dx) < 72) return;
    if (Math.abs(dx) <= Math.abs(dy) * 1.6) return;

    if (dx < 0 && activeIndex < totalCount - 1) {
      // Swipe left -> next tab
      onSelectIndex(activeIndex + 1);
    } else if (dx > 0 && activeIndex > 0) {
      // Swipe right -> previous tab
      onSelectIndex(activeIndex - 1);
    }
  };

  const onTouchCancel = () => {
    startRef.current = null;
  };

  return { onTouchStart, onTouchEnd, onTouchCancel };
}
