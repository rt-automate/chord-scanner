export interface SetlistItem {
  /** Its own id, because a song can be in the list twice. */
  id: string
  songId: string
  /** Only shown when the song itself is no longer there. */
  title: string
  /** The key everyone hears. */
  key: string
  note: string
}

export interface Setlist {
  name: string
  /** yyyy-mm-dd, or empty. */
  date: string
  items: SetlistItem[]
}

export const MAX_ITEMS = 200
export const MAX_NAME = 200
export const MAX_NOTE = 300

/** Within the limits of the database, which also cannot store control characters or half an emoji. */
const clip = (s: string, max: number) => s.slice(0, max).replace(/[\ud800-\udbff]$/, '').replace(/[\u0000-\u001f]/g, ' ')

/** Always the same text for the same setlist, so two copies can be compared. */
export const formatSetlist = (s: Setlist): string =>
  JSON.stringify({
    name: clip(s.name, MAX_NAME),
    date: /^\d{4}-\d\d-\d\d$/.test(s.date) ? s.date : '',
    items: s.items.slice(0, MAX_ITEMS).map((i) => ({ id: i.id, songId: i.songId, title: clip(i.title, 200), key: clip(i.key, 20), note: clip(i.note, MAX_NOTE) })),
  })

export const parseSetlist = (content: string): Setlist => JSON.parse(content) as Setlist

/** The next ones first, soonest on top. Then those without a date, then past ones, newest on top. */
export function bySchedule<T extends { date: string; updatedAt: number }>(lists: T[], today: string): T[] {
  const group = (l: T) => (!l.date ? 1 : l.date >= today ? 0 : 2)
  return [...lists].sort((a, b) =>
    group(a) - group(b) || (group(a) === 0 ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)) || b.updatedAt - a.updatedAt)
}
