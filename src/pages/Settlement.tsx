import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { setItemCostBreakdown, setItemSettlementMaker, useData } from '../data'
import { Button, Empty, Field, Modal, PageHeader, Segmented, Stat } from '../components/ui'
import { settlementReport, sumCostParts } from '../lib/calc'
import { fmtDate, fmtEur, toInputDate } from '../lib/format'
import type { Order, OrderItem, UnitCostBreakdown } from '../types'

const MAKERS = ['Claudio', 'Giacomo'] as const
const PARTS = [
  ['filament', 'Filamento'], ['energy', 'Luce'], ['maintenance', 'Manutenzione'], ['packaging', 'Confezione'],
] as const
const precise = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 6 })
const unitEur = (n: number) => `${precise.format(n)} €`

export default function Settlement() {
  const { orders, filamentById, productById, settings } = useData()
  const [scope, setScope] = useState<'liquidati' | 'tutti'>('liquidati')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [editing, setEditing] = useState<{ order: Order; index: number; parts: UnitCostBreakdown } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const selected = useMemo(() => orders.filter((o) => {
    if (o.status === 'annullato') return false
    if (scope === 'liquidati' && (!o.paid || o.status !== 'consegnato')) return false
    const date = toInputDate(o.date.toDate())
    return (!from || date >= from) && (!to || date <= to)
  }), [orders, scope, from, to])
  const report = useMemo(() => settlementReport(selected, filamentById, productById, settings, MAKERS),
    [selected, filamentById, productById, settings])
  const estimated = report.rows.filter((r) => r.estimated).length
  const withoutMaker = report.rows.filter((r) => r.person < 0).length
  const inferred = report.rows.filter((r) => r.makerInferred).length
  const planned = report.rows.filter((r) => !r.item.printed && r.order.status !== 'consegnato').length
  const changeMaker = async (order: Order, index: number, maker: string) => {
    setError('')
    try { await setItemSettlementMaker(order, index, maker) }
    catch (e) { setError((e as Error).message) }
  }
  const thisMonth = () => {
    const now = new Date()
    setFrom(toInputDate(new Date(now.getFullYear(), now.getMonth(), 1)))
    setTo(toInputDate(new Date(now.getFullYear(), now.getMonth() + 1, 0)))
  }
  const saveParts = async (parts: UnitCostBreakdown) => {
    if (!editing) return
    setBusy(true)
    try {
      await setItemCostBreakdown(editing.order, editing.index, parts)
      setEditing(null)
      setError('')
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  const byOrder = new Map<string, typeof report.rows>()
  for (const row of report.rows) {
    const group = byOrder.get(row.order.id) ?? []
    group.push(row)
    byOrder.set(row.order.id, group)
  }

  return (
    <>
      <PageHeader title="Ripartizione guadagni" subtitle="Rimborsi di stampa e quota del guadagno comune." />
      <section className="card mb-5 space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs font-medium text-stone-600">Ordini</span>
          <Segmented value={scope} onChange={setScope} options={[
            { value: 'liquidati', label: 'Pagati e consegnati' }, { value: 'tutti', label: 'Tutti i non annullati' },
          ]} />
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Data ordine dal"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="Al"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          <Button variant="secondary" size="sm" onClick={thisMonth}>Questo mese</Button>
          {(from || to) && <Button variant="ghost" size="sm" onClick={() => { setFrom(''); setTo('') }}>Tutto il periodo</Button>}
        </div>
        {from && to && from > to && <p className="text-sm text-red-700">La data iniziale deve precedere quella finale.</p>}
        {scope === 'tutti' && <p className="text-xs text-amber-800">Il totale comprende anche ordini non pagati o non completati. La ripartizione è una previsione.</p>}
      </section>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Ricavi" value={fmtEur(report.revenue)} sub={`${selected.length} ${selected.length === 1 ? 'ordine' : 'ordini'}`} />
        <Stat label="Costi totali" value={fmtEur(report.cost)} />
        <Stat label="Guadagno comune" value={fmtEur(report.profit)} tone={report.profit < 0 ? 'warn' : 'good'} sub="Ricavi meno tutti i costi" />
        <Stat label="Costi condivisi o da attribuire" value={fmtEur(report.reserve)} sub="Confezioni, costi senza stampatore e differenze" />
      </div>

      <section className="card mb-5 p-4 sm:p-5">
        <h2 className="font-semibold">Ripartizione tra Claudio e Giacomo</h2>
        <p className="mb-3 text-xs text-stone-500">A ciascuno spettano le proprie spese di stampa e metà del guadagno comune. Il prezzo pattuito incide solo sul guadagno comune.</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[510px] text-sm tabular">
            <thead className="border-b border-stone-200 text-left text-xs text-stone-500">
              <tr><th className="py-2">Voce</th>{report.people.map((p) => <th key={p.name} className="px-2 py-2 text-right">{p.name}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {([['Filamento', 'filament'], ['Luce', 'energy'], ['Manutenzione', 'maintenance'], ['Totale spese di stampa', 'expenses'], ['Quota guadagno comune', 'share'], ['Totale spettante', 'payout']] as const).map(([label, key]) => (
                <tr key={key} className={key === 'payout' ? 'bg-emerald-50 font-semibold text-emerald-900' : key === 'expenses' || key === 'share' ? 'font-medium' : ''}>
                  <th scope="row" className="py-2.5 pr-3 text-left font-inherit">{label}</th>
                  {report.people.map((p) => <td key={p.name} className="px-2 py-2.5 text-right">{fmtEur(p[key])}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 space-y-1 text-xs text-stone-600">
          <p>Confezioni condivise {fmtEur(report.packaging)} · Spese senza attribuzione {fmtEur(report.unassigned)}</p>
          {report.historicalDifference !== 0 && <p>Differenza rispetto ai costi storici {fmtEur(report.historicalDifference)}</p>}
          {report.rounding !== 0 && <p>Arrotondamenti {fmtEur(report.rounding)}</p>}
          <p>Le confezioni sono detratte dal guadagno e restano tra i costi condivisi.</p>
        </div>
        {(estimated > 0 || withoutMaker > 0 || inferred > 0 || planned > 0 || report.historicalDifference !== 0) && (
          <div className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900" role="status">
            <b>Ripartizione da verificare.</b>{' '}
            {estimated > 0 && <span>{estimated} righe con costi storici stimati. </span>}
            {withoutMaker > 0 && <span>{withoutMaker} righe senza attribuzione a Claudio o Giacomo. </span>}
            {inferred > 0 && <span>{inferred} righe con stampatore ricavato dall’assegnazione. </span>}
            {planned > 0 && <span>{planned} righe non ancora stampate. </span>}
            {report.historicalDifference !== 0 && <span>Controlla le differenze storiche indicate nel riepilogo. </span>}
            Apri il dettaglio degli ordini per correggere le voci.
          </div>
        )}
      </section>

      {error && <p className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{error}</p>}
      <h2 className="mb-3 font-semibold">Dettaglio per ordine</h2>
      {byOrder.size === 0 ? <Empty>Nessun ordine nel periodo e nello stato selezionati.</Empty> : (
        <div className="space-y-2">
          {[...byOrder.values()].map((rows) => {
            const order = rows[0].order
            return (
              <details key={order.id} className="card p-4">
                <summary className="cursor-pointer text-sm">
                  <b>{order.customer}</b> · {fmtDate(order.date.toDate())} · {fmtEur(order.total)}
                </summary>
                <div className="mt-3 divide-y divide-stone-100">
                  {rows.map((r) => (
                    <div key={r.index} className="space-y-2 py-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div><b>{r.item.qty}× {r.item.name}</b> <span className="text-stone-500">· {r.item.color}</span></div>
                        <label className="flex items-center gap-2 text-xs text-stone-600">Stampatore
                          <select className="input w-auto py-1" value={r.person >= 0 ? MAKERS[r.person] : r.maker} onChange={(e) => changeMaker(order, r.index, e.target.value)}>
                            <option value="">Da attribuire</option>
                            {MAKERS.map((name) => <option key={name} value={name}>{name}</option>)}
                            {r.maker && r.person < 0 && <option value={r.maker}>{r.maker}</option>}
                          </select>
                        </label>
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-xs text-stone-600 sm:grid-cols-4 tabular">
                        {PARTS.map(([key, label]) => <div key={key}>{label}<b className="block text-sm text-stone-800">{fmtEur(r.parts[key] * r.item.qty)}</b></div>)}
                      </div>
                      {r.estimated && <div className="flex flex-wrap items-center gap-2 text-xs text-amber-800">
                        <span>Dettaglio stimato{Math.abs(r.difference) > 0.000001 ? ` · differenza ${unitEur(r.difference)} per pezzo` : ''}</span>
                        <Button variant="secondary" size="sm" onClick={() => setEditing({ order, index: r.index, parts: r.parts })}>Verifica costi storici</Button>
                      </div>}
                      {r.reconstructed && <div className="flex flex-wrap items-center gap-2 text-xs text-stone-600">
                        <span>Costi ricostruiti dalle tariffe e coerenti con il totale registrato.</span>
                        <Button variant="ghost" size="sm" onClick={() => setEditing({ order, index: r.index, parts: r.parts })}>Verifica dettaglio</Button>
                      </div>}
                      {r.makerInferred && <div className="flex flex-wrap items-center gap-2 text-xs text-amber-800">
                        <span>Stampatore dedotto dall’assegnazione</span>
                        <Button variant="secondary" size="sm" onClick={() => changeMaker(order, r.index, r.maker)}>Conferma stampatore</Button>
                      </div>}
                    </div>
                  ))}
                  <Link className="text-xs text-stone-600 underline" to={`/ordini?edit=${order.id}`}>Apri ordine</Link>
                </div>
              </details>
            )
          })}
        </div>
      )}
      {editing && <CostEditor item={editing.order.items[editing.index]} parts={editing.parts} busy={busy}
        onClose={() => setEditing(null)} onSave={saveParts} />}
    </>
  )
}

function CostEditor({ item, parts, busy, onClose, onSave }: {
  item: OrderItem; parts: UnitCostBreakdown; busy: boolean; onClose: () => void; onSave: (p: UnitCostBreakdown) => void
}) {
  const [values, setValues] = useState<Record<keyof UnitCostBreakdown, string>>(() => ({
    filament: String(Number(parts.filament.toFixed(8))), energy: String(Number(parts.energy.toFixed(8))),
    maintenance: String(Number(parts.maintenance.toFixed(8))), packaging: String(Number(parts.packaging.toFixed(8))),
  }))
  const parsed = Object.fromEntries(PARTS.map(([key]) => [key, values[key].trim() === '' ? NaN : Number(values[key].replace(',', '.'))])) as unknown as UnitCostBreakdown
  const valid = Object.values(parsed).every((n) => Number.isFinite(n) && n >= 0)
  const difference = item.unitCost - sumCostParts(parsed)
  const matches = valid && Math.abs(difference) <= 0.000001
  const balance = () => {
    const filament = item.unitCost - parsed.energy - parsed.maintenance - parsed.packaging
    if (Number.isFinite(filament) && filament >= 0) setValues({ ...values, filament: String(Number(filament.toFixed(8))) })
  }
  return (
    <Modal open onClose={onClose} title={`Costi storici · ${item.name}`} footer={<>
      <Button variant="secondary" onClick={onClose}>Annulla</Button>
      <Button disabled={!matches || busy} onClick={() => onSave(parsed)}>Salva dettaglio</Button>
    </>}>
      <p className="mb-3 text-sm text-stone-600">Costo unitario registrato {unitEur(item.unitCost)}. Inserisci le voci effettive per pezzo. Il costo totale dell’ordine rimane invariato.</p>
      <div className="grid grid-cols-2 gap-3">
        {PARTS.map(([key, label]) => <Field key={key} label={`${label} (€ / pezzo)`}>
          <input className="input" inputMode="decimal" value={values[key]} onChange={(e) => setValues({ ...values, [key]: e.target.value })} />
        </Field>)}
      </div>
      <div className="mt-3 text-xs text-stone-600">Somma {valid ? unitEur(sumCostParts(parsed)) : '—'}</div>
      {!matches && <p className="mt-1 text-xs text-amber-800">Le voci devono sommare al costo registrato.</p>}
      <Button variant="ghost" size="sm" className="mt-2" onClick={balance}>Calcola il filamento per differenza</Button>
    </Modal>
  )
}
