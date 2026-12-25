// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file chatScrollGeometry.ts
 * @input A reader of the live scroller and the list's content block
 * @output A geometry source for the shared windowing engine, for a container
 *   or the page's own scroller
 * @position Prototype: Chat's scroller wiring for the measured engine
 */
import * as stylex from '@stylexjs/stylex';
import {observeResize} from '@astryxdesign/core/utils';
import {
  scrollEventTarget,
  scrollportTop,
  scrollsPage,
} from '@astryxdesign/core/internal/page-scroller';
import {setScrollAnchoringOff} from '@astryxdesign/core/internal/scroll-anchoring';
import type {ListWindowGeometry} from '@astryxdesign/core/internal/virtualization';

const styles = stylex.create({
  probe: {
    position: 'fixed',
    inset: 0,
    visibility: 'hidden',
    pointerEvents: 'none',
    zIndex: -1,
  },
});

function addViewportProbe(doc: Document): HTMLElement {
  const probe = doc.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.className = stylex.props(styles.probe).className ?? '';
  doc.body.appendChild(probe);
  return probe;
}

const EMPTY: ListWindowGeometry = Object.freeze({
  viewportHeight: 0,
  scrollTop: 0,
  startOffset: 0,
  isMeasured: false,
});

export function createChatScrollGeometry(
  getScroller: () => HTMLElement | null,
  getContent: () => HTMLElement | null,
) {
  let snapshot = EMPTY;
  const listeners = new Set<() => void>();
  const publish = (next: ListWindowGeometry) => {
    snapshot = next;
    listeners.forEach(listener => listener());
  };
  const refreshContent = () => {
    const el = getScroller();
    const start = getContent()?.firstElementChild;
    if (el == null || start == null) {
      return;
    }
    const {scrollTop, scrollHeight, clientHeight: viewportHeight} = el;
    publish({
      viewportHeight,
      scrollTop,
      scrollHeight,
      startOffset:
        start.getBoundingClientRect().top - scrollportTop(el) + scrollTop,
      isMeasured: true,
      revision: (snapshot.revision ?? 0) + 1,
    });
  };
  // One pass for every box that one layout resized.
  let isQueued = false;
  const queueRefresh = () => {
    if (!isQueued) {
      isQueued = true;
      queueMicrotask(() => {
        isQueued = false;
        if (listeners.size > 0) {
          refreshContent();
        }
      });
    }
  };
  const onResize = (entry: ResizeObserverEntry) => {
    if (entry.borderBoxSize !== undefined) {
      queueRefresh();
    }
  };
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      const el = getScroller();
      if (el == null) {
        return () => listeners.delete(listener);
      }
      const target = scrollEventTarget(el);
      // The page scroller's own box does not change with the viewport.
      const probe = scrollsPage(el) ? addViewportProbe(el.ownerDocument) : null;
      const stopProbe = probe && observeResize(probe, onResize);
      setScrollAnchoringOff(el, true);
      target.addEventListener('scroll', refreshContent, {passive: true});
      const stopResize = observeResize(el, onResize);
      refreshContent();
      return () => {
        listeners.delete(listener);
        setScrollAnchoringOff(el, false);
        target.removeEventListener('scroll', refreshContent);
        stopProbe?.();
        probe?.remove();
        stopResize();
      };
    },
    getSnapshot: () => snapshot,
    getServerSnapshot: () => EMPTY,
    refreshContent,
    queueRefresh,
  };
}
