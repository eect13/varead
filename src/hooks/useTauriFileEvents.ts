import { useEffect } from 'react';
import type React from 'react';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { parseLoadedDocument } from '../parsers';
import { getLaunchFiles, isTauriRuntime, loadDocumentFromPath } from '../platform/bridge';
import type { PaneId, ReaderDocument } from '../types/reader';

interface UseTauriFileEventsOptions {
  hydrated: boolean;
  openDocumentRef: React.MutableRefObject<
    (doc: ReaderDocument, options?: { targetPane?: PaneId; page?: number }) => void
  >;
  pushToast: (text: string, isError?: boolean) => void;
  onDraggingChange: (dragging: boolean) => void;
}

/**
 * Registers Tauri desktop CLI launch files, single-instance file-open forwarding,
 * and native window drag-and-drop listeners with strict async cancellation guards.
 */
export function useTauriFileEvents({
  hydrated,
  openDocumentRef,
  pushToast,
  onDraggingChange,
}: UseTauriFileEventsOptions): void {
  useEffect(() => {
    if (!isTauriRuntime() || !hydrated) return;
    let active = true;

    const openPaths = async (paths: string[]) => {
      for (const p of paths) {
        if (!active) return;
        try {
          const raw = await loadDocumentFromPath(p);
          const parsed = await parseLoadedDocument(raw);
          openDocumentRef.current(parsed);
          const warnCount =
            parsed.integrity && parsed.integrity.status !== 'ok'
              ? parsed.integrity.warnings.length
              : 0;
          pushToast(
            warnCount > 0
              ? `Opened "${parsed.title}" (${parsed.format.toUpperCase()} — recovered with ${warnCount} notice${warnCount === 1 ? '' : 's'})`
              : `Opened "${parsed.title}" (${parsed.format.toUpperCase()})`
          );
        } catch (err) {
          pushToast(err instanceof Error ? err.message : 'Failed to open file', true);
        }
      }
    };

    getLaunchFiles().then((paths) => {
      if (paths.length > 0) void openPaths(paths);
    });

    let unlistenOpen: (() => void) | undefined;
    listen<string[]>('varead://open-files', (event) => {
      if (Array.isArray(event.payload)) void openPaths(event.payload);
    })
      .then((fn) => {
        if (active) unlistenOpen = fn;
        else fn();
      })
      .catch(() => {});

    return () => {
      active = false;
      unlistenOpen?.();
    };
  }, [hydrated, openDocumentRef, pushToast]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    let unlisten: (() => void) | undefined;

    getCurrentWebview()
      .onDragDropEvent(async (event) => {
        if (!active) return;
        const payload = event.payload;
        if (payload.type === 'enter' || payload.type === 'over') {
          onDraggingChange(true);
        } else if (payload.type === 'leave') {
          onDraggingChange(false);
        } else if (payload.type === 'drop') {
          onDraggingChange(false);
          const firstPath = payload.paths?.[0];
          if (!firstPath) return;
          try {
            const raw = await loadDocumentFromPath(firstPath);
            const parsed = await parseLoadedDocument(raw);
            openDocumentRef.current(parsed);
            const warnCount =
              parsed.integrity && parsed.integrity.status !== 'ok'
                ? parsed.integrity.warnings.length
                : 0;
            pushToast(
              warnCount > 0
                ? `Opened "${parsed.title}" (${parsed.format.toUpperCase()} — recovered with ${warnCount} notice${warnCount === 1 ? '' : 's'})`
                : `Opened "${parsed.title}" (${parsed.format.toUpperCase()})`
            );
          } catch (err) {
            pushToast(err instanceof Error ? err.message : 'Failed to open dropped file', true);
          }
        }
      })
      .then((fn) => {
        if (active) unlisten = fn;
        else fn();
      })
      .catch(() => {});

    return () => {
      active = false;
      unlisten?.();
    };
  }, [openDocumentRef, pushToast, onDraggingChange]);
}
