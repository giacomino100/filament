const eur = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' })
const num = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 1 })
const pct = new Intl.NumberFormat('it-IT', { style: 'percent', maximumFractionDigits: 0 })

export const fmtEur = (n: number) => eur.format(n || 0)
export const fmtNum = (n: number) => num.format(n || 0)
export const fmtPct = (n: number) => (isFinite(n) ? pct.format(n) : '—')
export const fmtGrams = (g: number) => (Math.abs(g) >= 1000 ? `${num.format(g / 1000)} kg` : `${num.format(g)} g`)

export function fmtMinutes(min: number) {
  const m = Math.round(min || 0)
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  const r = m % 60
  if (h < 24) return r ? `${h} h ${r} min` : `${h} h`
  const d = Math.floor(h / 24)
  return `${d} g ${h % 24} h`
}

export const fmtDate = (d: Date) =>
  d.toLocaleDateString('it-IT', { day: '2-digit', month: 'short', year: 'numeric' })

export const toInputDate = (d: Date) => {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000)
  return z.toISOString().slice(0, 10)
}

export const norm = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
