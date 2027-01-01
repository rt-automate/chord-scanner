export const MAX_TAGS = 10
export const MAX_TAG = 40

/** One spelling per tag, without what the song format cannot hold. */
export function cleanTags(tags: string[]): string[] {
  const out = new Map<string, string>()
  for (const t of tags) {
    const tag = t.replace(/[{},\s\u0000-\u001f]+/g, ' ').trim().slice(0, MAX_TAG).replace(/[\ud800-\udbff]$/, '').trim()
    if (tag && !out.has(tag.toLowerCase())) out.set(tag.toLowerCase(), tag)
  }
  return [...out.values()].slice(0, MAX_TAGS)
}

/** Read straight from the saved text, which is quicker than reading whole songs. */
export const tagsIn = (content: string) => cleanTags([...content.matchAll(/^[ \t]*\{[ \t]*tag[ \t]*:(.*)\}[ \t]*$/gim)].map((m) => m[1]!))

/** All tags of a library, each in the spelling used most. */
export function allTags(contents: string[]): string[] {
  const seen = new Map<string, Map<string, number>>()
  for (const t of contents.flatMap(tagsIn)) {
    const ways = seen.get(t.toLowerCase()) ?? new Map<string, number>()
    seen.set(t.toLowerCase(), ways.set(t, (ways.get(t) ?? 0) + 1))
  }
  return [...seen.values()].map((ways) => [...ways].sort((a, b) => b[1] - a[1])[0]![0]).sort((a, b) => a.localeCompare(b))
}
