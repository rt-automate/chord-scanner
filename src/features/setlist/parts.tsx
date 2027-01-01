import { settleSetlist, type SetlistRecord } from '../../lib/data/setlists'
import { parseSetlist } from '../../lib/song/setlist'
import { Settle } from '../song/Settle'

export const nameOf = (s: { name: string }) => s.name || 'Untitled setlist'

/** A date without a time zone, so it never shifts by a day. */
export function dayOf(date: string) {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y!, m! - 1, d!).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
}
export function today() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const SettleSetlist = ({ record }: { record: SetlistRecord }) => (
  <Settle
    record={record} what="setlist" settle={settleSetlist}
    show={(content) => {
      const s = parseSetlist(content)
      return (
        <>
          <p className="font-semibold">{nameOf(s)}{s.date && `, ${dayOf(s.date)}`}</p>
          <ol className="list-decimal pl-6">{s.items.map((i) => <li key={i.id}>{i.title || 'Untitled song'} ({i.key}){i.note && `: ${i.note}`}</li>)}</ol>
        </>
      )
    }}
  />
)
