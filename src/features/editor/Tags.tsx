import { useState } from 'react'
import { useSongs } from '../../lib/data/songs'
import type { Space } from '../../lib/data/db'
import { allTags, cleanTags, MAX_TAG, MAX_TAGS } from '../../lib/song/tags'

export function Tags({ space, tags, onChange }: { space: Space; tags: string[]; onChange: (tags: string[]) => void }) {
  const [draft, setDraft] = useState('')
  const { value: songs = [] } = useSongs(space)
  const has = (t: string) => tags.some((x) => x.toLowerCase() === t.toLowerCase())
  const known = allTags(songs.map((s) => s.content))
  const ideas = known.filter((t) => !has(t) && t.toLowerCase().includes(draft.trim().toLowerCase())).slice(0, 8)
  const add = (text: string) => {
    // Written like the tag that is already there, so "worship" and "Worship" stay one.
    const next = cleanTags([...tags, ...text.split(',').map((t) => known.find((k) => k.toLowerCase() === t.trim().toLowerCase()) ?? t)])
    setDraft('')
    if (next.length !== tags.length) onChange(next)
  }
  const full = tags.length >= MAX_TAGS
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 text-sm font-medium">Tags</legend>
      {tags.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-2">
          {tags.map((t) => (
            <li key={t}><button type="button" className="btn max-w-full px-3" aria-label={`Remove tag ${t}`} onClick={() => onChange(tags.filter((x) => x !== t))}><span className="truncate">{t}</span><span aria-hidden>✕</span></button></li>
          ))}
        </ul>
      )}
      {full ? <p className="text-sm text-soft">A song can have up to {MAX_TAGS} tags.</p> : (
        <>
          <div className="flex gap-2">
            <input
              aria-label="New tag" className="field min-w-0 flex-1" placeholder="Like: Opening, Christmas" maxLength={MAX_TAG * 2} value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); add(draft) } }}
            />
            <button type="button" className="btn" disabled={!draft.trim()} onClick={() => add(draft)}>Add tag</button>
          </div>
          {ideas.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-sm text-soft">Used before:</span>
              {ideas.map((t) => <button type="button" key={t} className="btn max-w-full px-3" aria-label={`Add tag ${t}`} onClick={() => add(t)}><span className="truncate">{t}</span></button>)}
            </div>
          )}
        </>
      )}
    </fieldset>
  )
}
