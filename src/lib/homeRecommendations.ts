export const defaultPicks = ['immich', 'kuma', 'coolify', 'ollama'];

export function pickSlugs(input: unknown): string[] {
  if (!Array.isArray(input)) return defaultPicks;
  const valid = input.filter((slug): slug is string =>
    typeof slug === 'string' && /^[a-z0-9][a-z0-9_-]{0,99}$/i.test(slug));
  return [...new Set(valid)].slice(0, 4);
}

/** Only published catalog entries qualify. Preserve catalog order for ties. */
export function recentPicks(
  projects: Array<{ slug: string; snapshot: { release: {date: string} | null } }>,
  news: Array<{ relatedSlug?: string; publishedAt?: string; source_kind: string }>,
): string[] {
  const dates = new Map(projects.map(p => [p.slug, p.snapshot.release?.date || '']));
  for (const item of news) {
    if (item.source_kind !== 'd1' || !item.relatedSlug || !item.publishedAt) continue;
    const current = dates.get(item.relatedSlug);
    if (current !== undefined && item.publishedAt > current) dates.set(item.relatedSlug, item.publishedAt);
  }
  return [...dates].sort((a,b) => b[1].localeCompare(a[1])).slice(0,4).map(([slug]) => slug);
}
