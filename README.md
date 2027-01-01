# Chord Scanner

Scan a song with chords, fix it, and transpose it. Reading happens on the device with Tesseract, so images are not uploaded.

Done: scan (one or two columns), review, paste text, editor with undo, song list saved on the device, transpose, capo, ChordPro download.
Next: cloud and band library, setlists, performance mode, offline and sharing.

## Run

```bash
npm install
npm run dev
```

## Test

| Command | Checks |
|---|---|
| `npm test` | Chords, transposing, ChordPro, scan logic |
| `npm run build && npm run e2e` | The whole app at phone and desktop size |
| `npm run scan:accuracy -- -v` | Scanner accuracy against songs with known answers |

To measure your own images, put `name.jpg` in `tests/fixtures/real` with the correct song as `name.cho`, or only its chord rows as `name.chords` (`G D/F# *2` means the row appears twice). That folder is not committed.

Generated fixtures named `heldout` are for judging accuracy, not for tuning the scanner.
