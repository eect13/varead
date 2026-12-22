import { describe, expect, it } from 'vitest';
import {
  assignTabToPaneUnique,
  closePaneState,
  closeTabInDesk,
  getPaneSwapTargets,
  reconcileDeskPaneTabs,
  resolveTabSelection,
  swapPaneState,
  type DeskMultiPaneState,
} from '../data/deskPanes';
import type { VirtualBookPageMap } from '../types/reader';

function makeMap(total: number): VirtualBookPageMap {
  return {
    source: 'estimated',
    totalBookPages: total,
    spans: [{ chapterIndex: 1, startPage: 1, endPage: total, pageCount: total }],
  };
}

function sampleState(): DeskMultiPaneState {
  return {
    deskMode: 3,
    paneTabIds: {
      'pane-1': 'tab-a',
      'pane-2': 'tab-b',
      'pane-3': 'tab-c',
      'pane-4': null,
    },
    bookPages: {
      'pane-1': 12,
      'pane-2': 5,
      'pane-3': 88,
    },
    measuredPageMaps: {
      'pane-1': { docId: 'doc-a', map: makeMap(100) },
      'pane-2': { docId: 'doc-b', map: makeMap(40) },
      'pane-3': { docId: 'doc-c', map: makeMap(216) },
    },
    effectiveScales: {
      'pane-1': 1.25,
      'pane-2': 0.9,
      'pane-3': 1.5,
      'pane-4': 1,
    },
    searchOpenPane: 'pane-1',
    focusedPane: 'pane-1',
  };
}

describe('deskPanes multi-pane state helpers', () => {
  it('swaps all per-pane state atomically between two panes and moves focus', () => {
    const initial = sampleState();
    const next = swapPaneState(initial, 'pane-1', 'pane-2');

    expect(next.paneTabIds['pane-1']).toBe('tab-b');
    expect(next.paneTabIds['pane-2']).toBe('tab-a');
    expect(next.paneTabIds['pane-3']).toBe('tab-c');
    expect(next.bookPages['pane-1']).toBe(5);
    expect(next.bookPages['pane-2']).toBe(12);
    expect(next.measuredPageMaps['pane-1']?.docId).toBe('doc-b');
    expect(next.measuredPageMaps['pane-2']?.docId).toBe('doc-a');
    expect(next.effectiveScales['pane-1']).toBe(0.9);
    expect(next.effectiveScales['pane-2']).toBe(1.25);
    expect(next.searchOpenPane).toBe('pane-2');
    expect(next.focusedPane).toBe('pane-2');
  });

  it('handles swap wrap-around in 3-pane mode and undefined bookPages cleanly', () => {
    const initial = sampleState();
    delete initial.bookPages['pane-1'];
    const next = swapPaneState(initial, 'pane-3', 'pane-1');

    expect(next.paneTabIds['pane-3']).toBe('tab-a');
    expect(next.paneTabIds['pane-1']).toBe('tab-c');
    expect(next.bookPages['pane-1']).toBe(88);
    expect(next.bookPages['pane-3']).toBeUndefined();
    expect(next.searchOpenPane).toBe('pane-3');
    expect(next.focusedPane).toBe('pane-3');
  });

  it('closes Pane 1 in 2-pane mode and keeps Pane 2 surviving in Pane 1', () => {
    const twoPane: DeskMultiPaneState = {
      ...sampleState(),
      deskMode: 2,
      paneTabIds: {
        'pane-1': 'tab-a',
        'pane-2': 'tab-b',
        'pane-3': null,
        'pane-4': null,
      },
      searchOpenPane: 'pane-2',
      focusedPane: 'pane-2',
    };
    const next = closePaneState(twoPane, ['pane-1', 'pane-2'], 'pane-1');

    expect(next.deskMode).toBe(1);
    expect(next.paneTabIds['pane-1']).toBe('tab-b');
    expect(next.paneTabIds['pane-2']).toBeNull();
    expect(next.bookPages['pane-1']).toBe(5);
    expect(next.measuredPageMaps['pane-1']?.docId).toBe('doc-b');
    expect(next.effectiveScales['pane-1']).toBe(0.9);
    expect(next.searchOpenPane).toBe('pane-1');
    expect(next.focusedPane).toBe('pane-1');
  });

  it('closes Pane 2 in 3-pane mode and compacts Pane 3 into Pane 2', () => {
    const initial = sampleState();
    const next = closePaneState(initial, ['pane-1', 'pane-2', 'pane-3'], 'pane-2');

    expect(next.deskMode).toBe(2);
    expect(next.paneTabIds['pane-1']).toBe('tab-a');
    expect(next.paneTabIds['pane-2']).toBe('tab-c');
    expect(next.paneTabIds['pane-3']).toBeNull();
    expect(next.bookPages['pane-2']).toBe(88);
    expect(next.measuredPageMaps['pane-2']?.docId).toBe('doc-c');
    expect(next.effectiveScales['pane-2']).toBe(1.5);
    expect(next.searchOpenPane).toBe('pane-1');
    expect(next.focusedPane).toBe('pane-1');
  });

  it('clears searchOpenPane and resets focus to pane-1 when closing the focused/searching pane', () => {
    const initial = sampleState();
    const next = closePaneState(initial, ['pane-1', 'pane-2', 'pane-3'], 'pane-1');

    expect(next.deskMode).toBe(2);
    expect(next.paneTabIds['pane-1']).toBe('tab-b');
    expect(next.paneTabIds['pane-2']).toBe('tab-c');
    expect(next.searchOpenPane).toBeNull();
    expect(next.focusedPane).toBe('pane-1');
  });

  it('computes exact spatial Left/Right and Up/Down swap targets with zero diagonal jumps', () => {
    // 1-pane
    expect(getPaneSwapTargets(1, 'pane-1')).toEqual({ horizontal: null, vertical: null });

    // 2-pane horizontal (Left | Right)
    expect(getPaneSwapTargets(2, 'pane-1', 'horizontal').horizontal).toBe('pane-2');
    expect(getPaneSwapTargets(2, 'pane-1', 'horizontal').vertical).toBeNull();
    expect(getPaneSwapTargets(2, 'pane-2', 'horizontal').horizontal).toBe('pane-1');

    // 2-pane vertical (Top / Bottom)
    expect(getPaneSwapTargets(2, 'pane-1', 'vertical').horizontal).toBeNull();
    expect(getPaneSwapTargets(2, 'pane-1', 'vertical').vertical).toBe('pane-2');
    expect(getPaneSwapTargets(2, 'pane-2', 'vertical').vertical).toBe('pane-1');

    // 3-pane ([P1 | P2] / [P1 | P3])
    expect(getPaneSwapTargets(3, 'pane-1')).toMatchObject({ horizontal: 'pane-2', vertical: null });
    expect(getPaneSwapTargets(3, 'pane-2')).toMatchObject({ horizontal: 'pane-1', vertical: 'pane-3' });
    expect(getPaneSwapTargets(3, 'pane-3')).toMatchObject({ horizontal: 'pane-1', vertical: 'pane-2' });

    // 4-pane 2×2 ([P1 | P2] / [P3 | P4])
    expect(getPaneSwapTargets(4, 'pane-1')).toMatchObject({ horizontal: 'pane-2', vertical: 'pane-3' });
    expect(getPaneSwapTargets(4, 'pane-2')).toMatchObject({ horizontal: 'pane-1', vertical: 'pane-4' });
    expect(getPaneSwapTargets(4, 'pane-3')).toMatchObject({ horizontal: 'pane-4', vertical: 'pane-1' });
    expect(getPaneSwapTargets(4, 'pane-4')).toMatchObject({ horizontal: 'pane-3', vertical: 'pane-2' });
  });

  it('assignTabToPaneUnique clears the tabId from every other pane slot', () => {
    const start = {
      'pane-1': 'tab-a',
      'pane-2': 'tab-b',
      'pane-3': 'tab-a', // stale duplicate
      'pane-4': null,
    };
    const next = assignTabToPaneUnique(start, 'pane-2', 'tab-a');
    expect(next).toEqual({
      'pane-1': null,
      'pane-2': 'tab-a',
      'pane-3': null,
      'pane-4': null,
    });
  });

  it('resolveTabSelection focuses owner pane instead of duplicating an already-visible tab', () => {
    const paneTabIds = {
      'pane-1': 'tab-a',
      'pane-2': 'tab-b',
      'pane-3': 'tab-c',
      'pane-4': null,
    };
    const active = ['pane-1', 'pane-2'] as const;

    // Clicking tab-a (already visible in pane-1) while pane-2 is focused
    const focusedExisting = resolveTabSelection(paneTabIds, [...active], 'pane-2', 'tab-a');
    expect(focusedExisting.switchedFocusOnly).toBe(true);
    expect(focusedExisting.focusedPane).toBe('pane-1');
    expect(focusedExisting.paneTabIds).toEqual(paneTabIds);

    // Selecting hidden tab-c assigns it uniquely to pane-2 and clears stale inactive pane-3
    const assignedHidden = resolveTabSelection(paneTabIds, [...active], 'pane-2', 'tab-c');
    expect(assignedHidden.switchedFocusOnly).toBe(false);
    expect(assignedHidden.focusedPane).toBe('pane-2');
    expect(assignedHidden.paneTabIds).toEqual({
      'pane-1': 'tab-a',
      'pane-2': 'tab-c',
      'pane-3': null,
      'pane-4': null,
    });
  });

  it('reconcileDeskPaneTabs leaves extra panes empty without cloning and deduplicates stale slots', () => {
    const twoTabs = [
      { tabId: 'tab-a', docId: 'doc-a' },
      { tabId: 'tab-b', docId: 'doc-b' },
    ];

    // 1 -> 2 -> 3 -> 4 panes with only 2 tabs: pane-3 and pane-4 stay null
    const m1 = { 'pane-1': 'tab-a', 'pane-2': null, 'pane-3': null, 'pane-4': null };
    const m2 = reconcileDeskPaneTabs(m1, twoTabs, 2);
    expect(m2).toEqual({ 'pane-1': 'tab-a', 'pane-2': 'tab-b', 'pane-3': null, 'pane-4': null });

    const m3 = reconcileDeskPaneTabs(m2, twoTabs, 3);
    expect(m3).toEqual({ 'pane-1': 'tab-a', 'pane-2': 'tab-b', 'pane-3': null, 'pane-4': null });

    const m4 = reconcileDeskPaneTabs(m3, twoTabs, 4);
    expect(m4).toEqual({ 'pane-1': 'tab-a', 'pane-2': 'tab-b', 'pane-3': null, 'pane-4': null });

    // Corrupted duplicate state is scrubbed clean while preserving first valid slot for each tab
    const corrupted = {
      'pane-1': 'tab-a',
      'pane-2': 'tab-a',
      'pane-3': 'tab-b',
      'pane-4': 'tab-b',
    };
    expect(reconcileDeskPaneTabs(corrupted, twoTabs, 4)).toEqual({
      'pane-1': 'tab-a',
      'pane-2': null,
      'pane-3': 'tab-b',
      'pane-4': null,
    });

    // Switching 4 -> 2 -> 4 when tab-b was in pane-3 never resurrects a duplicate
    const p1p3 = { 'pane-1': 'tab-a', 'pane-2': null, 'pane-3': 'tab-b', 'pane-4': null };
    const downTo2 = reconcileDeskPaneTabs(p1p3, twoTabs, 2);
    expect(downTo2).toEqual({ 'pane-1': 'tab-a', 'pane-2': 'tab-b', 'pane-3': null, 'pane-4': null });
    const backTo4 = reconcileDeskPaneTabs(downTo2, twoTabs, 4);
    expect(backTo4).toEqual({ 'pane-1': 'tab-a', 'pane-2': 'tab-b', 'pane-3': null, 'pane-4': null });
  });

  it('closeTabInDesk never duplicates a tab visible in another active pane', () => {
    // 2-pane mode with only 2 tabs: closing tab-a leaves pane-1 empty and focuses pane-2
    const twoPane = { 'pane-1': 'tab-a', 'pane-2': 'tab-b', 'pane-3': null, 'pane-4': null };
    const res1 = closeTabInDesk(twoPane, ['pane-1', 'pane-2'], [{ tabId: 'tab-b' }], 'tab-a', 'pane-1');
    expect(res1.paneTabIds).toEqual({ 'pane-1': null, 'pane-2': 'tab-b', 'pane-3': null, 'pane-4': null });
    expect(res1.focusedPane).toBe('pane-2');

    // 2-pane mode with a hidden 3rd tab: closing tab-a fills pane-1 with tab-c
    const withThird = { 'pane-1': 'tab-a', 'pane-2': 'tab-b', 'pane-3': 'tab-c', 'pane-4': null };
    const res2 = closeTabInDesk(
      withThird,
      ['pane-1', 'pane-2'],
      [{ tabId: 'tab-b' }, { tabId: 'tab-c' }],
      'tab-a',
      'pane-1'
    );
    expect(res2.paneTabIds).toEqual({ 'pane-1': 'tab-c', 'pane-2': 'tab-b', 'pane-3': null, 'pane-4': null });
    expect(res2.focusedPane).toBe('pane-1');

    // 1-pane mode with hidden tab-b: closing tab-a promotes tab-b into pane-1
    const onePane = { 'pane-1': 'tab-a', 'pane-2': 'tab-b', 'pane-3': null, 'pane-4': null };
    const res3 = closeTabInDesk(onePane, ['pane-1'], [{ tabId: 'tab-b' }], 'tab-a', 'pane-1');
    expect(res3.paneTabIds).toEqual({ 'pane-1': 'tab-b', 'pane-2': null, 'pane-3': null, 'pane-4': null });
    expect(res3.focusedPane).toBe('pane-1');
  });

  it('preserves strict tabId uniqueness across 12 consecutive spatial swaps in 4-pane mode', () => {
    let state: DeskMultiPaneState = {
      deskMode: 4,
      paneTabIds: {
        'pane-1': 'tab-a',
        'pane-2': 'tab-b',
        'pane-3': null,
        'pane-4': null,
      },
      bookPages: { 'pane-1': 3, 'pane-2': 7 },
      measuredPageMaps: {},
      effectiveScales: { 'pane-1': 1, 'pane-2': 1.1, 'pane-3': 1, 'pane-4': 1 },
      searchOpenPane: null,
      focusedPane: 'pane-1',
    };

    const swaps: Array<['pane-1' | 'pane-2' | 'pane-3' | 'pane-4', 'pane-1' | 'pane-2' | 'pane-3' | 'pane-4']> = [
      ['pane-1', 'pane-2'],
      ['pane-1', 'pane-3'],
      ['pane-2', 'pane-4'],
      ['pane-3', 'pane-4'],
      ['pane-4', 'pane-2'],
      ['pane-3', 'pane-1'],
      ['pane-1', 'pane-2'],
      ['pane-2', 'pane-4'],
      ['pane-4', 'pane-3'],
      ['pane-3', 'pane-1'],
      ['pane-1', 'pane-3'],
      ['pane-2', 'pane-1'],
    ];

    for (const [a, b] of swaps) {
      state = swapPaneState(state, a, b);
      const nonNull = Object.values(state.paneTabIds).filter((v): v is string => v !== null);
      expect(nonNull).toHaveLength(2);
      expect(new Set(nonNull).size).toBe(2);
      expect(new Set(nonNull)).toEqual(new Set(['tab-a', 'tab-b']));
    }
  });
});
