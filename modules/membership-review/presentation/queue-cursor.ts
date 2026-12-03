export function rememberQueuePageCursor(
  history: readonly (string | null)[],
  pageIndex: number,
  cursor: string | null,
): (string | null)[] {
  const next = history.slice(0, pageIndex);
  next[pageIndex] = cursor;
  return next;
}
