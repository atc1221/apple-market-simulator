import {readFile, writeFile, rename} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {jst, merge, parseCsv, sources, sku, validate} from '../public/core.js'

const maxBytes = 5_000_000

export async function fetchRows(source, url, fetcher = fetch) {
  const address = new URL(url)
  if (address.protocol !== 'https:' || address.username || address.password)
    throw new Error('Feed must use HTTPS without URL credentials')
  const response = await fetcher(address,{signal:AbortSignal.timeout(15000),redirect:'error',
    headers:{accept:'application/json','user-agent':'AppleMarketJP/2.0 (authorized feed integration)'}})
  if (!response.ok) throw new Error('HTTP '+response.status)
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw new Error('Expected application/json')
  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  try {
    while (true) {
      const {value,done} = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxBytes) throw new Error('Feed exceeds size limit')
      chunks.push(value)
    }
  } finally {
    await reader.cancel()
  }
  const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if (!Array.isArray(parsed.rows) || !parsed.rows.length) throw new Error('Empty feed')
  const rows = parsed.rows.map(validate)
  if (rows.some(row => row.source !== source)) throw new Error('Source mismatch')
  if (!rows.some(row => row.date === jst())) throw new Error('No price checked today')
  if (merge(rows).length !== rows.length) throw new Error('Duplicate quote')
  return rows
}

export async function collect(snapshot, feeds, fetcher = fetch, now = new Date()) {
  const statuses = {...snapshot.statuses}
  let rows = snapshot.rows
  for (const source of Object.keys(sources)) {
    if (!Object.hasOwn(feeds,source) || !feeds[source]) {
      statuses[source] = {state:'manual'}
      continue
    }
    try {
      const incoming = await fetchRows(source,feeds[source],fetcher)
      rows = merge(rows,incoming)
      const changed = new Set(incoming.filter(row => row.date === jst(now)).map(sku))
      statuses[source] = {state:'ok',checked:changed.size,lastSuccess:now.toISOString()}
    } catch (error) {
      statuses[source] = {...statuses[source],state:'failed',checked:0,error:error.name === 'TimeoutError' ? 'timeout' : 'invalid-or-unavailable-feed'}
    }
  }
  return {...snapshot, rows, statuses, lastRun:now.toISOString(),
    updatedAt:rows.reduce((date,row) => row.date > date ? row.date : date,'')}
}

async function run() {
  const path = 'public/prices.json'
  const snapshot = JSON.parse(await readFile(path,'utf8'))
  snapshot.rows = snapshot.rows.map(validate)
  if (process.argv[2] === '--import') {
    if (!process.argv[3]) throw new Error('CSV file required')
    snapshot.rows = merge(snapshot.rows,parseCsv(await readFile(process.argv[3],'utf8')))
    snapshot.updatedAt = snapshot.rows.reduce((date,row) => row.date > date ? row.date : date,'')
  } else {
    const feeds = JSON.parse(process.env.PRICE_FEED_URLS || '{}')
    if (!feeds || typeof feeds !== 'object' || Array.isArray(feeds) ||
        Object.entries(feeds).some(([key,value]) => !Object.hasOwn(sources,key) || typeof value !== 'string'))
      throw new Error('PRICE_FEED_URLS must map known sources to JSON feed URLs')
    if (!Object.values(feeds).some(Boolean)) {
      console.log('No authorized price feeds configured')
      return
    }
    Object.assign(snapshot,await collect(snapshot,feeds))
    for (const [key,status] of Object.entries(snapshot.statuses))
      if (status.state === 'failed') console.log('::warning::Price feed failed for '+key)
  }
  await writeFile(path+'.tmp',JSON.stringify(snapshot,null,2)+'\n')
  await rename(path+'.tmp',path)
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await run()
