import {calculate, optimize, jst, merge, parseCsv, toCsv, sku, sources, validate} from './core.js'

const $ = document.getElementById.bind(document)
const esc = value => String(value).replace(/[&<>"']/g,char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]))
const yen = value => value == null ? '—' : (value < 0 ? '−¥' : '¥') + Math.abs(value).toLocaleString('ja-JP')
const pct = value => value == null ? '—' : value.toFixed(1)+'%'
const model = row => [row.model,row.capacity,row.color,row.variant].join(' / ')
const link = (row, text) => `<a href="${esc(row.url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`
const storage = 'apple-market-local-v2'
const pageSize = 7
let data = {rows:[], statuses:{}}, local = [], groups = [], family = '', page = 0, offline = false
try { local = JSON.parse(localStorage.getItem(storage) ?? '[]').map(validate) }
catch { $('notice').textContent = 'この端末の保存データを読み込めませんでした' }

function save(rows) {
  const next = merge(local, rows)
  localStorage.setItem(storage,JSON.stringify(next))
  local = next
  render()
}

function amount(id) {
  const value = $(id).value.normalize('NFKC').replaceAll(',','').trim()
  const valid = /^\d+$/.test(value) && Number(value) <= 1000000000
  $(id).setAttribute('aria-invalid', String(!valid))
  return valid ? Number(value) : null
}

function render() {
  const discount = Number($('discount').value), budget = amount('budget'), fees = amount('fees')
  $('discount-value').value = discount+'%'
  const all = merge(data.rows,local)
  groups = calculate(all,discount,fees ?? 0,data.statuses)
  const search = $('search').value.normalize('NFKC').toLowerCase().trim()
  const sort = $('sort').value
  const active = groups.filter(({product}) => (!family || product.family === family) &&
    model(product).normalize('NFKC').toLowerCase().includes(search))
    .sort((a,b) => (fees === null ? 0 : (b[sort] ?? -Infinity) - (a[sort] ?? -Infinity)) || 0)
  const pages = Math.max(1,Math.ceil(active.length/pageSize))
  page = Math.min(page,pages-1)
  $('rows').innerHTML = active.slice(page*pageSize,(page+1)*pageSize).map((item,index) => {
    const {product,retail,best,cost,profit,roi,stale,retailStale} = item
    const colored = profit > 0 ? 'positive' : profit < 0 ? 'negative' : ''
    return `<tr><td><span class="rank">${String(page*pageSize+index+1).padStart(2,'0')}</span><button data-id="${esc(item.id)}">${esc(product.model)}</button><small>${esc([product.capacity,product.color,product.variant].join(' · '))}</small></td>
      <td>${retail ? link(retail,yen(+retail.price)) + `<small class="${retailStale ? 'warn' : ''}">${retailStale ? '旧価格 · ' : ''}${retail.date}</small>` : '—'}</td>
      <td>${best ? link(best,yen(+best.price)) + `<small class="${stale && best !== item.current ? 'warn' : ''}">${esc(sources[best.source][0])} · ${best !== item.current ? '旧価格 · ' : ''}${best.date}</small>` : '未確認'}</td>
      <td>${yen(fees === null ? null : cost)}</td><td class="${colored}">${yen(fees === null ? null : profit)}</td><td class="${colored}">${pct(fees === null ? null : roi)}</td></tr>`
  }).join('') || '<tr><td colspan="6">条件に一致する機種はありません。</td></tr>'
  $('count').textContent = active.length ? `${active.length}件中 ${page*pageSize+1}–${Math.min((page+1)*pageSize,active.length)}件` : '0件'
  $('prev').disabled = page === 0
  $('next').disabled = page >= pages-1
  const latest = all.reduce((date,row) => row.date > date ? row.date : date,'')
  $('updated').textContent = (latest ? '最終価格確認日 ' + latest + ' JST' : '価格データ未登録') +
    (data.lastRun ? '　·　自動処理 ' + new Date(data.lastRun).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'}) + ' JST' : '') +
    (offline ? '　·　ネットワーク未接続・保存データを表示' : '')
  try {
    if (budget === null || fees === null) throw new Error('予算と諸経費は0〜10億円の整数で入力してください')
    const candidates = $('include-stale').checked ? active : active.filter(item => !item.retailStale && item.current)
      .map(item => ({...item,best:item.current,profit:Number(item.current.price)-item.cost}))
    const result = optimize(candidates,budget)
    $('total-profit').textContent = yen(result.profit)
    $('total-roi').textContent = pct(result.spent ? result.profit/result.spent*100 : null)
    $('total-units').textContent = result.lines.reduce((sum,line) => sum+line.count,0).toLocaleString('ja-JP') + ' 台'
    $('spent').textContent = '予算消化額 ' + yen(result.spent)
    $('plan').innerHTML = result.lines.length ? result.lines.map(({item,count}) =>
      `<div class="plan-line"><span>${esc(model(item.product))}<small> · ${esc(sources[item.best.source][0])}${item.retailStale || item.best !== item.current ? ' · 旧価格を使用' : ''}</small></span><b>${count} 台 / ${yen(item.profit*count)}</b></div>`
    ).join('') + `<p>残り予算 ${yen(budget-result.spent)}</p>` : '<p>現在の条件で利益が見込める仕入れ候補はありません。</p>'
  } catch (error) {
    for (const id of ['total-profit','total-roi','total-units','spent']) $(id).textContent = '—'
    $('plan').textContent = error.message
  }
  const options = groups.map(({id,product}) => `<option value="${esc(id)}">${esc(model(product))}</option>`).join('')
  const old = $('history-item').value
  $('history-item').innerHTML = options
  if (groups.some(group => group.id === old)) $('history-item').value = old
  $('edit-item').innerHTML = '<option value="">新しい機種を登録</option>' + options
  $('source-list').innerHTML = Object.entries(sources).map(([key,[name,url]]) => {
    const status = data.statuses[key]
    return `<div class="source-line"><span>${link({url},name)} <small>· ${all.filter(row => row.source === key).length} 件</small></span>
    <small class="${status?.state === 'failed' ? 'warn' : ''}">${status?.state === 'failed' ? '取得失敗・旧価格を保持' : status?.state === 'ok' ? 'フィード取得済み' : '手動確認'}</small></div>`
  }).join('')
  history()
}

function history() {
  const group = groups.find(item => item.id === $('history-item').value)
  const sourceSelect = $('history-source')
  const oldSource = sourceSelect.value
  const available = [...new Set(group?.history.map(row => row.source))]
  sourceSelect.innerHTML = '<option value="">日別最高値</option>' + available.map(key => `<option value="${key}">${sources[key][0]}</option>`).join('')
  if (available.includes(oldSource)) sourceSelect.value = oldSource
  const points = new Map()
  for (const row of group?.history ?? []) {
    if (sourceSelect.value && sourceSelect.value !== row.source) continue
    if (!points.has(row.date) || +points.get(row.date).price < +row.price) points.set(row.date,row)
  }
  const series = [...points.values()].sort((a,b) => a.date.localeCompare(b.date))
  if (!series.length) { $('chart').textContent = '該当機種の買取履歴はありません。'; return }
  const prices = series.map(row => Number(row.price)), lo = Math.min(...prices), hi = Math.max(...prices)
  const start = Date.parse(series[0].date), end = Date.parse(series.at(-1).date)
  const x = row => start === end ? 385 : 88+(Date.parse(row.date)-start)/(end-start)*590
  const y = row => hi === lo ? 75 : 125-(Number(row.price)-lo)/(hi-lo)*100
  $('chart').innerHTML = `<svg class="chart" viewBox="0 0 710 165" role="img" aria-label="買取価格の時系列グラフ">
    <line x1="85" x2="681" y1="25" y2="25"/><line x1="85" x2="681" y1="125" y2="125"/>
    <text x="0" y="28">${yen(hi)}</text><text x="0" y="129">${hi !== lo ? yen(lo) : ''}</text>
    <polyline points="${series.map(row => x(row)+','+y(row)).join(' ')}"/>
    ${series.map(row => `<circle cx="${x(row)}" cy="${y(row)}" r="4"><title>${row.date} ${yen(+row.price)}</title></circle>`).join('')}
    <text x="88" y="151">${series[0].date}</text><text x="678" y="151" text-anchor="end">${series.length > 1 ? series.at(-1).date : ''}</text>
  </svg><details><summary>${series.length}日分の確認価格</summary>${series.slice().reverse().map(row => `<div class="plan-line"><span>${row.date} · ${link(row,sources[row.source][0])}</span><b>${yen(+row.price)}</b></div>`).join('')}</details>`
}

async function refresh(manual = false) {
  $('refresh').disabled = true
  try {
    const response = await fetch('./prices.json',{cache:'no-store'})
    if (!response.ok) throw new Error()
    const next = await response.json()
    data = {...next,rows:next.rows.map(validate)}
    offline = response.headers.get('X-Price-Cache') === 'offline'
    if (manual) $('notice').textContent = offline ? '保存済みのデータを読み込みました' : '公開データを再読込しました'
  } catch {
    offline = true
    $('notice').textContent = '公開データの取得に失敗しました'
  } finally {
    $('refresh').disabled = false
    render()
  }
}

for (const id of ['budget','fees','discount','sort','search','include-stale']) {
  $(id).addEventListener('input',() => {
    if (['sort','search'].includes(id)) page = 0
    render()
  })
}
for (const id of ['budget','fees']) $(id).addEventListener('blur',() => {
  const value = amount(id)
  if (value !== null) $(id).value = value.toLocaleString('ja-JP')
})
for (const button of document.querySelectorAll('[data-family]')) button.onclick = () => {
  document.querySelector('[data-family][aria-pressed=true]').setAttribute('aria-pressed','false')
  button.setAttribute('aria-pressed','true')
  family = button.dataset.family
  page = 0
  render()
}
for (const anchor of document.querySelectorAll('nav a')) anchor.onclick = () => {
  document.querySelector('nav [aria-current]')?.removeAttribute('aria-current')
  anchor.setAttribute('aria-current','location')
}
$('prev').onclick = () => { page--; render() }
$('next').onclick = () => { page++; render() }
$('refresh').onclick = () => refresh(true)
$('history-item').onchange = history
$('history-source').onchange = history
$('rows').onclick = event => {
  const id = event.target.closest('[data-id]')?.dataset.id
  if (!id) return
  $('history-item').value = id
  history()
  $('history').scrollIntoView()
}
$('export').onclick = () => {
  try {
    const url = URL.createObjectURL(new Blob([toCsv(merge(data.rows,local))],{type:'text/csv;charset=utf-8'}))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'apple-prices.csv'
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url),1000)
    $('notice').textContent = 'CSVを出力しました'
  } catch(error) { $('notice').textContent = error.message }
}
$('import').onchange = async event => {
  try {
    const file = event.target.files[0]
    if (!file) return
    if (file.size > 5000000) throw new Error('CSVは5MB以内で指定してください')
    const rows = parseCsv(await file.text())
    save(rows)
    $('notice').textContent = `CSVから${rows.length}件を保存しました`
  } catch(error) { $('notice').textContent = error.message }
  finally { event.target.value = '' }
}
$('edit-source').innerHTML = Object.entries(sources).map(([key,[name]]) => `<option value="${key}">${esc(name)}</option>`).join('')
const form = $('editor-form')
$('edit').onclick = () => {
  form.reset()
  form.elements.date.value = jst()
  $('editor-error').textContent = ''
  $('editor').showModal()
}
$('close').onclick = () => $('editor').close()
$('edit-item').onchange = () => {
  const item = groups.find(group => group.id === $('edit-item').value)?.product
  for (const key of ['family','model','capacity','color','variant']) form.elements[key].value = item?.[key] ?? (key === 'family' ? 'iPhone' : '')
}
form.onsubmit = event => {
  event.preventDefault()
  try {
    const row = Object.fromEntries(Array.from(new FormData(form),([key,value]) => [key,value.trim()]))
    row.condition = row.source === 'apple' ? 'official' : 'sealed'
    save([validate(row)])
    $('editor').close()
    $('notice').textContent = '確認価格をこの端末に保存しました'
  } catch(error) { $('editor-error').textContent = error.message }
}
refresh()
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(console.error)
