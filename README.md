# Chord Scanner

Scan a song with chords, fix it, and transpose it. Reading happens on the device with Tesseract, so scanned images are not uploaded.

Done: scan (one or two columns), review, paste text, editor with undo, song list, transpose, capo, ChordPro download, Google sign-in, band libraries with roles and invite links, setlists, performance mode with pages or auto-scroll,
share links, PDF, opening without internet, home screen install,
tags, backup and import, guitar chord diagrams, light and dark, YouTube videos with their key, images and PDFs attached to songs.

## Run

```bash
npm install
npm run dev
```

Production builds use the cloud settings in `.env.production`. `npm run dev` has none, so it runs without accounts and keeps songs on the device. To use a cloud there too, put these in `.env.local`:

| Setting | Value |
|---|---|
| `VITE_SUPABASE_URL` | Supabase project URL |
| `VITE_SUPABASE_KEY` | Supabase publishable key. Never the secret key |

The database is in `supabase/migrations`. Who may do what is enforced there, not only in the app. Songs are edited on the device first and uploaded by `src/lib/data/sync.ts`.

Files attached to a song are in the private Storage bucket `sheets`, described by the table `song_files`, and shown with pdf.js. The migrations create the bucket and its rules.

Searching YouTube goes through the Edge Function in `supabase/functions/youtube-search`, for signed-in people only. It needs the secret `YOUTUBE_API_KEY`. Without it, pasted links still play.

## Test

| Command | Checks |
|---|---|
| `npm test` | Chords, transposing, ChordPro, scan logic |
| `npm run build && npm run e2e` | The whole app at phone and desktop size |
| `npm run test:db` | Roles and permissions. Needs `npx supabase start` |
| `npm run e2e:perform` | Performance mode at several screen sizes. Needs `npm run build` |
| `npm run e2e:library` | Tags, backup and import, chord diagrams, colors. Needs `npm run build` |
| `npm run e2e:video` | YouTube videos, with a stand-in for YouTube. Needs `npm run build` |
| `npm run e2e:files` | Images and PDFs attached to songs. Needs `npm run build` |
| `npm run e2e:offline` | Opening with the server gone, PDF, updating. Needs `pdftotext` |
| `npm run e2e:cloud` | Three people sharing a band library. Needs `npx supabase start` |
| `npm run scan:accuracy -- -v` | Scanner accuracy against songs with known answers |

To measure your own images, put `name.jpg` in `tests/fixtures/real` with the correct song as `name.cho`, or only its chord rows as `name.chords` (`G D/F# *2` means the row appears twice). That folder is not committed.

Generated fixtures named `heldout` are for judging accuracy, not for tuning the scanner.
