import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useData } from '../data'
import { allocatedItemTotals, counts, isOpen, isReadyForDelivery, remainingPrint } from '../lib/calc'
import { fmtEur, fmtGrams, fmtMinutes, fmtPct } from '../lib/format'
import { Button, ColorChip, PageHeader, Stat, StatusBadge } from '../components/ui'
import { PersonChip, owner } from '../components/people'

const MONTHS = 6

export default function Dashboard() {
  const { orders, filaments, products, settings } = useData()

  const k = useMemo(() => {
    const now = new Date()
    const valid = orders.filter(counts)
    const month = valid.filter((o) => { const d = o.date.toDate(); return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear() })
    const sum = (l: typeof valid) => l.reduce((a, o) => ({ total: a.total + o.total, cost: a.cost + o.cost }), { total: 0, cost: 0 })
    const all = sum(valid)
    const m = sum(month)
    const open = orders.filter(isOpen)
    const queue = open.reduce((a, o) => { const r = remainingPrint(o); return { minutes: a.minutes + r.minutes, grams: a.grams + r.grams } }, { minutes: 0, grams: 0 })
    const unpaid = valid.filter((o) => !o.paid).reduce((a, o) => a + o.total, 0)

    const series = Array.from({ length: MONTHS }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (MONTHS - 1 - i), 1)
      const l = valid.filter((o) => { const x = o.date.toDate(); return x.getMonth() === d.getMonth() && x.getFullYear() === d.getFullYear() })
      const s = sum(l)
      return { label: d.toLocaleDateString('it-IT', { month: 'short' }), full: d.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' }), ...s, n: l.length }
    })

    const top = new Map<string, { name: string; qty: number; total: number }>()
    for (const o of valid) {
      const revenues = allocatedItemTotals(o.items, o.agreedTotal)
      for (const [index, i] of o.items.entries()) {
        const key = `${i.name} ${i.format}`
        const t = top.get(key) ?? { name: i.format && i.format !== 'Unico' ? `${i.name} ${i.format}` : i.name, qty: 0, total: 0 }
        t.qty += i.qty
        t.total += revenues[index]
        top.set(key, t)
      }
    }
    return {
      all, m, open, queue, unpaid, series,
      top: [...top.values()].sort((a, b) => b.qty - a.qty).slice(0, 6),
      ready: orders.filter(isReadyForDelivery),
      lowStock: filaments.filter((f) => f.stockG < settings.lowStockG),
    }
  }, [orders, filaments, settings])

  if (!orders.length && !products.length)
    return (
      <>
        <PageHeader title="Benvenuto 👋" />
        <div className="card max-w-xl p-6">
          <p className="text-sm text-stone-600">Non ci sono ancora dati. Inizia aggiungendo i filamenti e i prodotti che stampate.</p>
          <div className="mt-4 flex gap-2">
            <Link to="/prodotti"><Button>Crea un prodotto</Button></Link>
            <Link to="/filamenti"><Button variant="secondary">Aggiungi filamenti</Button></Link>
          </div>
        </div>
      </>
    )

  return (
    <>
      <PageHeader title="Dashboard" subtitle={new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })}
        actions={<><Link to="/ripartizione"><Button variant="secondary">€ Ripartizione</Button></Link><Link to="/ordini"><Button>+ Ordine</Button></Link></>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Fatturato del mese" value={fmtEur(k.m.total)} sub={`Totale ${fmtEur(k.all.total)}`} />
        <Stat label="Guadagno del mese" value={fmtEur(k.m.total - k.m.cost)} tone="good"
          sub={`Totale ${fmtEur(k.all.total - k.all.cost)} · margine ${fmtPct(k.all.total ? (k.all.total - k.all.cost) / k.all.total : NaN)}`} />
        <Stat label="Da incassare" value={fmtEur(k.unpaid)} tone={k.unpaid ? 'warn' : undefined} sub={<Link className="underline" to="/ordini?f=da_incassare">Vedi ordini</Link>} />
        <Stat label="Ordini aperti" value={k.open.length} sub={<Link className="underline" to="/ordini?f=pronto">{k.ready.length} pronti da consegnare</Link>} />
        <Stat label="Coda di stampa" value={fmtMinutes(k.queue.minutes)} sub={`${fmtGrams(k.queue.grams)} di filamento`} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <section className="card p-5">
          <h2 className="font-semibold">Fatturato per mese</h2>
          <p className="mb-4 text-xs text-stone-500">Ultimi {MONTHS} mesi, ordini annullati esclusi</p>
          <MonthlyChart data={k.series} />
        </section>

        <section className="card p-5">
          <h2 className="mb-4 font-semibold">Prodotti più venduti</h2>
          {k.top.length === 0 ? <p className="text-sm text-stone-500">Ancora nessuna vendita.</p> : (
            <ul className="space-y-3">
              {k.top.map((t) => (
                <li key={t.name} title={`${t.name}: ${t.qty} pezzi · ${fmtEur(t.total)}`}>
                  <div className="mb-1 flex justify-between text-sm"><span className="truncate">{t.name}</span><span className="tabular text-stone-600">{t.qty} pz · {fmtEur(t.total)}</span></div>
                  <div className="h-2 rounded-full bg-stone-100">
                    <div className="h-full rounded-full bg-series" style={{ width: `${(t.qty / k.top[0].qty) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Ordini aperti</h2>
            <Link to="/ordini?f=aperti" className="text-xs text-stone-500 underline">Tutti</Link>
          </div>
          {k.open.length === 0 ? <p className="text-sm text-stone-500">Nessun ordine aperto.</p> : (
            <ul className="divide-y divide-stone-100">
              {k.open.slice(0, 8).map((o) => (
                <li key={o.id}>
                  <Link to={`/ordini?edit=${o.id}`} title="Modifica ordine" className="-mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-2 text-sm hover:bg-stone-50">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{o.customer}</div>
                    <div className="truncate text-xs text-stone-500">{o.items.map((i) => `${i.qty}× ${i.name} (${i.color})`).join(', ')}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="flex -space-x-1">
                      {[...new Set(o.items.map(owner))].map((n) => <PersonChip key={n || '?'} name={n || undefined} size="sm" showName={false} />)}
                    </span>
                    <span className="tabular">{fmtEur(o.total)}</span>
                    <StatusBadge status={o.status} />
                    <span className="text-stone-400" aria-hidden>✎</span>
                  </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Filamento in esaurimento</h2>
            <Link to="/filamenti" className="text-xs text-stone-500 underline">Magazzino</Link>
          </div>
          {k.lowStock.length === 0 ? <p className="text-sm text-stone-500">✓ Tutte le scorte sopra {fmtGrams(settings.lowStockG)}.</p> : (
            <ul className="flex flex-wrap gap-2">
              {k.lowStock.map((f) => (
                <li key={f.id} className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-sm">
                  <ColorChip filament={f} small /> <span className="tabular text-amber-800">⚠ {fmtGrams(f.stockG)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  )
}

function MonthlyChart({ data }: { data: { label: string; full: string; total: number; cost: number; n: number }[] }) {
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(1, ...data.map((d) => d.total))
  const H = 180
  return (
    <div className="relative">
      <div className="flex h-[200px] items-end gap-3 border-b border-stone-200 pb-px" role="img" aria-label="Fatturato per mese">
        {data.map((d, i) => (
          <div key={i} className="relative flex h-full flex-1 cursor-default flex-col justify-end"
            onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            {d.total > 0 && hover === null && i === data.length - 1 && (
              <span className="mb-1 text-center text-[11px] tabular text-stone-600">{fmtEur(d.total)}</span>
            )}
            <div className={`mx-auto w-full max-w-12 rounded-t bg-series transition-opacity ${hover !== null && hover !== i ? 'opacity-40' : ''}`}
              style={{ height: `${(d.total / max) * H}px`, minHeight: d.total ? 2 : 0 }} />
            {hover === i && (
              <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 w-max -translate-x-1/2 rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs shadow-lg">
                <div className="mb-1 font-medium capitalize">{d.full}</div>
                <div className="tabular">Fatturato <b>{fmtEur(d.total)}</b></div>
                <div className="tabular">Guadagno <b>{fmtEur(d.total - d.cost)}</b></div>
                <div className="tabular text-stone-500">{d.n} ordini</div>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-3">
        {data.map((d, i) => <div key={i} className="flex-1 text-center text-xs capitalize text-stone-500">{d.label}</div>)}
      </div>
    </div>
  )
}
