import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Columns2,
  FilePlus2,
  Maximize2,
  PanelLeft,
  RotateCcw,
  Rows3,
  Scan,
  Search,
  SlidersHorizontal,
  Square,
  SquareTerminal,
  Volume2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { DeskMode, ReaderDocument, TabState, ViewLayout } from '../types/reader';
import { VareadLogo } from './VareadLogo';

interface TopBarProps {
  tabs: TabState[];
  activeTabId: string | null;
  activeTab: TabState | null;
  activeDoc: ReaderDocument | null;
  displayZoom?: number;
  displayPage?: number;
  displayTotalPages?: number;
  canGoPrev?: boolean;
  canGoNext?: boolean;
  pageTooltip?: string;
  sidebarOpen: boolean;
  deskMode: DeskMode;
  tabPaneBadges?: Record<string, string>;
  ttsOpen: boolean;
  settingsOpen: boolean;
  isBookmarked: boolean;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onReorderTabs: (fromIndex: number, toIndex: number) => void;
  onTabContextMenu: (e: React.MouseEvent, tab: TabState) => void;
  onOpenFile: () => void;
  onToggleSidebar: () => void;
  onSetDeskMode: (mode: DeskMode) => void;
  onToggleZen: () => void;
  onGoToPage: (page: number) => void;
  onStepPage?: (delta: -1 | 1) => void;
  onSetLayout: (layout: ViewLayout) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onSetZoom: (zoom: number) => void;
  onFitWidth: () => void;
  onFitPage: () => void;
  onResetZoom: () => void;
  onToggleSearch: () => void;
  onToggleBookmark: () => void;
  onToggleTts: () => void;
  onToggleSettings: (anchorEl: HTMLElement) => void;
  onOpenPalette: () => void;
}

const DESK_MODES: DeskMode[] = [1, 2, 3, 4];

export const TopBar: React.FC<TopBarProps> = ({
  tabs,
  activeTabId,
  activeTab,
  activeDoc,
  displayZoom,
  displayPage,
  displayTotalPages,
  canGoPrev,
  canGoNext,
  pageTooltip,
  sidebarOpen,
  deskMode,
  tabPaneBadges,
  ttsOpen,
  settingsOpen,
  isBookmarked,
  onSelectTab,
  onCloseTab,
  onReorderTabs,
  onTabContextMenu,
  onOpenFile,
  onToggleSidebar,
  onSetDeskMode,
  onToggleZen,
  onGoToPage,
  onStepPage,
  onSetLayout,
  onZoomIn,
  onZoomOut,
  onSetZoom,
  onFitWidth,
  onFitPage,
  onResetZoom,
  onToggleSearch,
  onToggleBookmark,
  onToggleTts,
  onToggleSettings,
  onOpenPalette,
}) => {
  const currentDisplayPage = displayPage ?? activeTab?.currentPage ?? 1;
  const totalPages = displayTotalPages ?? activeDoc?.totalPages ?? 0;
  const currentZoomPct = Math.round((displayZoom ?? activeTab?.zoom ?? 1) * 100);
  const isFixedLayout =
    !activeDoc || activeDoc.format === 'pdf' || activeDoc.format === 'cbz' || activeDoc.format === 'cbt';
  const [pageDraft, setPageDraft] = useState(String(currentDisplayPage));
  const [zoomDraft, setZoomDraft] = useState(String(currentZoomPct));
  const zoomInputRef = useRef<HTMLInputElement>(null);
  const skipZoomBlurCommitRef = useRef(false);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  useEffect(() => {
    setPageDraft(String(currentDisplayPage));
  }, [currentDisplayPage, activeTab?.tabId]);

  useEffect(() => {
    if (document.activeElement !== zoomInputRef.current) {
      setZoomDraft(String(currentZoomPct));
    }
  }, [currentZoomPct, activeTab?.tabId]);

  const commitZoomDraft = (raw: string) => {
    const cleaned = raw.trim().replace(/%$/, '').trim();
    const parsed = Number(cleaned);
    if (cleaned.length > 0 && Number.isFinite(parsed) && parsed > 0) {
      const clampedPct = Math.max(35, Math.min(300, Math.round(parsed)));
      setZoomDraft(String(clampedPct));
      onSetZoom(clampedPct / 100);
    } else {
      setZoomDraft(String(currentZoomPct));
    }
  };

  const commitPage = () => {
    if (!activeDoc) return;
    const parsed = parseInt(pageDraft, 10);
    if (!Number.isNaN(parsed)) {
      onGoToPage(Math.max(1, Math.min(totalPages, parsed)));
    } else {
      setPageDraft(String(currentDisplayPage));
    }
  };

  return (
    <header className="topbar-wrap">
      {/* Row 1: Wireframe Book + V Brand + Scrollable Tabs + 1-4 Pane Desk Switcher */}
      <div className="tabbar">
        <button
          className="brand-btn"
          onClick={onOpenPalette}
          title="Varead — Open Command Palette (Ctrl+K)"
          aria-label="Varead command palette"
        >
          <VareadLogo size={23} showWordmark />
        </button>

        <nav className="tab-strip" aria-label="Open documents">
          {tabs.map((tab, idx) => (
            <div
              key={tab.tabId}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('application/x-varead-tab', tab.tabId);
                e.dataTransfer.setData('application/x-varead-tab-idx', String(idx));
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes('application/x-varead-tab-idx')) {
                  e.preventDefault();
                  setDragOverIdx(idx);
                }
              }}
              onDragLeave={() => setDragOverIdx((cur) => (cur === idx ? null : cur))}
              onDrop={(e) => {
                e.preventDefault();
                setDragOverIdx(null);
                const rawFrom = e.dataTransfer.getData('application/x-varead-tab-idx');
                const fromIdx = parseInt(rawFrom, 10);
                if (!Number.isNaN(fromIdx) && fromIdx !== idx) {
                  onReorderTabs(fromIdx, idx);
                }
              }}
              onDragEnd={() => setDragOverIdx(null)}
              className={`doc-tab ${tab.tabId === activeTabId ? 'active' : ''} ${dragOverIdx === idx ? 'drag-over' : ''}`}
              onClick={() => onSelectTab(tab.tabId)}
              onContextMenu={(e) => onTabContextMenu(e, tab)}
              role="tab"
              aria-selected={tab.tabId === activeTabId}
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectTab(tab.tabId);
                }
              }}
              title={
                tabPaneBadges?.[tab.tabId]
                  ? `${tab.title} — in ${tabPaneBadges[tab.tabId]} (click to focus pane, drag to swap/reorder)`
                  : `${tab.title} (drag to reorder or drop onto a pane)`
              }
            >
              <span className={`tab-format-dot fmt-${tab.format}`}>{tab.format}</span>
              <span className="tab-title">{tab.title}</span>
              {tabPaneBadges?.[tab.tabId] && (
                <span
                  className="tab-pane-badge"
                  aria-label={`Shown in Pane ${tabPaneBadges[tab.tabId].slice(1)}`}
                >
                  {tabPaneBadges[tab.tabId]}
                </span>
              )}
              <button
                className="tab-close"
                aria-label={`Close ${tab.title}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseTab(tab.tabId);
                }}
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </nav>

        <div className="tabbar-actions">
          {!activeDoc && (
            <>
              <button
                className={`tool-btn tool-btn-icon ${sidebarOpen ? 'active' : ''}`}
                onClick={onToggleSidebar}
                title="Toggle Library Sidebar (Ctrl+B)"
                aria-label="Toggle Sidebar"
                aria-pressed={sidebarOpen}
              >
                <PanelLeft size={14} />
              </button>
              <button
                className={`tool-btn tool-btn-icon ${settingsOpen ? 'active' : ''}`}
                onClick={(e) => onToggleSettings(e.currentTarget)}
                title="Theme, Typography & Voices"
                aria-label="Settings"
                aria-pressed={settingsOpen}
              >
                <SlidersHorizontal size={14} />
              </button>
            </>
          )}
          <button
            className="tool-btn"
            onClick={onOpenFile}
            title="Open any e-book or document (Ctrl+O)"
          >
            <FilePlus2 size={14} />
            <span className="hide-sm">Open</span>
          </button>

          {/* 1 / 2 / 3 / 4 Pane Reading Desk Switcher */}
          {activeDoc && (
            <div className="desk-switcher hide-sm" role="group" aria-label="Reading desk pane count">
              {DESK_MODES.map((m) => (
                <button
                  key={m}
                  className={`desk-mode-btn ${deskMode === m ? 'active' : ''}`}
                  onClick={() => onSetDeskMode(m)}
                  title={`${m}-Pane Reading Desk`}
                  aria-label={`${m}-pane reading desk`}
                  aria-pressed={deskMode === m}
                >
                  {m}
                </button>
              ))}
            </div>
          )}

          <button
            className="tool-btn tool-btn-icon"
            onClick={onOpenPalette}
            title="Command Palette (Ctrl+K)"
            aria-label="Command Palette"
          >
            <SquareTerminal size={14} />
          </button>
          {activeDoc && (
            <button
              className="tool-btn tool-btn-icon"
              onClick={onToggleZen}
              title="Zen Mode (Z / F11)"
              aria-label="Zen Mode"
            >
              <Maximize2 size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Row 2: Reader Toolbar (shown only when a document is open so Home stays quiet) */}
      {activeDoc && (
      <div className="toolbar" role="toolbar" aria-label="Reader controls">
        {/* Cluster 1: Sidebar + Page Stepper */}
        <div className="toolbar-group">
          <button
            className={`tool-btn tool-btn-icon ${sidebarOpen ? 'active' : ''}`}
            onClick={onToggleSidebar}
            title="Toggle Sidebar (Ctrl+B)"
            aria-label="Toggle Sidebar"
            aria-pressed={sidebarOpen}
          >
            <PanelLeft size={15} />
          </button>
          <div className="toolbar-sep" />
          <div className="page-stepper" title={pageTooltip}>
            <button
              className="tool-btn tool-btn-icon"
              disabled={!activeDoc || (canGoPrev !== undefined ? !canGoPrev : currentDisplayPage <= 1)}
              onClick={(e) => {
                e.currentTarget.blur();
                if (!activeTab) return;
                if (onStepPage) onStepPage(-1);
                else onGoToPage(currentDisplayPage - 1);
              }}
              title="Previous page"
              aria-label="Previous page"
            >
              <ChevronLeft size={15} />
            </button>
            <input
              type="text"
              inputMode="numeric"
              className="page-input"
              data-varead-page-input="true"
              aria-label="Current page"
              title={pageTooltip}
              disabled={!activeDoc}
              value={activeDoc ? pageDraft : '-'}
              onChange={(e) => setPageDraft(e.target.value)}
              onBlur={commitPage}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitPage();
                  (e.target as HTMLInputElement).blur();
                } else if (e.key === 'Escape') {
                  setPageDraft(String(currentDisplayPage));
                  (e.target as HTMLInputElement).blur();
                }
              }}
            />
            <span className="page-total">/ {activeDoc ? totalPages : 0}</span>
            <button
              className="tool-btn tool-btn-icon"
              disabled={!activeDoc || (canGoNext !== undefined ? !canGoNext : currentDisplayPage >= totalPages)}
              onClick={(e) => {
                e.currentTarget.blur();
                if (!activeTab) return;
                if (onStepPage) onStepPage(1);
                else onGoToPage(currentDisplayPage + 1);
              }}
              title="Next page"
              aria-label="Next page"
            >
              <ChevronRight size={15} />
            </button>
          </div>
        </div>

        {/* Cluster 2: Layout Mode */}
        <div className="toolbar-group hide-sm">
          <button
            className={`tool-btn tool-btn-icon ${activeTab?.layout === 'single' ? 'active' : ''}`}
            disabled={!activeDoc}
            onClick={(e) => {
              e.currentTarget.blur();
              onSetLayout('single');
            }}
            title="Book Page (1 page)"
            aria-label="Single page view"
          >
            <Square size={14} />
          </button>
          <button
            className={`tool-btn tool-btn-icon ${activeTab?.layout === 'spread' ? 'active' : ''}`}
            disabled={!activeDoc}
            onClick={(e) => {
              e.currentTarget.blur();
              onSetLayout('spread');
            }}
            title="Book Spread (2 facing pages)"
            aria-label="Two-page spread view"
          >
            <Columns2 size={14} />
          </button>
          <button
            className={`tool-btn tool-btn-icon ${activeTab?.layout === 'continuous' ? 'active' : ''}`}
            disabled={!activeDoc}
            onClick={(e) => {
              e.currentTarget.blur();
              onSetLayout('continuous');
            }}
            title="Continuous Scroll"
            aria-label="Continuous scroll view"
          >
            <Rows3 size={14} />
          </button>
        </div>

        {/* Cluster 3: Optical Scale */}
        <div className="toolbar-group">
          <button
            className="tool-btn tool-btn-icon"
            disabled={!activeDoc}
            onClick={(e) => {
              e.currentTarget.blur();
              onZoomOut();
            }}
            title="Zoom out (-)"
            aria-label="Zoom out"
          >
            <ZoomOut size={14} />
          </button>
          <div className="zoom-input-wrap" title="Enter zoom % (35–300) and press Enter">
            <input
              ref={zoomInputRef}
              className="zoom-input"
              type="text"
              inputMode="numeric"
              aria-label="Zoom percentage"
              data-varead-zoom-input="true"
              disabled={!activeDoc}
              value={activeTab ? zoomDraft : '100'}
              onFocus={(e) => {
                e.currentTarget.select();
              }}
              onChange={(e) => setZoomDraft(e.target.value)}
              onBlur={() => {
                if (skipZoomBlurCommitRef.current) {
                  skipZoomBlurCommitRef.current = false;
                  return;
                }
                if (activeTab) commitZoomDraft(zoomDraft);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.stopPropagation();
                  skipZoomBlurCommitRef.current = true;
                  commitZoomDraft(zoomDraft);
                  const el = e.currentTarget;
                  el.blur();
                  window.setTimeout(() => {
                    el.blur();
                    skipZoomBlurCommitRef.current = false;
                  }, 0);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  skipZoomBlurCommitRef.current = true;
                  setZoomDraft(String(currentZoomPct));
                  const el = e.currentTarget;
                  el.blur();
                  window.setTimeout(() => {
                    el.blur();
                    skipZoomBlurCommitRef.current = false;
                  }, 0);
                }
              }}
            />
            <span
              className="zoom-pct-suffix"
              aria-hidden="true"
              onClick={() => !activeDoc || zoomInputRef.current?.focus()}
            >
              %
            </span>
          </div>
          <button
            className="tool-btn tool-btn-icon"
            disabled={!activeDoc}
            onClick={(e) => {
              e.currentTarget.blur();
              onZoomIn();
            }}
            title="Zoom in (+)"
            aria-label="Zoom in"
          >
            <ZoomIn size={14} />
          </button>
          <button
            className="tool-btn tool-btn-icon"
            disabled={!activeDoc}
            onClick={(e) => {
              e.currentTarget.blur();
              onResetZoom();
            }}
            title="Reset zoom to 100% (0)"
            aria-label="Reset zoom to 100%"
            data-varead-zoom-reset="true"
          >
            <RotateCcw size={13} />
          </button>
          {isFixedLayout && (
            <>
              <button
                className={`tool-btn hide-md ${activeTab?.fitMode === 'width' ? 'active' : ''}`}
                disabled={!activeDoc}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onFitWidth();
                }}
                title="Fit width"
              >
                <Scan size={13} />
                Fit W
              </button>
              <button
                className={`tool-btn hide-md ${activeTab?.fitMode === 'page' ? 'active' : ''}`}
                disabled={!activeDoc}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onFitPage();
                }}
                title="Fit page"
              >
                Fit P
              </button>
            </>
          )}
        </div>

        {/* Cluster 4: Study & Theme Tools */}
        <div className="toolbar-group">
          <button
            className="tool-btn tool-btn-icon"
            disabled={!activeDoc}
            onClick={onToggleSearch}
            title="Search in document (Ctrl+F)"
            aria-label="Search in document"
          >
            <Search size={14} />
          </button>
          <button
            className={`tool-btn tool-btn-icon ${isBookmarked ? 'active' : ''}`}
            disabled={!activeDoc}
            onClick={onToggleBookmark}
            title={isBookmarked ? 'Remove bookmark' : 'Bookmark current page'}
            aria-label="Toggle bookmark"
          >
            <Bookmark size={14} fill={isBookmarked ? 'currentColor' : 'none'} />
          </button>
          <button
            className={`tool-btn tool-btn-icon ${ttsOpen ? 'active' : ''}`}
            disabled={!activeDoc}
            onClick={onToggleTts}
            title="Read Aloud (sentence follow-along)"
            aria-label="Read Aloud"
            aria-pressed={ttsOpen}
          >
            <Volume2 size={14} />
          </button>
          <div className="toolbar-sep" />
          <button
            className={`tool-btn ${settingsOpen ? 'active' : ''}`}
            onClick={(e) => onToggleSettings(e.currentTarget)}
            title="Theme, Typography, CEFR & AI"
            aria-pressed={settingsOpen}
          >
            <SlidersHorizontal size={14} />
            <span className="hide-md">Study &amp; Look</span>
          </button>
        </div>
      </div>
      )}
    </header>
  );
};
