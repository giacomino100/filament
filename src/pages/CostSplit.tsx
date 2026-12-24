import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { saveSettings, useData } from '../data'
import { splitCosts } from '../lib/split'
import { fmtDate, fmtEur, fmtGrams } from '../lib/format'
import type { SpoolPurchase, SpoolRefund } from '../types'
import { Button, ColorChip, Empty, Field, PageHeader } from '../components/ui'
import { PersonChip } from '../components/people'
import { PurchaseForm, RefundForm } from '../components/costSplitForms'

type Row = { kind: 'purchase'; date: Date; p: SpoolPurchase } | { kind: 'refund'; date: Date; s: SpoolRefund }

export default function CostSplit() {
  const { orders, purchases, refunds, filaments, filamentById, settings } = useData()
  const [purchase, setPurchase] = useState<SpoolPurchase | 'new' | null>(null)
  const [refund, setRefund] = useState<Partial<SpoolRefund> | null>(null)

  const from = useMemo(() => (settings.costSplitFrom ? new Date(settings.costSplitFrom + 'T00:00:00') : undefined), [settings.costSplitFrom])
  const split = useMemo(() => splitCosts({
    orders: orders.map((o) => ({ date: o.date.toDate(), items: o.items })),
    purchases: purchases.map((p) => ({ ...p, date: p.date.toDate() })),
    refunds: refunds.map((s) => ({ ...s, date: s.date.toDate() })),
    filaments,
    people: settings.makers,
    from,
  }), [orders, purchases, refunds, filaments, settings.makers, from])

  const rows = useMemo<Row[]>(() => [
    ...purchases.map((p) => ({ kind: 'purchase' as const, date: p.date.toDate(), p })),
    ...refunds.map((s) => ({ kind: 'refund' as const, date: s.date.toDate(), s })),
  ].sort((a, b) => b.date.getTime() - a.date.getTime()), [purchases, refunds])

  const counted = (d: Date) => !from || d >= from

  return (
    <>
      <PageHeader title="Bobine"
        subtitle={<>Chi ha pagato le bobine e chi ha usato il filamento, a nome di chi ha stampato i pezzi. Per dividere gli incassi c'è <Link to="/ripartizione" className="underline">Ripartizione guadagni</Link>.</>}
        actions={<>
          <Button variant="secondary" onClick={() => setRefund({})}>+ Rimborso</Button>
          <Button onClick={() => setPurchase('new')} disabled={!filaments.length}>+ Acquisto bobina</Button>
        </>} />

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="card p-5 lg:col-span-2">
          <h2 className="mb-3 font-semibold">Saldo</h2>
          {split.transfers.length ? (
            <ul className="space-y-2">
              {split.transfers.map((t) => (
                <li key={`${t.from}>${t.to}`} className="flex flex-wrap items-center gap-x-2 gap-y-2 text-sm">
                  <PersonChip name={t.from} /> deve <b className="tabular text-base">{fmtEur(t.amount)}</b> a <PersonChip name={t.to} />
                  <Button size="sm" variant="secondary" className="ml-auto" onClick={() => setRefund({ from: t.from, to: t.to, amount: t.amount })}>
                    Registra rimborso
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-emerald-700">✓ Siete pari: nessuno deve niente.</p>
          )}

          {(split.unassigned.grams > 0 || split.uncovered > 0) && (
            <div className="mt-4 space-y-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
              {split.unassigned.grams > 0 && (
                <p>⚠ {fmtGrams(split.unassigned.grams)} di filamento stampato ({fmtEur(split.unassigned.cost)}) non hanno una persona: assegna quei pezzi per contarli nel saldo.</p>
              )}
              {split.uncovered > 0 && (
                <p>⚠ {fmtEur(split.uncovered)} di filamento usato non sono coperti da bobine registrate. Registra anche le bobine che avevate già (togliendo la spunta "Aggiungi al magazzino"), oppure imposta da quando contare.</p>
              )}
            </div>
          )}

          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="border-b border-stone-200 text-left text-xs text-stone-500">
                <tr>
                  <th className="py-2 pr-3 font-medium">Persona</th>
                  <th className="px-3 py-2 text-right font-medium">Bobine pagate</th>
                  <th className="px-3 py-2 text-right font-medium">Filamento usato</th>
                  <th className="px-3 py-2 text-right font-medium" title="Rimborsi dati meno rimborsi ricevuti">Rimborsi</th>
                  <th className="py-2 pl-3 text-right font-medium">Saldo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {split.people.map((p) => {
                  const refunds = p.sent - p.received
                  return (
                    <tr key={p.name}>
                      <td className="py-2.5 pr-3"><PersonChip name={p.name} /></td>
                      <td className="px-3 py-2.5 text-right tabular">{fmtEur(p.paid)}</td>
                      <td className="px-3 py-2.5 text-right tabular">{fmtEur(p.consumed)} <span className="text-xs text-stone-400">· {fmtGrams(p.consumedG)}</span></td>
                      <td className="px-3 py-2.5 text-right tabular text-stone-600">{refunds ? `${refunds > 0 ? '+' : '−'}${fmtEur(Math.abs(refunds))}` : '—'}</td>
                      <td className={`py-2.5 pl-3 text-right font-medium tabular ${p.balance < 0 ? 'text-amber-700' : p.balance > 0 ? 'text-emerald-700' : ''}`}>
                        {p.balance > 0 ? '+' : p.balance < 0 ? '−' : ''}{fmtEur(Math.abs(p.balance))}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-stone-500">
              Saldo = bobine pagate + rimborsi dati − rimborsi ricevuti − filamento usato. Il filamento si valuta al prezzo medio pagato per quel colore
              (senza acquisti registrati, al prezzo della scheda filamento). Contano anche i pezzi stampati di ordini annullati.
            </p>
          </div>
        </section>

        <section className="card p-5">
          <h2 className="mb-1 font-semibold">Da quando contare</h2>
          <p className="mb-4 text-xs text-stone-500">
            Ordini, bobine e rimborsi precedenti a questa data non contano. Per gli ordini vale la data dell'ordine.
          </p>
          <Field label="Conta dal" hint={settings.costSplitFrom ? undefined : 'Vuoto: conta tutto, da sempre.'}>
            <div className="flex gap-2">
              <input type="date" className="input" value={settings.costSplitFrom}
                onChange={(e) => saveSettings({ ...settings, costSplitFrom: e.target.value })} />
              {settings.costSplitFrom && <Button variant="ghost" size="sm" onClick={() => saveSettings({ ...settings, costSplitFrom: '' })}>Togli</Button>}
            </div>
          </Field>
        </section>
      </div>

      <h2 className="mb-3 mt-8 font-semibold">Movimenti</h2>
      {rows.length === 0 ? (
        <Empty action={<Button onClick={() => setPurchase('new')} disabled={!filaments.length}>+ Acquisto bobina</Button>}>
          Nessun acquisto registrato. Registra le bobine con chi le ha pagate: anche il pulsante "+ Bobina" nella pagina Filamenti lo fa.
        </Empty>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <tbody className="divide-y divide-stone-100">
              {rows.map((r) => (
                <tr key={r.kind + (r.kind === 'purchase' ? r.p.id : r.s.id)} className={`hover:bg-stone-50 ${counted(r.date) ? '' : 'opacity-50'}`}>
                  <td className="whitespace-nowrap px-4 py-2.5 text-xs text-stone-500 tabular">{fmtDate(r.date)}</td>
                  {r.kind === 'purchase' ? (
                    <>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <ColorChip filament={filamentById.get(r.p.filamentId)} />
                          <span className="text-xs text-stone-500">{r.p.spools} {r.p.spools === 1 ? 'bobina' : 'bobine'} · {fmtGrams(r.p.grams)}{r.p.addedToStock ? '' : ' · già in magazzino'}</span>
                        </div>
                        {r.p.notes && <div className="mt-0.5 text-xs text-stone-400">{r.p.notes}</div>}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-stone-600"><span className="inline-flex items-center gap-1">pagata da <PersonChip name={r.p.paidBy} size="sm" /></span></td>
                      <td className="px-4 py-2.5 text-right font-medium tabular">{fmtEur(r.p.cost)}</td>
                      <td className="px-4 py-2.5 text-right"><Button size="sm" variant="ghost" onClick={() => setPurchase(r.p)}>Modifica</Button></td>
                    </>
                  ) : (
                    <>
                      <td className="px-4 py-2.5">
                        <span className="font-medium">Rimborso</span>
                        {r.s.notes && <div className="mt-0.5 text-xs text-stone-400">{r.s.notes}</div>}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-stone-600">
                        <span className="inline-flex items-center gap-1"><PersonChip name={r.s.from} size="sm" /> → <PersonChip name={r.s.to} size="sm" /></span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-medium tabular">{fmtEur(r.s.amount)}</td>
                      <td className="px-4 py-2.5 text-right"><Button size="sm" variant="ghost" onClick={() => setRefund(r.s)}>Modifica</Button></td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {from && rows.some((r) => !counted(r.date)) && <p className="mt-2 text-xs text-stone-500">I movimenti in grigio sono prima del {fmtDate(from)} e non contano.</p>}

      {purchase && <PurchaseForm initial={purchase === 'new' ? undefined : purchase} onClose={() => setPurchase(null)} />}
      {refund && <RefundForm initial={refund} onClose={() => setRefund(null)} />}
    </>
  )
}
