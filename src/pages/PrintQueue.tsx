import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useData } from '../data'
import { usePrintConfirm } from '../components/usePrintConfirm'
import { useMe } from '../me'
import { DeliveryLabel, ItemControls } from '../components/orderItem'
import { PersonFilter, matchesPerson } from '../components/people'
import { isOpen } from '../lib/calc'
import { fmtDate, fmtGrams, fmtMinutes, toInputDate } from '../lib/format'
import { itemState, type Filament, type ItemState, type Order, type OrderItem } from '../types'
import { Button, ColorChip, Empty, PageHeader, Segmented, Stat } from '../components/ui'

/** Un pezzo: `item` è l'articolo con quantità 1, `qty: 1` dice di agire su un solo pezzo */
interface Row { order: Order; index: number; item: OrderItem; qty: 1 }
/** Righe dello stesso prodotto, da stampare insieme */
interface Lot { key: string; title: string; rows: Row[] }
interface Group { filamentId: string; filament?: Filament; color: string; lots: Lot[]; rows: Row[] }
interface OrderGroup { order: Order; rows: Row[] }

const total = (rows: Row[], f: (i: OrderItem) => number) => rows.reduce((a, r) => a + f(r.item) * r.item.qty, 0)
const pieces = (rows: Row[]) => total(rows, () => 1)
const minutes = (rows: Row[]) => total(rows, (i) => i.printMinutes)
const grams = (rows: Row[]) => total(rows, (i) => i.grams)

const itemTitle = (i: Pick<OrderItem, 'name' | 'format'>) => (i.format && i.format !== 'Unico' ? `${i.name} ${i.format}` : i.name)

/** Stesso prodotto: il nome serve per gli articoli vecchi senza codice o con codice riusato */
const productKey = (i: OrderItem) => `${i.productId}|${itemTitle(i)}`

/** Ordinamenti della coda; il primo è quello predefinito */
const SORTS = {
  consegna_asc: 'Consegna più vicina',
  consegna_desc: 'Consegna più lontana',
  ordine_asc: 'Ordine più vecchio',
  ordine_desc: 'Ordine più recente',
} as const
type Sort = keyof typeof SORTS
const isSort = (v: string | null): v is Sort => !!v && v in SORTS

type View = 'ordini' | 'colori'
const isView = (v: string | null): v is View => v === 'ordini' || v === 'colori'

/** Confronto tra pezzi; senza data di consegna sempre in fondo. A parità, l'ordine più vecchio prima */
const bySort = (sort: Sort) => (a: Row, b: Row) => {
  const ord = a.order.date.toMillis() - b.order.date.toMillis()
  if (sort === 'ordine_asc') return ord
  if (sort === 'ordine_desc') return -ord
  const da = a.order.deliveryDate?.toMillis(), db = b.order.deliveryDate?.toMillis()
  if (da === undefined || db === undefined) return da === db ? ord : da === undefined ? 1 : -1
  return (sort === 'consegna_asc' ? da - db : db - da) || ord
}

/**
 * Raggruppa per filamento (meno cambi bobina) e, dentro ogni colore, per prodotto.
 * Gruppi e lotti seguono la loro prima riga secondo l'ordinamento scelto.
 */
function groupRows(rows: Row[], filamentById: Map<string, Filament>, sort: Sort): Group[] {
  const groups = new Map<string, Group>()
  for (const r of [...rows].sort(bySort(sort))) {
    const { filamentId, color } = r.item
    const key = productKey(r.item)
    let g = groups.get(filamentId)
    if (!g) groups.set(filamentId, g = { filamentId, filament: filamentById.get(filamentId), color, lots: [], rows: [] })
    let lot = g.lots.find((x) => x.key === key)
    if (!lot) g.lots.push(lot = { key, title: itemTitle(r.item), rows: [] })
    lot.rows.push(r)
    g.rows.push(r)
  }
  return [...groups.values()]
}

/** Raggruppa i pezzi per ordine mantenendo la priorità scelta. */
function groupOrders(rows: Row[], sort: Sort): OrderGroup[] {
  const groups = new Map<string, OrderGroup>()
  for (const row of [...rows].sort(bySort(sort))) {
    let group = groups.get(row.order.id)
    if (!group) groups.set(row.order.id, group = { order: row.order, rows: [] })
    group.rows.push(row)
  }
  return [...groups.values()]
}

/** Coda di stampa: cosa è in stampa adesso e cosa resta da stampare, secondo lo stato di ogni articolo */
export default function PrintQueue() {
  const { orders, filamentById } = useData()
  const [who, setWho] = useState('')
  const [params, setParams] = useSearchParams()
  const sort: Sort = isSort(params.get('sort')) ? params.get('sort') as Sort : 'consegna_asc'
  const view: View = isView(params.get('vista')) ? params.get('vista') as View : 'ordini'
  const deliveryDate = params.get('consegna') ?? ''
  const changeParam = (key: string, value: string, defaultValue = '') => {
    const next = new URLSearchParams(params)
    if (!value || value === defaultValue) next.delete(key)
    else next.set(key, value)
    setParams(next, { replace: true })
  }
  const changeSort = (s: Sort) => changeParam('sort', s, 'consegna_asc')
  const changeView = (v: View) => changeParam('vista', v, 'ordini')
  const changeDeliveryDate = (date: string) => changeParam('consegna', date)

  const { printing, waiting } = useMemo(() => {
    const rows = orders.filter(isOpen)
      .filter((order) => !deliveryDate || (order.deliveryDate && toInputDate(order.deliveryDate.toDate()) === deliveryDate))
      .flatMap((order) => order.items.flatMap((item, index) =>
        Array.from({ length: item.qty }, (): Row => ({ order, index, item: { ...item, qty: 1 }, qty: 1 }))))
      .filter((r) => matchesPerson(r.item, who))
    const inState = (s: ItemState) => rows.filter((r) => itemState(r.item) === s)
    return { printing: inState('in_stampa'), waiting: inState('da_stampare') }
  }, [orders, who, deliveryDate])
  const printingGroups = useMemo(() => groupRows(printing, filamentById, sort), [printing, filamentById, sort])
  const waitingGroups = useMemo(() => groupRows(waiting, filamentById, sort), [waiting, filamentById, sort])
  const printingOrders = useMemo(() => groupOrders(printing, sort), [printing, sort])
  const waitingOrders = useMemo(() => groupOrders(waiting, sort), [waiting, sort])

  // Il magazzino si scala solo a stampa finita: quello che è in stampa è già impegnato
  const reserved = new Map(printingGroups.map((g) => [g.filamentId, grams(g.rows)]))
  const missing = groupRows([...printing, ...waiting], filamentById, sort)
    .filter((g) => g.filament && grams(g.rows) > g.filament.stockG).map((g) => g.filament!.name)

  return (
    <>
      <PageHeader
        title="Coda di stampa"
        subtitle={view === 'ordini' ? 'Priorità visibile per ordine e data di consegna.' : "Raggruppata per colore, nell'ordine che scegli."}
      />

      <div className="card mb-5 flex flex-col gap-3 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-stone-500">Vista</span>
          <Segmented value={view} onChange={changeView} options={[
            { value: 'ordini', label: 'Per priorità ordine' },
            { value: 'colori', label: 'Per colore' },
          ]} />
          <span className="ml-1 text-xs font-medium text-stone-500 sm:ml-3">In carico a</span>
          <PersonFilter value={who} onChange={setWho} />
        </div>
        <div className="flex flex-wrap items-end gap-3 border-t border-stone-100 pt-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-stone-500">Ordina la coda per</span>
            <select className="input w-auto py-1.5" value={sort} onChange={(e) => changeSort(e.target.value as Sort)}>
              {Object.entries(SORTS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-stone-500">Solo consegne del</span>
            <input type="date" className="input w-auto py-1.5" value={deliveryDate} onChange={(e) => changeDeliveryDate(e.target.value)} />
          </label>
          {deliveryDate && <Button variant="ghost" size="sm" onClick={() => changeDeliveryDate('')}>Togli filtro data</Button>}
        </div>
      </div>

      {printing.length + waiting.length === 0 ? (
        <Empty action={deliveryDate
          ? <Button variant="secondary" onClick={() => changeDeliveryDate('')}>Mostra tutta la coda</Button>
          : <Link to="/ordini?f=aperti" className="text-sm underline">Vai agli ordini</Link>}
        >
          {deliveryDate
            ? `Nessun ordine da stampare con consegna il ${fmtDate(new Date(deliveryDate + 'T12:00:00'))}.`
            : 'Niente da stampare: la coda è vuota.'}
        </Empty>
      ) : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-3">
            <Stat label="In stampa" value={`${pieces(printing)} pz`} sub={fmtMinutes(minutes(printing))} />
            <Stat label="Da stampare" value={`${pieces(waiting)} pz`} sub={fmtMinutes(minutes(waiting))} />
            <div className="col-span-2 lg:col-span-1">
              <Stat label="Filamento" value={missing.length ? 'Non basta' : 'Sufficiente'} tone={missing.length ? 'warn' : 'good'} sub={missing.length ? missing.join(', ') : 'Per tutta la coda'} />
            </div>
          </div>
          {waiting.length > 0 && <Summary rows={waiting} />}
          <div className="space-y-8">
            {view === 'ordini' ? <>
              <OrderSection title="In stampa adesso" empty="Nessun oggetto in stampa." next="stampato" nextLabel="Tutto stampato" groups={printingOrders} />
              <OrderSection title="Da stampare" empty="Niente in attesa: è già tutto in stampa." next="in_stampa" nextLabel="Tutto in stampa" groups={waitingOrders} />
            </> : <>
              <ColorSection title="In stampa adesso" empty="Nessun oggetto in stampa." next="stampato" nextLabel="Tutti stampati" groups={printingGroups} />
              <ColorSection title="Da stampare" empty="Niente in attesa: è già tutto in stampa." next="in_stampa" nextLabel="Tutti in stampa" groups={waitingGroups} reserved={reserved} />
            </>}
          </div>
        </>
      )}
    </>
  )
}

/** Riepilogo: quanti pezzi di ogni prodotto restano da stampare, e in quali colori */
function Summary({ rows }: { rows: Row[] }) {
  const { filamentById } = useData()
  const products = new Map<string, Row[]>()
  for (const r of rows) products.set(productKey(r.item), [...(products.get(productKey(r.item)) ?? []), r])
  const list = [...products.values()].sort((a, b) => pieces(b) - pieces(a))
  return (
    <section className="card mb-8 px-4 py-3">
      <h2 className="font-semibold">Riepilogo oggetti da stampare</h2>
      <ul className="mt-1 divide-y divide-stone-100">
        {list.map((rs) => {
          const colors = new Map<string, Row[]>()
          for (const r of rs) colors.set(r.item.filamentId, [...(colors.get(r.item.filamentId) ?? []), r])
          return (
            <li key={productKey(rs[0].item)} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm">
              <span className="min-w-0 basis-full break-words sm:basis-64"><b className="tabular">{pieces(rs)}×</b> {itemTitle(rs[0].item)}</span>
              <span className="flex min-w-0 flex-1 flex-wrap gap-x-3 gap-y-1">
                {[...colors].sort(([, a], [, b]) => pieces(b) - pieces(a)).map(([id, cs]) => (
                  <span key={id} className="inline-flex items-center gap-1 text-xs">
                    <b className="tabular">{pieces(cs)}×</b><ColorChip filament={filamentById.get(id)} name={cs[0].item.color} small />
                  </span>
                ))}
              </span>
              <span className="text-xs text-stone-500 tabular">{fmtMinutes(minutes(rs))}</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** Coda operativa: ogni card è un ordine, già nella priorità selezionata. */
function OrderSection({ title, empty, next, nextLabel, groups }: {
  title: string; empty: string; next: ItemState; nextLabel: string; groups: OrderGroup[]
}) {
  const { filamentById } = useData()
  const { maker } = useMe()
  const changeState = usePrintConfirm()
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        {groups.length > 0 && <span className="text-xs text-stone-500">Ordine di priorità dall’alto verso il basso</span>}
      </div>
      {groups.length === 0 ? <p className="card px-4 py-5 text-sm text-stone-500">{empty}</p> : (
        <ol className="space-y-3">
          {groups.map((group, position) => (
            <li key={group.order.id} className="card overflow-hidden">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-stone-200 bg-stone-50 px-4 py-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-stone-900 text-xs font-semibold text-white tabular" aria-label={`Priorità ${position + 1}`}>
                  {position + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Link className="break-words font-semibold hover:underline" to={`/ordini?edit=${group.order.id}`} title="Modifica ordine">
                      {group.order.customer}
                    </Link>
                    <DeliveryLabel order={group.order} />
                  </div>
                  <div className="text-xs text-stone-500">
                    Ordine {fmtDate(group.order.date.toDate())} · {pieces(group.rows)} pz · {fmtMinutes(minutes(group.rows))}
                  </div>
                </div>
                {group.rows.length > 1 && (
                  <Button variant="secondary" size="sm" onClick={() => changeState(group.rows, next, maker)}>{nextLabel}</Button>
                )}
              </div>
              {group.order.notes && (
                <p className="border-b border-stone-100 bg-amber-50 px-4 py-2 text-xs text-stone-700">
                  <b className="font-medium">Note:</b> {group.order.notes}
                </p>
              )}
              <ul className="divide-y divide-stone-100 px-4">
                {group.rows.map((row, index) => (
                  <li key={`${row.order.id}|${row.index}|${index}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
                    <div className="flex min-w-0 basis-full flex-wrap items-center gap-2 lg:min-w-64 lg:flex-1 lg:basis-0">
                      <span className="break-words text-sm"><b className="tabular">1×</b> {itemTitle(row.item)}</span>
                      <ColorChip filament={filamentById.get(row.item.filamentId)} name={row.item.color} small />
                      <span className="text-xs text-stone-500 tabular">{fmtMinutes(minutes([row]))} · {fmtGrams(grams([row]))}</span>
                    </div>
                    <ItemControls order={row.order} index={row.index} piece />
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

/** Oggetti nello stesso stato raggruppati per colore; `next` sposta più righe insieme. */
function ColorSection({ title, empty, next, nextLabel, groups, reserved }: {
  title: string; empty: string; next: ItemState; nextLabel: string; groups: Group[]; reserved?: Map<string, number>
}) {
  const { maker } = useMe()
  const changeState = usePrintConfirm()
  return (
    <section>
      <h2 className="mb-3 font-semibold">{title}</h2>
      {groups.length === 0 ? <p className="card px-4 py-5 text-sm text-stone-500">{empty}</p> : (
        <ol className="space-y-3">
          {groups.map((g) => {
            const stock = g.filament?.stockG ?? 0
            const inUse = reserved?.get(g.filamentId) ?? 0
            const short = !!g.filament && grams(g.rows) + inUse > stock
            return (
              <li key={g.filamentId} className="card overflow-hidden">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-stone-200 bg-stone-50 px-4 py-2.5 text-xs text-stone-600">
                  <ColorChip filament={g.filament} name={g.color} />
                  <span className="tabular">{pieces(g.rows)} pz · {fmtMinutes(minutes(g.rows))}</span>
                  <span className={`tabular ${short ? 'font-medium text-amber-700' : ''}`}>
                    {short && '⚠ '}{fmtGrams(grams(g.rows))} su {fmtGrams(stock)} in magazzino{inUse > 0 && `, ${fmtGrams(inUse)} già in stampa`}
                  </span>
                </div>
                <div className="divide-y divide-stone-200">
                  {g.lots.map((lot) => (
                    <div key={lot.key} className="px-4 py-1.5">
                      {lot.rows.length > 1 && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5">
                          <span className="text-sm font-semibold"><span className="tabular">{pieces(lot.rows)}×</span> {lot.title} in totale</span>
                          <Button variant="secondary" size="sm" onClick={() => changeState(lot.rows, next, maker)}>{nextLabel}</Button>
                        </div>
                      )}
                      <ul className="divide-y divide-stone-100">
                        {lot.rows.map((r, n) => (
                          <li key={`${r.order.id}|${r.index}|${n}`} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-2.5">
                            <div className="min-w-0 basis-full lg:min-w-64 lg:flex-1 lg:basis-0">
                              <div className="break-words text-sm">
                                <b className="tabular">{r.item.qty}×</b> {lot.title} <span className="text-stone-500">per</span>{' '}
                                <Link className="font-medium hover:underline" to={`/ordini?edit=${r.order.id}`} title="Modifica ordine">{r.order.customer}</Link>
                              </div>
                              <div className="flex flex-wrap gap-x-3 text-xs text-stone-500">
                                <DeliveryLabel order={r.order} />
                                <span className="tabular">{fmtMinutes(minutes([r]))} · {fmtGrams(grams([r]))}</span>
                              </div>
                              {r.order.notes && <p className="mt-1 whitespace-pre-line break-words text-xs text-stone-700"><b className="font-medium">Note:</b> {r.order.notes}</p>}
                            </div>
                            <ItemControls order={r.order} index={r.index} piece />
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
