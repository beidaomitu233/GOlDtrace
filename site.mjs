// Independent, read-only web entry point. Keep server.mjs on loopback for the editor.
process.env.GOLD_SITE=process.argv.includes('--dev')&&!process.env.GOLD_SITE_ORIGIN?'preview':'1'
process.env.PORT=process.env.SITE_PORT||'4322'
await import('./server.mjs')
