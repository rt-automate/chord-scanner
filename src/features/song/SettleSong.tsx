import { settleSong, type SongRecord } from '../../lib/data/songs'
import { parseChordPro } from '../../lib/song/chordpro'
import { Settle } from './Settle'
import { SongBody } from './SongBody'

export const SettleSong = ({ record }: { record: SongRecord }) => (
  <Settle record={record} what="song" settle={settleSong} show={(content) => <div className="text-lg"><SongBody lines={parseChordPro(content).lines} /></div>} />
)
