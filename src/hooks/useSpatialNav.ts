import { useEffect } from 'react';

type Direction = 'up' | 'down' | 'left' | 'right';

function getDirection(key: string): Direction | null {
  switch (key) {
    case 'ArrowUp':
      return 'up';
    case 'ArrowDown':
      return 'down';
    case 'ArrowLeft':
      return 'left';
    case 'ArrowRight':
      return 'right';
    default:
      return null;
  }
}

function isEditableElement(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName.toLowerCase();
  if (tag === 'input') {
    const type = (el as HTMLInputElement).type;
    return type === 'text' || type === 'search' || type === 'password' || type === 'email';
  }
  return tag === 'textarea' || (el as HTMLElement).isContentEditable;
}

function isVisible(el: HTMLElement): boolean {
  if (el.offsetParent === null) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

export function useSpatialNav(enabled = true) {
  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      const direction = getDirection(event.key);
      if (!direction) return;

      const active = document.activeElement as HTMLElement | null;
      if (isEditableElement(active)) {
        // Allow left/right cursor movement inside text inputs
        if (direction === 'left' || direction === 'right') return;
      }

      // Allow range sliders to adjust volume/seek with left/right
      if (active?.tagName.toLowerCase() === 'input' && (active as HTMLInputElement).type === 'range') {
        if (direction === 'left' || direction === 'right') return;
      }

      // If a modal is open, scope D-pad navigation inside the modal
      const modal = document.querySelector('[data-tv-modal="true"]');
      const scope: ParentNode = modal || document;
      const candidates = Array.from(
        scope.querySelectorAll<HTMLElement>('[data-tv-focus="true"]:not([disabled])')
      ).filter(isVisible);

      if (candidates.length === 0) return;

      if (!active || !candidates.includes(active)) {
        event.preventDefault();
        candidates[0].focus({ preventScroll: false });
        candidates[0].scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
        return;
      }

      const activeRect = active.getBoundingClientRect();
      const originX = activeRect.left + activeRect.width / 2;
      const originY = activeRect.top + activeRect.height / 2;

      let bestCandidate: HTMLElement | null = null;
      let bestScore = Number.POSITIVE_INFINITY;

      for (const el of candidates) {
        if (el === active) continue;
        const rect = el.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dx = cx - originX;
        const dy = cy - originY;

        let valid = false;
        let primary = 0;
        let secondary = 0;

        if (direction === 'right' && dx > 10) {
          valid = true;
          primary = dx;
          secondary = Math.abs(dy);
        } else if (direction === 'left' && dx < -10) {
          valid = true;
          primary = -dx;
          secondary = Math.abs(dy);
        } else if (direction === 'down' && dy > 10) {
          valid = true;
          primary = dy;
          secondary = Math.abs(dx);
        } else if (direction === 'up' && dy < -10) {
          valid = true;
          primary = -dy;
          secondary = Math.abs(dx);
        }

        if (!valid) continue;

        // Heavily penalize off-axis movement so D-pad stays on logical rows/columns
        const score = primary + secondary * 2.4;
        if (score < bestScore) {
          bestScore = score;
          bestCandidate = el;
        }
      }

      if (bestCandidate) {
        event.preventDefault();
        bestCandidate.focus({ preventScroll: true });
        bestCandidate.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled]);
}
