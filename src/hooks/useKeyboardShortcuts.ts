/**
 * Keyboard Shortcuts Hook
 *
 * Handles global keyboard navigation.
 * Shortcuts are disabled when user is typing in an input/textarea.
 */

import { useEffect, useCallback } from 'react';
import type { ViewType } from '../types';

interface UseKeyboardShortcutsOptions {
  onViewChange: (view: ViewType) => void;
  onGoToToday: () => void;
  /**
   * Null on a view with no date on it. The arrows then do nothing at all —
   * they are not even claimed — rather than stepping a date nobody can see.
   */
  onPreviousDay: (() => void) | null;
  onNextDay: (() => void) | null;
  /** The week is a lens on the year now, so `w` opens it rather than a view. */
  onOpenWeek: () => void;
}

export function useKeyboardShortcuts({
  onViewChange,
  onGoToToday,
  onPreviousDay,
  onNextDay,
  onOpenWeek,
}: UseKeyboardShortcutsOptions) {
  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      // Don't trigger shortcuts when typing in inputs
      const target = event.target as HTMLElement;
      if (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        // A drop-down takes letters too: typing one chooses an option. Left
        // out, `w` in a habit's category list changed the view instead.
        target.tagName === 'SELECT' ||
        target.isContentEditable
      ) {
        return;
      }

      // Don't trigger with modifier keys (except for arrow keys)
      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }

      switch (event.key.toLowerCase()) {
        case 'n':
          event.preventDefault();
          onViewChange('now');
          break;
        case 'd':
          event.preventDefault();
          onViewChange('direction');
          break;
        case 't':
          event.preventDefault();
          onViewChange('tower');
          break;
        case 'h':
          event.preventDefault();
          onViewChange('habits');
          break;
        case 'w':
          event.preventDefault();
          onOpenWeek();
          break;
        case 'y':
          event.preventDefault();
          onViewChange('year');
          break;
        case 'r':
          event.preventDefault();
          onViewChange('read');
          break;
        case 'p':
          event.preventDefault();
          onViewChange('pulse');
          break;
        case 's':
          event.preventDefault();
          onViewChange('settings');
          break;
        case '0':
          event.preventDefault();
          onGoToToday();
          break;
        case 'arrowleft':
          if (onPreviousDay === null) break;
          event.preventDefault();
          onPreviousDay();
          break;
        case 'arrowright':
          if (onNextDay === null) break;
          event.preventDefault();
          onNextDay();
          break;
      }
    },
    [onViewChange, onGoToToday, onPreviousDay, onNextDay, onOpenWeek]
  );

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);
}
