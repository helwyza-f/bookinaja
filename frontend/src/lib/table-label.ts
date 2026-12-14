/** Older tables store just the number. Named tables keep their full label. */
export function formatTableLabel(label: string, defaultPrefix = "Meja"): string {
  const name = label.trim();
  return /^\d+$/.test(name) ? `${defaultPrefix} ${name}` : name;
}

export function storeTableLabel(label: string, defaultPrefix: string): string {
  const name = label.trim();
  const prefix = `${defaultPrefix.toLowerCase()} `;
  const suffix = name.slice(prefix.length);
  return name.toLowerCase().startsWith(prefix) && /^\d+$/.test(suffix) ? suffix : name;
}

export function nextTableNumber(existing: string[], prefix: string, defaultPrefix: string): number {
  const start = `${prefix.trim().toLowerCase()} `;
  let maxNumber = 0;
  for (const label of existing) {
    const normalized = formatTableLabel(label, defaultPrefix).toLowerCase();
    if (!normalized.startsWith(start)) continue;
    const suffix = normalized.slice(start.length);
    if (!/^\d+$/.test(suffix)) continue;
    const number = Number(suffix);
    if (Number.isSafeInteger(number)) maxNumber = Math.max(maxNumber, number);
  }
  return maxNumber + 1;
}

export function batchTableLabels(
  existing: string[],
  prefix: string,
  defaultPrefix: string,
  from: string,
  to: string,
): string[] {
  const first = Number(from);
  const last = Number(to);
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first < 1 || last < first || last - first >= 100) {
    return [];
  }
  const taken = new Set(existing.map((label) => formatTableLabel(label, defaultPrefix).toLowerCase()));
  return Array.from({ length: last - first + 1 }, (_, offset) => `${prefix.trim() || defaultPrefix} ${first + offset}`)
    .filter((label) => !taken.has(label.toLowerCase()));
}
