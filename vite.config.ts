import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { offline } from './scripts/offline-plugin.mjs'

export default defineConfig({ plugins: [react(), tailwindcss(), offline()], test: { include: ['src/**/*.test.ts', 'supabase/functions/**/*.test.ts'] } })
