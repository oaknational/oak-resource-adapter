"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { getBreakpoint } from "@oaknational/oak-components";
import { styled } from "styled-components";

type StickySlot = Readonly<{
  element: HTMLDivElement;
  reportHeight: (key: string, height: number) => void;
}>;

const StickySlotContext = createContext<StickySlot | null>(null);

const OFFSET_PROPERTY = "--sticky-slot-height";

/** The height of what is pinned to the top of the dialog, for sticky content to sit below. */
export const stickySlotOffset = `var(${OFFSET_PROPERTY}, 0px)`;

// Cancels the padding OakModal's fullscreen content puts around its children, so
// the slot spans the dialog and pins to the top of its scrolling area. It has no
// height, so what it holds overlays the content instead of pushing it down.
const SlotElement = styled.div`
  position: sticky;
  top: 0;
  z-index: 2;
  height: 0;
  margin: -3.5rem -1.5rem 3.5rem;

  @media (min-width: ${getBreakpoint("small")}px) {
    margin-inline: -4rem;
  }
`;

const Pinned = styled.div`
  position: absolute;
  inset-inline: 0;
  top: 0;
`;

function scrollContainerOf(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node !== null; node = node.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(node).overflowY)) return node;
  }
  return null;
}

const SLOT_KEY = "slot";

export function StickySlotProvider({ children }: Readonly<{ children: ReactNode }>) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const heights = useRef(new Map<string, number>());
  // The scroll container belongs to OakModal, outside this tree, so the offset is
  // set on it directly. Its scroll padding keeps a focused control clear of
  // everything pinned, the slot and whatever sticks below it.
  const reportHeight = useCallback(
    (key: string, height: number) => {
      if (height === 0) heights.current.delete(key);
      else heights.current.set(key, height);
      const scroller = element === null ? null : scrollContainerOf(element);
      if (scroller === null) return;
      const pinned = [...heights.current.values()].reduce((sum, h) => sum + h, 0);
      scroller.style.setProperty(
        OFFSET_PROPERTY,
        `${heights.current.get(SLOT_KEY) ?? 0}px`,
      );
      scroller.style.scrollPaddingTop = `${pinned}px`;
    },
    [element],
  );
  const slot = useMemo(
    () => (element === null ? null : { element, reportHeight }),
    [element, reportHeight],
  );
  return (
    <StickySlotContext.Provider value={slot}>
      <SlotElement ref={setElement} />
      {children}
    </StickySlotContext.Provider>
  );
}

function usePinnedHeight(key: string) {
  const slot = useContext(StickySlotContext);
  const [node, setNode] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (slot === null || node === null) return;
    const observer = new ResizeObserver(() => {
      slot.reportHeight(key, node.getBoundingClientRect().height);
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
      slot.reportHeight(key, 0);
    };
  }, [key, slot, node]);

  return setNode;
}

/**
 * For content that sticks below the slot: a ref that counts its height in the
 * space the dialog keeps clear for focus.
 */
export function useStickyBelowSlot() {
  return usePinnedHeight(useId());
}

/** Pins its children across the top of the dialog while it scrolls. */
export function StickyToDialog({ children }: Readonly<{ children: ReactNode }>) {
  const slot = useContext(StickySlotContext);
  const setPinned = usePinnedHeight(SLOT_KEY);
  return slot === null
    ? null
    : createPortal(<Pinned ref={setPinned}>{children}</Pinned>, slot.element);
}
