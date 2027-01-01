import { handle } from './handler.ts'

Deno.serve(async (request) => {
  try {
    return await handle(request, { supabaseUrl: Deno.env.get('SUPABASE_URL')!, youtubeKey: Deno.env.get('YOUTUBE_API_KEY') })
  } catch (e) {
    console.error(e)
    return new Response('{"error":"failed"}', { status: 502, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' } })
  }
})
