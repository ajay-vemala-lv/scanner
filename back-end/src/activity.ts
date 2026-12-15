export type TimeRange = { start: number; end: number };

export function unionDuration(ranges: TimeRange[]): number {
  if (!ranges.length) return 0;
  const ordered = [...ranges].filter(range => range.end > range.start).sort((a, b) => a.start - b.start);
  if (!ordered.length) return 0;
  let start = ordered[0]!.start;
  let end = ordered[0]!.end;
  let total = 0;
  for (const range of ordered.slice(1)) {
    if (range.start <= end) end = Math.max(end, range.end);
    else { total += end - start; start = range.start; end = range.end; }
  }
  return total + end - start;
}

export function overlapDuration(left: TimeRange[], right: TimeRange[]): number {
  const a = mergeRanges(left);
  const b = mergeRanges(right);
  let i = 0;
  let j = 0;
  let total = 0;
  while (i < a.length && j < b.length) {
    total += Math.max(0, Math.min(a[i]!.end, b[j]!.end) - Math.max(a[i]!.start, b[j]!.start));
    if (a[i]!.end < b[j]!.end) i++;
    else j++;
  }
  return total;
}

function mergeRanges(ranges: TimeRange[]): TimeRange[] {
  const ordered = ranges.filter(range => range.end > range.start).sort((a, b) => a.start - b.start);
  const merged: TimeRange[] = [];
  for (const range of ordered) {
    const last = merged.at(-1);
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
    else merged.push({ ...range });
  }
  return merged;
}
