/**
 * Runs an async step over a list one item at a time, keeping the order.
 *
 * Opening a picture decodes it, and a decoded 12-megapixel photo is about
 * 48 MB. Opening sixty at once holds all sixty, which is enough to close a
 * phone's tab before anything has run. One at a time holds one.
 */
export async function inTurn<T, R>(
  items: readonly T[],
  step: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = [];
  for (const item of items) out.push(await step(item));
  return out;
}
