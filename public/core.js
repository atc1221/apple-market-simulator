export const sources = {
  apple: ['Apple 日本', 'https://www.apple.com/jp/shop'],
  base: ['買取BASE', 'https://kaitori-base.com/?p=9907'],
  rudeya: ['買取ルデヤ', 'https://kaitori-rudeya.com/'],
  mobile: ['モバイル一番', 'https://www.mobile-ichiban.com/'],
  nihon: ['買取日本', 'https://kaitorinihon.jp/']
}
export const columns = ['family','model','capacity','color','variant','source','condition','price','date','url']
export const sku = row => JSON.stringify(columns.slice(0,5).map(key => row[key]))
export const jst = (date = new Date()) => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(date)

export function matchesProduct(product, query) {
  const normalize = value => value.normalize('NFKC').toLowerCase()
  const tokens = normalize(query).replaceAll('シリーズ', '').trim().split(/\s+/).filter(Boolean)
  const fields = ['model','capacity','color','variant'].map(key => normalize(product[key]).replace(/\s+/g,''))
  return tokens.every(token => fields.some(field => field.includes(token)))
}

export function validate(row) {
  for (const key of columns) {
    if (typeof row?.[key] !== 'string' || !row[key].trim() || row[key].length > 1000)
      throw new Error(key + ' の入力を確認してください')
  }
  if (!['iPhone','iPad'].includes(row.family) || !row.model.startsWith(row.family + ' ') ||
      !/^[1-9]\d*(GB|TB)$/.test(row.capacity) || !Object.hasOwn(sources,row.source))
    throw new Error('機種、容量、取得元を確認してください')
  if (row.condition !== (row.source === 'apple' ? 'official' : 'sealed'))
    throw new Error('買取価格は新品未開封のみ登録できます')
  if (!/^[1-9]\d{0,7}$/.test(row.price)) throw new Error('価格は正の整数で入力してください')
  const date = new Date(row.date + 'T00:00:00Z')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !Number.isFinite(+date) ||
      date.toISOString().slice(0,10) !== row.date || row.date > jst()) throw new Error('確認日が無効です')
  const url = new URL(row.url)
  const domain = new URL(sources[row.source][1]).hostname.replace(/^www\./,'')
  if (url.protocol !== 'https:' || url.hostname.replace(/^www\./,'') !== domain || url.username || url.password)
    throw new Error('取得元の公式HTTPS URLを入力してください')
  return Object.fromEntries(columns.map(key => [key,row[key]]))
}

export function merge(...sets) {
  const rows = new Map()
  for (const row of sets.flat()) rows.set(JSON.stringify([sku(row),row.source,row.date]),row)
  return [...rows.values()]
}

export function parseCsv(input) {
  const text = input.replace(/^\uFEFF/,'').trimEnd()
  const records = []
  let row = [], value = '', quoted = false, closed = false
  for (let i = 0; i <= text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (char === '"' && text[i+1] === '"') { value += '"'; i++ }
      else if (char === '"') { quoted = false; closed = true }
      else if (char === undefined) throw new Error('CSVの引用符を確認してください')
      else value += char
    } else if (char === ',' || char === '\n' || char === '\r' || char === undefined) {
      row.push(value)
      value = ''
      closed = false
      if (char !== ',') {
        records.push(row)
        row = []
        if (char === '\r' && text[i+1] === '\n') i++
      }
    } else if (char === '"' && !value && !closed) quoted = true
    else if (closed || char === '"') throw new Error('CSVの引用符を確認してください')
    else value += char
  }
  if (records.shift()?.join(',') !== columns.join(',')) throw new Error('CSVのヘッダーが一致しません')
  return records.map((values,index) => {
    if (values.length !== columns.length) throw new Error(`${index+2}行目の列数が一致しません`)
    return validate(Object.fromEntries(columns.map((key,i) => [key,values[i]])))
  })
}

export function toCsv(rows) {
  return '\uFEFF' + [columns.join(','),...rows.map(row => columns.map(key => {
    const value = row[key]
    if (/^[\s]*[=+@-]/.test(value)) throw new Error('CSVに数式として解釈される値が含まれます')
    return '"' + value.replaceAll('"','""') + '"'
  }).join(','))].join('\r\n')
}

export function calculate(rows, discount, fees, failures = {}, today = jst()) {
  const groups = new Map()
  for (const row of rows) {
    const id = sku(row)
    if (!groups.has(id)) groups.set(id,{id, product:row, latest:new Map(), history:[]})
    const group = groups.get(id)
    const previous = group.latest.get(row.source)
    if (!previous || previous.date <= row.date) group.latest.set(row.source,row)
    if (row.source !== 'apple') group.history.push(row)
  }
  const stale = row => Boolean(row && (failures[row.source]?.state === 'failed' ||
    today.slice(0,10) > row.date))
  return [...groups.values()].map(group => {
    const retail = group.latest.get('apple')
    const quotes = [...group.latest.values()].filter(row => row.source !== 'apple')
      .sort((a,b) => Number(b.price) - Number(a.price) || b.date.localeCompare(a.date))
    const best = quotes[0]
    const current = quotes.find(row => !stale(row))
    const cost = retail ? Math.round(Number(retail.price) * (100-discount) / 100) + fees : null
    const profit = best && cost !== null ? Number(best.price) - cost : null
    return {...group, retail, best, quotes, cost, profit, roi: profit === null ? null : profit / cost * 100,
      stale: stale(retail) || stale(best), retailStale: stale(retail), current}
  })
}

// Exact unbounded knapsack. Divide costs by their GCD to reduce the state space.
export function optimize(items, budget, limit = 2000000) {
  const candidates = items.filter(item => item.cost > 0 && item.cost <= budget && item.profit > 0)
  const unique = [...new Map(candidates.sort((a,b) => a.profit-b.profit).map(item => [item.cost,item])).values()]
  if (!unique.length) return {spent:0,profit:0,lines:[]}
  function gcd(a,b) { while (b) [a,b] = [b,a%b]; return a }
  const unit = unique.reduce((value,item) => gcd(value,item.cost),0)
  const size = Math.floor(budget/unit)
  if (size > limit || size * unique.length > 30000000) throw new Error('計算範囲が大きいため、予算または対象機種を絞ってください')
  const profits = new Float64Array(size+1).fill(-Infinity)
  const choices = new Int32Array(size+1).fill(-1)
  profits[0] = 0
  let best = 0
  for (let amount = 1; amount <= size; amount++) {
    unique.forEach((item,index) => {
      const previous = amount-item.cost/unit
      if (previous < 0) return
      const profit = profits[previous]+item.profit
      if (profit <= profits[amount]) return
      profits[amount] = profit
      choices[amount] = index
    })
    if (profits[amount] > profits[best]) best = amount
  }
  const counts = new Map()
  for (let amount = best; amount > 0;) {
    const item = unique[choices[amount]]
    counts.set(item,(counts.get(item) ?? 0)+1)
    amount -= item.cost/unit
  }
  return {spent:best*unit,profit:profits[best],lines:[...counts].map(([item,count]) => ({item,count}))}
}
