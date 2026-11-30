// Core-read latency under load. Start the server first, then: npm run loadtest -- http://localhost:8787 20 15
const [base = 'http://localhost:8787', users = '20', secs = '15'] = process.argv.slice(2)
const cat = await (await fetch(base + '/api/catalogue')).json() as any
const paths = ['/api/catalogue', '/api/catalogue?lat=6.6935&lng=-1.625', '/api/catalogue?q=jollof', '/api/auth/me', ...cat.vendors.map((v: any) => '/api/catalogue/' + v.slug)]
const times: number[] = []
let errors = 0, limited = 0
const end = Date.now() + Number(secs) * 1000
await Promise.all(Array.from({ length: Number(users) }, async (_, i) => {
  await new Promise(r => setTimeout(r, i * 37))
  while (Date.now() < end) {
    const t = performance.now(), r = await fetch(base + paths[Math.floor(Math.random() * paths.length)]).catch(() => null)
    await r?.arrayBuffer()
    if (r?.status === 429) limited++; else if (!r?.ok) errors++; else times.push(performance.now() - t)
    await new Promise(r => setTimeout(r, 2500)) // people read menus between taps
  }
}))
times.sort((a, b) => a - b)
const p = (x: number) => Math.round(times[Math.floor(times.length * x)] ?? 0)
console.log({ requests: times.length, errors, limited, p50: p(.5), p95: p(.95), p99: p(.99), target: 'p95 below 800 ms' })
export {}
