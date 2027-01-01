import { execFileSync } from 'node:child_process'

/** Address and keys of the local test database. Never the real project: tests create and delete accounts. */
export function localSupabase() {
  const env = process.env.API_URL
    ? process.env
    : Object.fromEntries(
        execFileSync('npx', ['supabase', 'status', '-o', 'env'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
          .split('\n').flatMap((l) => [l.match(/^(\w+)="?(.*?)"?$/)].filter(Boolean).map((m) => [m[1], m[2]])),
      )
  const { API_URL: url, ANON_KEY: anonKey, SERVICE_ROLE_KEY: serviceKey } = env
  if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(url ?? '')) throw new Error('Start the local database first: npx supabase start')
  return { url, anonKey, serviceKey }
}
