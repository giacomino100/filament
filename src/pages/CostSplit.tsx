import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { saveSettings, useData } from '../data'
import { splitCosts } from '../lib/split'
import { fmtDate, fmtEur, fmtGrams } from '../lib/format'
import type { SpoolRefund } from '../types'
import { Button, ColorChip, Empty, Field, PageHeader } from '../components/ui'
import { PersonChip } from '../components/people'
import { RefundForm } from '../components/refundForm'

export default function CostSplit() {
  const { orders, refunds, filaments, filamentById, settings } = useData()
  const [refund, setRefund] = useState<Partial<SpoolRefund> | null>(null)

  const from = useMemo(() => (settings.costSplitFrom ? new Date(settings.costSplitFrom + 'T00:00:00') : undefined), [settings.costSplitFrom])
  const split = useMemo(() => splitCosts({
    orders: orders.map((o) => ({ date: o.date.toDate(), items: o.items })),
    refunds: refunds.map((r) => ({ ...r, date: r.date.toDate() })),
    filaments,
    people: settings.makers,
    from,
  }), [orders, refunds, filaments, settings.makers, from])

  const owned = filaments.filter((f) => f.owner).length
  const counted = (d: Date) => !from || d >= from

  return (
    <>
      <PageHeader title="Bobine"
        subtitle={<>Chi stampa con il filamento di un altro, glielo paga. Di chi è ogni filamento si sceglie in <Link to="/filamenti" className="underline">Filamenti</Link>; per dividere gli incassi c'è <Link to="/ripartizione" className="underline">Ripartizione guadagni</Link>.</>}
        actions={<Button variant="secondary" onClick={() => setRefund({})}>+ Rimborso</Button>} />

      {owned === 0 && (
        <div className="card mb-6 p-4 text-sm text-amber-900">
          Nessun filamento ha ancora un proprietario, quindi non c'è niente da pareggiare.
          Apri <Link to="/filamenti" className="font-medium underline">Filamenti</Link> e indica in "Di chi è" chi ha comprato ogni bobina.
        </div>
      )}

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

          {split.unassigned.grams > 0 && (
            <p className="mt-4 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
              ⚠ {fmtGrams(split.unassigned.grams)} di filamento con proprietario ({fmtEur(split.unassigned.cost)}) sono stati stampati
              senza indicare chi: assegna quei pezzi negli ordini per contarli nel saldo.
            </p>
          )}

          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="border-b border-stone-200 text-left text-xs text-stone-500">
                <tr>
                  <th className="py-2 pr-3 font-medium">Persona</th>
                  <th className="px-3 py-2 text-right font-medium">Ha usato degli altri</th>
                  <th className="px-3 py-2 text-right font-medium">Gli altri hanno usato del suo</th>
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
                      <td className="px-3 py-2.5 text-right tabular">{fmtEur(p.usedOthers)} <span className="text-xs text-stone-400">· {fmtGrams(p.usedOthersG)}</span></td>
                      <td className="px-3 py-2.5 text-right tabular">{fmtEur(p.lent)} <span className="text-xs text-stone-400">· {fmtGrams(p.lentG)}</span></td>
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
              Si contano i pezzi segnati come stampati, a nome di chi li ha stampati (altrimenti di chi li aveva in carico), al costo al grammo
              della scheda filamento. I filamenti comuni non creano debiti. Contano anche i pezzi stampati di ordini annullati.
            </p>
          </div>
        </section>

        <section className="card p-5">
          <h2 className="mb-1 font-semibold">Da quando contare</h2>
          <p className="mb-4 text-xs text-stone-500">
            Ordini e rimborsi precedenti a questa data non contano. Per gli ordini vale la data dell'ordine.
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

      <h2 className="mb-3 mt-8 font-semibold">Filamento usato dell'altro</h2>
      {split.usages.length === 0 ? (
        <Empty>Nessuno ha stampato con il filamento di un altro{from ? ` dal ${fmtDate(from)}` : ''}.</Empty>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="border-b border-stone-200 text-left text-xs text-stone-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">Filamento</th>
                <th className="px-4 py-2.5 font-medium">Chi l'ha usato → di chi è</th>
                <th className="px-4 py-2.5 text-right font-medium">Grammi</th>
                <th className="px-4 py-2.5 text-right font-medium">Valore</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {split.usages.map((u) => (
                <tr key={`${u.user}>${u.owner}>${u.filamentId}`}>
                  <td className="px-4 py-2.5"><ColorChip filament={filamentById.get(u.filamentId)} /></td>
                  <td className="px-4 py-2.5 text-xs"><span className="inline-flex items-center gap-1"><PersonChip name={u.user} size="sm" /> → <PersonChip name={u.owner} size="sm" /></span></td>
                  <td className="px-4 py-2.5 text-right tabular">{fmtGrams(u.grams)}</td>
                  <td className="px-4 py-2.5 text-right font-medium tabular">{fmtEur(u.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 className="mb-3 mt-8 font-semibold">Rimborsi</h2>
      {refunds.length === 0 ? (
        <Empty>Nessun rimborso registrato.</Empty>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[480px] text-sm">
            <tbody className="divide-y divide-stone-100">
              {refunds.map((r) => (
                <tr key={r.id} className={`hover:bg-stone-50 ${counted(r.date.toDate()) ? '' : 'opacity-50'}`}>
                  <td className="whitespace-nowrap px-4 py-2.5 text-xs text-stone-500 tabular">{fmtDate(r.date.toDate())}</td>
                  <td className="px-4 py-2.5 text-xs">
                    <span className="inline-flex items-center gap-1"><PersonChip name={r.from} size="sm" /> → <PersonChip name={r.to} size="sm" /></span>
                    {r.notes && <div className="mt-0.5 text-stone-400">{r.notes}</div>}
                  </td>
                  <td className="px-4 py-2.5 text-right font-medium tabular">{fmtEur(r.amount)}</td>
                  <td className="px-4 py-2.5 text-right"><Button size="sm" variant="ghost" onClick={() => setRefund(r)}>Modifica</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {from && refunds.some((r) => !counted(r.date.toDate())) && <p className="mt-2 text-xs text-stone-500">I rimborsi in grigio sono prima del {fmtDate(from)} e non contano.</p>}

      {refund && <RefundForm initial={refund} onClose={() => setRefund(null)} />}
    </>
  )
}
