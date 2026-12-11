/**
 * The page strip's list operations. Pure, so reordering can be tested without a
 * pointer, and the keyboard and the drag share one definition of "move".
 */

export function movePage<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= list.length) return [...list];
  const target = Math.max(0, Math.min(list.length - 1, to));
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(target, 0, item!);
  return next;
}

/** Puts a copy straight after the original, so it is found where it was made. */
export function duplicatePage<T>(
  list: readonly T[],
  index: number,
  copy: (item: T) => T,
): T[] {
  if (index < 0 || index >= list.length) return [...list];
  const next = [...list];
  next.splice(index + 1, 0, copy(list[index]!));
  return next;
}

export function removePage<T>(list: readonly T[], index: number): T[] {
  return list.filter((_, i) => i !== index);
}
