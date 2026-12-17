import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { setItemsAssignee, useData } from '../data'
import { usePrintConfirm } from '../components/usePrintConfirm'
import { useMe } from '../me'
import { PersonChip, PersonFilter, matchesPerson, owner } from '../components/people'
import { isOpen } from '../lib/calc'
import { fmtDate, fmtGrams, fmtMinutes } from '../lib/format'
import type { Filament, Order } from '../types'
import { Button, ColorChip, Empty, PageHeader, Stat } from '../components/ui'

type Target = { order: Order; index: number }

/** Parte di un lotto che appartiene a un singolo ordine */
interface Job {
  key: string
  customer: string
  qty: number
  minutes: number
  grams: number
  order: Order
  targets: Target[]
}
interface Batch {
  key: string
  productId: string
  assignee: string
  name: string
  format: string
  qty: number
  minutes: number
  grams: number
  oldest: Date
  targets: Target[]
  jobs: Job[]
}
interface Group {
  filamentId: string
  filament?: Filament
  color: string
  batches: Batch[]
  minutes: number
  grams: number
  oldest: Date
}

/**
 * Coda ottimizzata: articoli da stampare raggruppati per filamento (meno cambi bobina),
 * e dentro ogni colore pezzi identici accorpati in un unico lotto.
 * I gruppi sono ordinati dall'ordine più vecchio in attesa (chi aspetta da più tempo esce prima).
 */
export default function PrintQueue() {
  const { orders, filamentById } = useData()
  const { maker } = useMe()
  const [who, setWho] = useState('')
  const markPrinted = usePrintConfirm()
  const [busy, setBusy] = useState<string | null>(null)

  const groups = useMemo(() => {
    const g = new Map<string, Group>()
    for (const o of orders) {
      if (!isOpen(o)) continue
      const d = o.date.toDate()
      o.items.forEach((it, index) => {
        if (it.printed || !matchesPerson(it, who)) return
        const grp = g.get(it.filamentId) ?? {
          filamentId: it.filamentId, filament: filamentById.get(it.filamentId), color: it.color,
          batches: [], minutes: 0, grams: 0, oldest: d,
        }
        g.set(it.filamentId, grp)
        // lotto = stesso prodotto, stesso colore, stessa persona
        const key = `${it.productId}|${owner(it)}`
        let b = grp.batches.find((x) => x.key === key)
        if (!b) {
          b = { key, productId: it.productId, assignee: owner(it), name: it.name, format: it.format, qty: 0, minutes: 0, grams: 0, oldest: d, targets: [], jobs: [] }
          grp.batches.push(b)
        }
        b.qty += it.qty
        b.minutes += it.printMinutes * it.qty
        b.grams += it.grams * it.qty
        b.targets.push({ order: o, index })
        const jobKey = o.id
        let job = b.jobs.find((x) => x.key === jobKey)
        if (!job) {
          job = { key: jobKey, customer: o.customer, qty: 0, minutes: 0, grams: 0, order: o, targets: [] }
          b.jobs.push(job)
        }
        job.qty += it.qty
        job.minutes += it.printMinutes * it.qty
        job.grams += it.grams * it.qty
        job.targets.push({ order: o, index })
        if (d < b.oldest) b.oldest = d
        grp.minutes += it.printMinutes * it.qty
        grp.grams += it.grams * it.qty
        if (d < grp.oldest) grp.oldest = d
      })
    }
    const list = [...g.values()]
    list.forEach((x) => {
      x.batches.sort((a, b) => +a.oldest - +b.oldest)
      x.batches.forEach((b) => b.jobs.sort((a, c) => +a.order.date.toDate() - +c.order.date.toDate()))
    })
    return list.sort((a, b) => +a.oldest - +b.oldest)
  }, [orders, filamentById, who])

  const totMin = groups.reduce((a, g) => a + g.minutes, 0)
  const totPieces = groups.reduce((a, g) => a + g.batches.reduce((b, x) => b + x.qty, 0), 0)
  const shortages = groups.filter((g) => g.filament && g.grams > g.filament.stockG)

  const mark = async (key: string, targets: Target[]) => {
    setBusy(key)
    try { await markPrinted(targets, 'stampato', maker) } finally { setBusy(null) }
  }
  const take = async (key: string, targets: Target[]) => {
    if (!maker) return
    setBusy(key)
    try { await setItemsAssignee(targets, maker) } finally { setBusy(null) }
  }

  return (
    <>
      <PageHeader
        title="Coda di stampa"
        subtitle="Raggruppata per colore per ridurre i cambi di filamento; i pezzi uguali sono accorpati in lotti."
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-stone-500">In carico a</span>
        <PersonFilter value={who} onChange={setWho} />
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Pezzi da stampare" value={totPieces} />
        <Stat label="Tempo macchina" value={fmtMinutes(totMin)} />
        <Stat label="Cambi di filamento" value={Math.max(0, groups.length - 1)} sub={`${groups.length} colori`} />
        <Stat label="Filamento mancante" value={shortages.length} tone={shortages.length ? 'warn' : 'good'} sub={shortages.length ? shortages.map((s) => s.color).join(', ') : 'Scorte sufficienti'} />
      </div>

      {groups.length === 0 ? (
        <Empty action={<Link to="/ordini" className="text-sm underline">Vai agli ordini</Link>}>🎉 Niente da stampare: la coda è vuota.</Empty>
      ) : (
        <ol className="space-y-4">
          {groups.map((g, gi) => {
            const stock = g.filament?.stockG ?? 0
            const short = g.filament && g.grams > stock
            return (
              <li key={g.filamentId} className="card overflow-hidden">
                <div className="flex flex-wrap items-center gap-3 border-b border-stone-200 bg-stone-50 px-4 py-3">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-stone-900 text-xs font-semibold text-white">{gi + 1}</span>
                  <ColorChip filament={g.filament} name={g.color} />
                  <span className="text-sm text-stone-600">⏱ {fmtMinutes(g.minutes)}</span>
                  <span className={`text-sm ${short ? 'font-medium text-amber-700' : 'text-stone-600'}`}>
                    {short ? '⚠ ' : ''}{fmtGrams(g.grams)} servono · {fmtGrams(stock)} in magazzino
                  </span>
                  <span className="ml-auto text-xs text-stone-500">in attesa dal {fmtDate(g.oldest)}</span>
                </div>
                <ul className="divide-y divide-stone-100">
                  {g.batches.map((b) => (
                    <li key={b.key} className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                        <span className="w-28 shrink-0"><PersonChip name={b.assignee} /></span>
                        <div className="min-w-0 flex-1">
                          <div className="font-medium"><span className="tabular">{b.qty}×</span> {b.name} <span className="font-normal text-stone-500">{b.format}</span></div>
                          <div className="text-xs text-stone-500">{b.jobs.length} {b.jobs.length === 1 ? 'cliente' : 'clienti'}</div>
                        </div>
                        <div className="text-right text-xs text-stone-500 tabular">
                          <div>{fmtMinutes(b.minutes)}</div>
                          <div>{fmtGrams(b.grams)}</div>
                        </div>
                        <Button size="sm" disabled={busy === `${g.filamentId}|${b.key}|all`} onClick={() => mark(`${g.filamentId}|${b.key}|all`, b.targets)}>Tutto stampato</Button>
                      </div>
                      <ul className="mt-3 divide-y divide-stone-100 border-t border-stone-200 sm:ml-32">
                        {b.jobs.map((job) => {
                          const delivery = job.order.deliveryDate?.toDate()
                          const jobKey = `${g.filamentId}|${b.key}|${job.key}`
                          const takeKey = `${jobKey}|take`
                          return (
                            <li key={job.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                              <div className="min-w-0 flex-1">
                                <Link className="font-medium hover:underline" to={`/ordini?edit=${job.order.id}`}>{job.customer}</Link>
                                {job.targets.some(({ order, index }) => order.items[index].printing) && <span className="ml-2 text-[11px] font-medium text-sky-800">◐ In stampa</span>}
                                <div className="text-xs text-stone-500">
                                  <span className="tabular">{job.qty}×</span> {b.name}
                                  <span> · ordine {fmtDate(job.order.date.toDate())}</span>
                                  <span> · {delivery ? `consegna ${fmtDate(delivery)}` : 'consegna da definire'}</span>
                                </div>
                              </div>
                              <div className="shrink-0 text-right text-xs text-stone-500 tabular">
                                <div>{fmtMinutes(job.minutes)}</div>
                                <div>{fmtGrams(job.grams)}</div>
                              </div>
                              {!b.assignee && (
                                <Button variant="secondary" size="sm" disabled={!maker || busy === takeKey}
                                  title={maker ? `Assegna questa stampa a ${maker}` : 'Collega il tuo account a un nome del team nelle Impostazioni'}
                                  onClick={() => take(takeKey, job.targets)}>Prendi in carico</Button>
                              )}
                              <Button variant="secondary" size="sm" disabled={busy === jobKey} onClick={() => mark(jobKey, job.targets)}>Fatto</Button>
                            </li>
                          )
                        })}
                      </ul>
                    </li>
                  ))}
                </ul>
              </li>
            )
          })}
        </ol>
      )}
    </>
  )
}
