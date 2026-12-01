/**
 * The nearest ancestor that scrolls (overflow-y auto or scroll, with more
 * content than room). The home page's message box is sticky at the foot of
 * the shell's one scroll area; HomeComposer scrolls that area to its end
 * when its message appears, so the taller box sits under the page's last row
 * instead of over it (Lucy's phone check, 1 December 2026: the offline
 * message covered the "Explain this law…" suggestion).
 */
export interface ScrollNode {
  parentElement: ScrollNode | null;
  scrollHeight: number;
  clientHeight: number;
}

export function scrollParentOf<T extends ScrollNode>(
  node: T | null,
  overflowY: (element: T) => string = (element) => getComputedStyle(element as unknown as Element).overflowY,
): T | null {
  let current = (node?.parentElement ?? null) as T | null;
  while (current) {
    const overflow = overflowY(current);
    if ((overflow === 'auto' || overflow === 'scroll') && current.scrollHeight > current.clientHeight) return current;
    current = current.parentElement as T | null;
  }
  return null;
}
