// Runs the API (auto-restarting) and the Vite dev server together on http://localhost:5173
import { spawn } from 'node:child_process'
const env = { ...process.env, APP_URL: 'http://localhost:5173' }
const kids = [
  spawn(process.execPath, ['--watch-path=server', '--watch-path=shared', 'server/index.ts'], { stdio: 'inherit', env }),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--config', 'web/vite.config.ts'], { stdio: 'inherit', env }),
]
const stop = () => { kids.forEach(k => k.kill()); process.exit() }
process.on('SIGINT', stop); process.on('SIGTERM', stop)
