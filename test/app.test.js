import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {calculate, optimize, toCsv, parseCsv, jst, validate, matchesProduct} from '../public/core.js'
import {collect, fetchRows} from '../scripts/update.mjs'

const snapshot = JSON.parse(await readFile(new URL('../public/prices.json',import.meta.url),'utf8'))
const official = snapshot.rows[0]
const observed = snapshot.rows.find(row => row.source === 'rudeya')
const today = jst()
const latest = {...observed,date:today}

test('published snapshot validates and CSV round-trips', () => {
  assert.deepEqual(parseCsv(toCsv(snapshot.rows)),snapshot.rows)
  assert.throws(() => validate({...observed,condition:'used'}))
  assert.throws(() => validate({...observed,date:'2025-02-29'}))
  assert.throws(() => validate({...observed,url:'https://example.org/'}))
})
test('CSV preserves quoted text and rejects malformed quotes', () => {
  const row = {...official,color:'黒, "限定"'}
  assert.deepEqual(parseCsv(toCsv([row])),[row])
  assert.throws(() => parseCsv(toCsv([row]).slice(0,-1)))
})
test('computes per-unit ROI and break-even and marks failed sources', () => {
  const [item] = calculate([official,latest],30,1000,{rudeya:{state:'failed'}},today)
  assert.equal(item.cost,112860)
  assert.equal(item.profit,27140)
  assert.equal(item.roi,27140/112860*100)
  assert.equal(item.stale,true)
  assert.equal(item.current,undefined)
})
test('keeps an alternative current quote when the highest quote is stale', () => {
  const base = snapshot.rows[1]
  const [item] = calculate([official,base,latest],30,1000,{},today)
  assert.equal(item.best,base)
  assert.equal(item.current,latest)
})
test('exact mix outperforms selecting solely by ROI or unit profit', () => {
  const result = optimize([{cost:6,profit:11},{cost:4,profit:6}],10)
  assert.equal(result.spent,10)
  assert.equal(result.profit,17)
  assert.equal(result.lines.length,2)
  assert.equal(optimize([{cost:1,profit:-2}],100).profit,0)
  assert.equal(optimize([{cost:2,profit:1}],0).spent,0)
})
const response = rows => new Response(JSON.stringify({rows}),{headers:{'content-type':'application/json'}})
test('authorized feed keeps historical rows and appends valid data', async () => {
  const data = await collect({rows:[official],statuses:{}},{rudeya:'https://example.org/feed'},async () => response([latest]))
  assert.deepEqual(data.rows,[official,latest])
  assert.equal(data.statuses.rudeya.state,'ok')
})
test('feed failure preserves last good data and stops redirects', async () => {
  const data = await collect({rows:[observed],statuses:{}},{rudeya:'https://example.org/feed'},async (_,options) => {
    assert.equal(options.redirect,'error')
    return new Response(null,{status:403})
  })
  assert.deepEqual(data.rows,[observed])
  assert.equal(data.statuses.rudeya.state,'failed')
})
test('rejects used, stale, mismatched or empty feed batches', async () => {
  for (const rows of [[{...latest,condition:'used'}],[{...latest,date:'2025-12-01'}],[{...latest},official],[]]) {
    await assert.rejects(fetchRows('rudeya','https://example.org/feed',async () => response(rows)))
  }
})

test('iPhone 18 series searches find both models with or without spaces', () => {
  const expected = ['iPhone 18 Pro','iPhone 18 Pro Max']
  for (const query of ['iPhone18シリーズ','iPhone 18','ｉＰｈｏｎｅ１８']) {
    const products = calculate(snapshot.rows,30,1000).filter(({product}) => matchesProduct(product,query))
    assert.equal(products.length,32)
    assert.deepEqual([...new Set(products.map(({product}) => product.model))].sort(),expected)
    assert.ok(products.every(item => item.retail && item.best?.condition === 'sealed'))
  }
  assert.equal(calculate(snapshot.rows,30,1000).filter(({product,retail}) => retail &&
    matchesProduct(product,'iPhone18 ProMax 512GB シルバー')).length,1)
})
