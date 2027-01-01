# Chord Scanner

Scan a song with chords, fix it, and transpose it. Reading happens on the device with Tesseract, so images are not uploaded.

Done: scan (one or two columns), review, paste text, editor with undo, song list, transpose, capo, ChordPro download, Google sign-in, band libraries with roles and invite links.
Next: setlists, performance mode, offline and sharing.

## Run

```bash
npm install
npm run dev
```

Without the two settings below, the app runs with no accounts and keeps songs on the device.

| Setting | Value |
|---|---|
| `VITE_SUPABASE_URL` | Supabase project URL |
| `VITE_SUPABASE_KEY` | Supabase publishable key. Never the secret key |

The database is in `supabase/migrations`. Who may do what is enforced there, not only in the app. Songs are edited on the device first and uploaded by `src/lib/data/sync.ts`.

## Test

| Command | Checks |
|---|---|
| `npm test` | Chords, transposing, ChordPro, scan logic |
| `npm run build && npm run e2e` | The whole app at phone and desktop size |
| `npm run test:db` | Roles and permissions. Needs `npx supabase start` |
| `npm run e2e:cloud` | Three people sharing a band library. Needs `npx supabase start` |
| `npm run scan:accuracy -- -v` | Scanner accuracy against songs with known answers |

To measure your own images, put `name.jpg` in `tests/fixtures/real` with the correct song as `name.cho`, or only its chord rows as `name.chords` (`G D/F# *2` means the row appears twice). That folder is not committed.

Generated fixtures named `heldout` are for judging accuracy, not for tuning the scanner.
