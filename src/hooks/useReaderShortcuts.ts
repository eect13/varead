import { useEffect, useRef } from 'react';
import type React from 'react';
import {
  horizontalArrowToPageDelta,
  verticalArrowToPageDelta,
} from '../data/navigationDirection';
import type {
  DeskMode,
  PaneId,
  ReaderDocument,
  TabState,
  WritingMode,
} from '../types/reader';

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

interface UseReaderShortcutsOptions {
  hasContextMenu: boolean;
  hasHighlightPopover: boolean;
  hasWordLookup: boolean;
  hasSettingsAnchor: boolean;
  aiModalOpen: boolean;
  voiceModalOpen: boolean;
  paletteOpen: boolean;
  hasNoteModal: boolean;
  searchOpenPane: PaneId | null;
  zenMode: boolean;
  focusedTab: TabState | null;
  focusedDoc: ReaderDocument | null;
  focusedPane: PaneId;
  effectiveScales: Record<PaneId, number>;
  deskMode: DeskMode;
  tabs: TabState[];
  writingMode: WritingMode;
  upDownArrowNav?: boolean;
  ttsOpen?: boolean;
  onToggleTtsPlayPause?: () => void;
  onNavHistoryBack?: () => void;
  onNavHistoryForward?: () => void;
  onDismissContextMenu: () => void;
  onDismissHighlightPopover: () => void;
  onDismissWordLookup: () => void;
  onDismissSettingsAnchor: () => void;
  onCloseAiModal: () => void;
  onCloseVoiceModal: () => void;
  onSetPaletteOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onCloseNoteModal: () => void;
  onSetSearchOpenPane: (pane: PaneId | null) => void;
  onSetZenMode: React.Dispatch<React.SetStateAction<boolean>>;
  onToggleSidebar: () => void;
  onOpenPicker: () => Promise<void>;
  onPrint?: () => void;
  onApplyDeskMode: (mode: DeskMode) => void;
  onCloseTab: (tabId: string) => void;
  onSelectTabInPane: (paneId: PaneId, tabId: string) => void;
  onGoToPage: (tabId: string, page: number) => void;
  onStepFocusedPage: (delta: -1 | 1, byChapter: boolean) => void;
  onTriggerBookTurn: (paneId: PaneId, delta: -1 | 1) => void;
  onSetZoom: (tabId: string, zoom: number) => void;
}

/**
 * Registers all global keyboard shortcuts for Varead (Escape dismissal cascade,
 * Ctrl+K/O/B/G/F/\/W/Tab, F11, Z, Arrow/Page/Space navigation, and +/-/0 zoom).
 */
export function useReaderShortcuts(opts: UseReaderShortcutsOptions): void {
  const lastArrowTurnAtRef = useRef<number>(0);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const typing = isEditableTarget(e.target);

      if (e.key === 'Escape') {
        if (opts.hasContextMenu) opts.onDismissContextMenu();
        else if (opts.hasHighlightPopover) opts.onDismissHighlightPopover();
        else if (opts.hasWordLookup) opts.onDismissWordLookup();
        else if (opts.hasSettingsAnchor) opts.onDismissSettingsAnchor();
        else if (opts.aiModalOpen) opts.onCloseAiModal();
        else if (opts.voiceModalOpen) opts.onCloseVoiceModal();
        else if (opts.paletteOpen) opts.onSetPaletteOpen(false);
        else if (opts.hasNoteModal) opts.onCloseNoteModal();
        else if (opts.searchOpenPane) opts.onSetSearchOpenPane(null);
        else if (opts.zenMode) opts.onSetZenMode(false);
        return;
      }

      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        opts.onSetPaletteOpen((v) => {
          const next = !v;
          if (next) {
            opts.onDismissContextMenu();
            opts.onDismissSettingsAnchor();
            opts.onDismissWordLookup();
          }
          return next;
        });
        return;
      }
      if (mod && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        void opts.onOpenPicker();
        return;
      }
      if (mod && e.key.toLowerCase() === 'p' && opts.focusedTab && opts.onPrint) {
        e.preventDefault();
        opts.onPrint();
        return;
      }
      if (mod && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        opts.onToggleSidebar();
        return;
      }
      if (mod && e.key.toLowerCase() === 'g' && opts.focusedTab) {
        e.preventDefault();
        if (opts.zenMode) opts.onSetZenMode(false);
        window.setTimeout(() => {
          const input = document.querySelector<HTMLInputElement>('[data-varead-page-input="true"]');
          input?.focus();
          input?.select();
        }, 20);
        return;
      }
      if (mod && e.key.toLowerCase() === 'f' && opts.focusedTab) {
        e.preventDefault();
        opts.onSetSearchOpenPane(opts.focusedPane);
        return;
      }
      if (mod && e.key === '\\') {
        e.preventDefault();
        opts.onApplyDeskMode(opts.deskMode === 1 ? 2 : 1);
        return;
      }
      if (mod && e.key.toLowerCase() === 'w' && opts.focusedTab) {
        e.preventDefault();
        opts.onCloseTab(opts.focusedTab.tabId);
        return;
      }
      if (mod && e.key === 'Tab' && opts.tabs.length > 1 && opts.focusedTab) {
        e.preventDefault();
        const curIdx = opts.tabs.findIndex((t) => t.tabId === opts.focusedTab!.tabId);
        const step = e.shiftKey ? -1 : 1;
        const nextIdx = (curIdx + step + opts.tabs.length) % opts.tabs.length;
        opts.onSelectTabInPane(opts.focusedPane, opts.tabs[nextIdx].tabId);
        return;
      }
      if (e.key === 'F11') {
        e.preventDefault();
        opts.onSetZenMode((v) => !v);
        return;
      }
      if (e.altKey && !mod && !typing && e.key === 'ArrowLeft' && opts.onNavHistoryBack) {
        e.preventDefault();
        opts.onNavHistoryBack();
        return;
      }
      if (e.altKey && !mod && !typing && e.key === 'ArrowRight' && opts.onNavHistoryForward) {
        e.preventDefault();
        opts.onNavHistoryForward();
        return;
      }
      if (typing) return;

      if (e.key === ' ' && !e.shiftKey && !mod && !e.altKey && opts.ttsOpen && opts.onToggleTtsPlayPause) {
        e.preventDefault();
        opts.onToggleTtsPlayPause();
        return;
      }

      if (e.key.toLowerCase() === 'z' && !mod && opts.focusedTab) {
        opts.onSetZenMode((v) => !v);
      } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && opts.focusedTab) {
        e.preventDefault();
        const now = Date.now();
        if (e.repeat && now - lastArrowTurnAtRef.current < 180) return;
        lastArrowTurnAtRef.current = now;
        opts.onStepFocusedPage(horizontalArrowToPageDelta(e.key, opts.writingMode), e.shiftKey);
      } else if (
        opts.upDownArrowNav &&
        (e.key === 'ArrowDown' || e.key === 'ArrowUp') &&
        opts.focusedTab &&
        !mod
      ) {
        e.preventDefault();
        const now = Date.now();
        if (e.repeat && now - lastArrowTurnAtRef.current < 180) return;
        lastArrowTurnAtRef.current = now;
        opts.onStepFocusedPage(verticalArrowToPageDelta(e.key), e.shiftKey);
      } else if (
        (e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)) &&
        opts.focusedTab &&
        opts.focusedTab.layout !== 'continuous'
      ) {
        if (e.key === ' ' && e.target instanceof HTMLButtonElement) {
          e.preventDefault();
          e.target.blur();
        }
        const isReflowable = Boolean(
          opts.focusedDoc?.chapters &&
            opts.focusedDoc.format !== 'pdf' &&
            opts.focusedDoc.format !== 'cbz' &&
            opts.focusedDoc.format !== 'cbt'
        );
        if (isReflowable && opts.writingMode !== 'vertical-rl') {
          e.preventDefault();
          opts.onTriggerBookTurn(opts.focusedPane, 1);
          return;
        }
        if (isReflowable && opts.writingMode === 'vertical-rl') {
          const sheet = document.querySelector<HTMLElement>(
            '[data-pane-focused="true"] .reflow-sheet.mode-vertical-rl'
          );
          const vp = document.querySelector<HTMLElement>(
            '[data-pane-focused="true"] .reader-viewport'
          );
          const scrollEl =
            sheet && sheet.scrollWidth > sheet.clientWidth + 10
              ? sheet
              : vp && vp.scrollWidth > vp.clientWidth + 10
                ? vp
                : null;
          if (scrollEl) {
            const maxLeft = Math.max(0, scrollEl.scrollWidth - scrollEl.clientWidth);
            const isVerticalContainer = scrollEl === sheet;
            const distFromEnd = isVerticalContainer
              ? Math.max(0, maxLeft - Math.abs(scrollEl.scrollLeft))
              : Math.max(0, scrollEl.scrollLeft);
            if (distFromEnd > 10) {
              e.preventDefault();
              scrollEl.scrollBy({ left: -Math.round(scrollEl.clientWidth * 0.85), behavior: 'smooth' });
              return;
            }
          }
          e.preventDefault();
          opts.onGoToPage(opts.focusedTab.tabId, opts.focusedTab.currentPage + 1);
          return;
        }
        const vp = document.querySelector<HTMLElement>('[data-pane-focused="true"] .reader-viewport');
        if (vp && vp.scrollTop + vp.clientHeight < vp.scrollHeight - 10) {
          e.preventDefault();
          vp.scrollBy({ top: Math.round(vp.clientHeight * 0.85), behavior: 'smooth' });
        } else if (e.key === 'PageDown' || e.key === ' ') {
          e.preventDefault();
          if (opts.focusedTab.layout === 'spread') {
            opts.onStepFocusedPage(1, false);
          } else {
            opts.onGoToPage(opts.focusedTab.tabId, opts.focusedTab.currentPage + 1);
          }
        }
      } else if (
        (e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)) &&
        opts.focusedTab &&
        opts.focusedTab.layout !== 'continuous'
      ) {
        if (e.key === ' ' && e.target instanceof HTMLButtonElement) {
          e.preventDefault();
          e.target.blur();
        }
        const isReflowable = Boolean(
          opts.focusedDoc?.chapters &&
            opts.focusedDoc.format !== 'pdf' &&
            opts.focusedDoc.format !== 'cbz' &&
            opts.focusedDoc.format !== 'cbt'
        );
        if (isReflowable && opts.writingMode !== 'vertical-rl') {
          e.preventDefault();
          opts.onTriggerBookTurn(opts.focusedPane, -1);
          return;
        }
        if (isReflowable && opts.writingMode === 'vertical-rl') {
          const sheet = document.querySelector<HTMLElement>(
            '[data-pane-focused="true"] .reflow-sheet.mode-vertical-rl'
          );
          const vp = document.querySelector<HTMLElement>(
            '[data-pane-focused="true"] .reader-viewport'
          );
          const scrollEl =
            sheet && sheet.scrollWidth > sheet.clientWidth + 10
              ? sheet
              : vp && vp.scrollWidth > vp.clientWidth + 10
                ? vp
                : null;
          if (scrollEl) {
            const maxLeft = Math.max(0, scrollEl.scrollWidth - scrollEl.clientWidth);
            const isVerticalContainer = scrollEl === sheet;
            const distFromStart = isVerticalContainer
              ? Math.abs(scrollEl.scrollLeft)
              : Math.max(0, maxLeft - scrollEl.scrollLeft);
            if (distFromStart > 10) {
              e.preventDefault();
              scrollEl.scrollBy({ left: Math.round(scrollEl.clientWidth * 0.85), behavior: 'smooth' });
              return;
            }
          }
          e.preventDefault();
          opts.onGoToPage(opts.focusedTab.tabId, opts.focusedTab.currentPage - 1);
          return;
        }
        const vp = document.querySelector<HTMLElement>('[data-pane-focused="true"] .reader-viewport');
        if (vp && vp.scrollTop > 10) {
          e.preventDefault();
          vp.scrollBy({ top: -Math.round(vp.clientHeight * 0.85), behavior: 'smooth' });
        } else if (e.key === 'PageUp' || e.key === ' ') {
          e.preventDefault();
          if (opts.focusedTab.layout === 'spread') {
            opts.onStepFocusedPage(-1, false);
          } else {
            opts.onGoToPage(opts.focusedTab.tabId, opts.focusedTab.currentPage - 1);
          }
        }
      } else if ((e.key === '+' || e.key === '=') && opts.focusedTab) {
        e.preventDefault();
        const base = opts.effectiveScales[opts.focusedPane] ?? opts.focusedTab.zoom;
        opts.onSetZoom(opts.focusedTab.tabId, base + 0.15);
      } else if (e.key === '-' && opts.focusedTab) {
        e.preventDefault();
        const base = opts.effectiveScales[opts.focusedPane] ?? opts.focusedTab.zoom;
        opts.onSetZoom(opts.focusedTab.tabId, base - 0.15);
      } else if (e.key === '0' && opts.focusedTab) {
        e.preventDefault();
        opts.onSetZoom(opts.focusedTab.tabId, 1);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [opts]);
}
