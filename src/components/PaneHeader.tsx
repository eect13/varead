import React from 'react';
import {
  ArrowLeftRight,
  ArrowUpDown,
  Columns2,
  GripVertical,
  Rows2,
  X,
} from 'lucide-react';
import type { DocumentFormat, PaneId } from '../types/reader';

export interface PaneHeaderProps {
  paneId: PaneId;
  paneLabel?: string;
  title: string;
  format?: DocumentFormat;
  pageSummary?: string;
  splitDirection?: 'horizontal' | 'vertical';
  swapHorizontalTitle?: string;
  swapVerticalTitle?: string;
  onToggleSplitDirection?: () => void;
  onSwapHorizontal?: () => void;
  onSwapVertical?: () => void;
  onPaneDragStart?: (paneId: PaneId) => void;
  onPaneDragEnd?: () => void;
  onClosePane?: () => void;
}

export const PaneHeader: React.FC<PaneHeaderProps> = ({
  paneId,
  paneLabel,
  title,
  format,
  pageSummary,
  splitDirection,
  swapHorizontalTitle,
  swapVerticalTitle,
  onToggleSplitDirection,
  onSwapHorizontal,
  onSwapVertical,
  onPaneDragStart,
  onPaneDragEnd,
  onClosePane,
}) => {
  const canDrag = Boolean(onSwapHorizontal || onSwapVertical);

  return (
    <div
      className="pane-mini-header"
      draggable={canDrag}
      onDragStart={(e) => {
        if (!canDrag) return;
        e.dataTransfer.setData('application/x-varead-pane', paneId);
        e.dataTransfer.effectAllowed = 'move';
        onPaneDragStart?.(paneId);
      }}
      onDragEnd={() => onPaneDragEnd?.()}
      title={canDrag ? 'Drag header onto any pane to swap positions' : undefined}
    >
      <span className="pane-mini-title">
        {canDrag && <GripVertical size={12} className="pane-drag-grip" aria-hidden="true" />}
        {paneLabel && <span className="pane-num-pill">{paneLabel}</span>}
        {format && (
          <span className={`tab-format-dot fmt-${format}`} style={{ marginRight: 6 }}>
            {format}
          </span>
        )}
        {title}
        {pageSummary ? ` · ${pageSummary}` : ''}
      </span>
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
        {onToggleSplitDirection && (
          <button
            className="tool-btn tool-btn-icon"
            style={{ height: 22, width: 22 }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              e.currentTarget.blur();
              onToggleSplitDirection();
            }}
            title={splitDirection === 'vertical' ? 'Split panes Left / Right' : 'Stack panes Top / Bottom'}
            aria-label={splitDirection === 'vertical' ? 'Split panes Left and Right' : 'Stack panes Top and Bottom'}
            data-varead-split-orient="true"
          >
            {splitDirection === 'vertical' ? <Columns2 size={12} /> : <Rows2 size={12} />}
          </button>
        )}
        {onSwapHorizontal && (
          <button
            className="tool-btn tool-btn-icon"
            style={{ height: 22, width: 22 }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              e.currentTarget.blur();
              onSwapHorizontal();
            }}
            title={swapHorizontalTitle || 'Swap Left ↔ Right'}
            aria-label={swapHorizontalTitle || 'Swap Left and Right'}
            data-varead-swap-h="true"
          >
            <ArrowLeftRight size={12} />
          </button>
        )}
        {onSwapVertical && (
          <button
            className="tool-btn tool-btn-icon"
            style={{ height: 22, width: 22 }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              e.currentTarget.blur();
              onSwapVertical();
            }}
            title={swapVerticalTitle || 'Swap Top ↕ Bottom'}
            aria-label={swapVerticalTitle || 'Swap Top and Bottom'}
            data-varead-swap-v="true"
          >
            <ArrowUpDown size={12} />
          </button>
        )}
        {onClosePane && (
          <button
            className="tool-btn tool-btn-icon"
            style={{ height: 22, width: 22 }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              e.currentTarget.blur();
              onClosePane();
            }}
            title={paneLabel ? `Close Pane ${paneLabel.replace('P', '')}` : 'Close pane'}
            aria-label={paneLabel ? `Close Pane ${paneLabel.replace('P', '')}` : 'Close pane'}
          >
            <X size={13} />
          </button>
        )}
      </div>
    </div>
  );
};
