import { useEffect, useMemo, useState } from 'react'
import { Timestamp } from 'firebase/firestore'
import { useSearchParams } from 'react-router-dom'
import { deleteOrder, saveOrder, updateOrder, useData } from '../data'
import { useMe } from '../me'
import { AssigneeSelect, NONE, PersonFilter, matchesPerson } from '../components/people'
import { DeliveryLabel, ItemControls } from '../components/orderItem'
import { usePrintConfirm } from '../components/usePrintConfirm'
import { isOpen, isReadyForDelivery, orderStatus, orderTotals, parseAgreedTotal, productCost, remainingPrint, withItemPackaging } from '../lib/calc'
import { fmtDate, fmtEur, fmtMinutes, norm, toInputDate } from '../lib/format'
import { STATUS_LABEL, STATUS_ORDER, type Order, type OrderItem, type OrderStatus } from '../types'
import { Button, ColorChip, Empty, Field, Modal, PageHeader, SearchInput, Segmented, StatusBadge, confirmAsk } from '../components/ui'

type Filter = 'aperti' | 'tutti' | 'da_incassare' | OrderStatus
/** Intervallo di date (aaaa-mm-gg, estremi compresi) sulla data dell'ordine o di consegna */
interface DateRange { field: 'ordine' | 'consegna'; from: string; to: string }

/** Vista iniziale della pagina */
const DEFAULT_FILTER: Filter = 'da_stampare'
type Sort = 'ordine_desc' | 'consegna_asc' | 'consegna_desc'

export default function Orders() {
  const { orders } = useData()
  const [params, setParams] = useSearchParams()
  const [filter, setFilter] = useState<Filter>((params.get('f') as Filter) || DEFAULT_FILTER)
  const [q, setQ] = useState(params.get('q') ?? '')
  const [who, setWho] = useState(params.get('chi') ?? '')
  const [sort, setSort] = useState<Sort>((params.get('sort') as Sort) || 'ordine_desc')
  const [range, setRange] = useState<DateRange>({
    field: params.get('data') === 'consegna' ? 'consegna' : 'ordine', from: params.get('dal') ?? '', to: params.get('al') ?? '',
  })
  const [editing, setEditing] = useState<Order | 'new' | null>(null)

  // apertura diretta della modifica da link (es. dalla Dashboard): /ordini?edit=<id>
  const editId = params.get('edit')
  useEffect(() => {
    if (!editId) return
    const o = orders.find((x) => x.id === editId)
    if (o) setEditing(o)
    params.delete('edit')
    setParams(params, { replace: true })
  }, [editId, orders, params, setParams])

  const rows = useMemo(() => orders.filter((o) => {
    if (filter === 'aperti' && !isOpen(o)) return false
    if (filter === 'da_incassare' && (o.paid || o.status === 'annullato')) return false
    // "Da stampare" comprende anche gli ordini già in stampa
    if (filter === 'da_stampare') { if (o.status !== 'da_stampare' && o.status !== 'in_stampa') return false }
    else if (STATUS_ORDER.includes(filter as OrderStatus) && o.status !== filter) return false
    if (who && !o.items.some((i) => matchesPerson(i, who))) return false
    if (range.from || range.to) {
      const d = range.field === 'consegna' ? o.deliveryDate : o.date
      if (!d) return false
      const day = toInputDate(d.toDate())
      if ((range.from && day < range.from) || (range.to && day > range.to)) return false
    }
    if (q && !norm(`${o.customer} ${o.notes} ${o.items.map((i) => `${i.name} ${i.color}`).join(' ')}`).includes(norm(q))) return false
    return true
  }).sort((a, b) => {
    const byDate = b.date.toMillis() - a.date.toMillis()
    if (sort === 'ordine_desc') return byDate
    // gli ordini senza data di consegna restano in fondo
    const da = a.deliveryDate?.toMillis()
    const db = b.deliveryDate?.toMillis()
    if (da == null && db == null) return byDate
    if (da == null) return 1
    if (db == null) return -1
    return (sort === 'consegna_asc' ? da - db : db - da) || byDate
  }), [orders, filter, q, who, sort, range])

  const sum = rows.filter((o) => o.status !== 'annullato').reduce((a, o) => ({
    total: a.total + o.total, profit: a.profit + o.total - o.cost,
  }), { total: 0, profit: 0 })
  const syncParams = (f: Filter, w: string, s: Sort, r: DateRange) => {
    const p: Record<string, string> = {}
    if (f !== DEFAULT_FILTER) p.f = f
    if (w) p.chi = w
    if (s !== 'ordine_desc') p.sort = s
    if (r.from) p.dal = r.from
    if (r.to) p.al = r.to
    if ((r.from || r.to) && r.field === 'consegna') p.data = r.field
    setParams(p, { replace: true })
  }
  const changeFilter = (f: Filter) => { setFilter(f); syncParams(f, who, sort, range) }
  const changeWho = (w: string) => { setWho(w); syncParams(filter, w, sort, range) }
  const changeSort = (s: Sort) => { setSort(s); syncParams(filter, who, s, range) }
  const changeRange = (ch: Partial<DateRange>) => { const r = { ...range, ...ch }; setRange(r); syncParams(filter, who, sort, r) }

  // Pezzi ancora da stampare per la persona selezionata (ordini aperti)
  const todo = who
    ? orders.filter(isOpen).flatMap((o) => o.items).filter((i) => !i.printed && matchesPerson(i, who)).reduce((a, i) => a + i.qty, 0)
    : 0

  return (
    <>
      <PageHeader
        title="Ordini"
        subtitle={<>
          {rows.length} ordini · {fmtEur(sum.total)} · guadagno {fmtEur(sum.profit)}
          {who && <> · <b className="text-stone-700">{todo} pezzi da stampare {who === NONE ? 'senza responsabile' : `per ${who}`}</b></>}
        </>}
        actions={<Button onClick={() => setEditing('new')}>+ Nuovo ordine</Button>}
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="w-full sm:w-72"><SearchInput value={q} onChange={setQ} placeholder="Cerca cliente, prodotto, colore…" /></div>
        <Segmented value={filter} onChange={changeFilter} options={[
          { value: 'da_stampare', label: STATUS_LABEL.da_stampare },
          { value: 'aperti', label: 'Aperti' },
          { value: 'pronto', label: 'Pronti' },
          { value: 'da_incassare', label: 'Da incassare' },
          { value: 'consegnato', label: 'Consegnati' },
          { value: 'tutti', label: 'Tutti' },
        ]} />
        <label className="flex items-center gap-2 text-xs font-medium text-stone-500">
          Ordina per
          <select className="input w-auto py-1.5" value={sort} onChange={(e) => changeSort(e.target.value as Sort)}>
            <option value="ordine_desc">Data ordine: recenti</option>
            <option value="consegna_asc">Consegna: più vicine</option>
            <option value="consegna_desc">Consegna: più lontane</option>
          </select>
        </label>
        <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-stone-500">
          <select aria-label="Quale data filtrare" className="input w-auto! py-1.5!" value={range.field} onChange={(e) => changeRange({ field: e.target.value as DateRange['field'] })}>
            <option value="ordine">Data ordine</option>
            <option value="consegna">Data consegna</option>
          </select>
          <label className="flex items-center gap-1.5">dal <input type="date" className="input w-auto! py-1.5!" value={range.from} max={range.to || undefined} onChange={(e) => changeRange({ from: e.target.value })} /></label>
          <label className="flex items-center gap-1.5">al <input type="date" className="input w-auto! py-1.5!" value={range.to} min={range.from || undefined} onChange={(e) => changeRange({ to: e.target.value })} /></label>
          {(range.from || range.to) && <Button variant="ghost" size="sm" onClick={() => changeRange({ from: '', to: '' })}>✕ Togli date</Button>}
        </div>
        <div className="flex w-full flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-stone-500">In carico a</span>
          <PersonFilter value={who} onChange={changeWho} />
        </div>
      </div>

      {rows.length === 0 ? (
        <Empty action={<Button onClick={() => setEditing('new')}>Crea un ordine</Button>}>Nessun ordine in questa vista.</Empty>
      ) : (
        <div className="space-y-3">
          {rows.map((o) => (
            <OrderCard key={o.id} order={o} who={who} onEdit={() => setEditing(o)} />
          ))}
        </div>
      )}

      {editing && <OrderForm initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  )
}

/** Un ordine: tutte le informazioni e le azioni in un'unica card, ognuna una volta sola */
function OrderCard({ order: o, who, onEdit }: { order: Order; who: string; onEdit: () => void }) {
  const { filamentById } = useData()
  const { maker } = useMe()
  const markPrinted = usePrintConfirm()
  const rem = remainingPrint(o)
  const profit = o.total - o.cost
  const calculatedTotal = orderTotals(o.items).calculatedTotal
  const toPrint = o.items.filter((i) => !i.printed).length

  return (
    <article className="card px-4 py-3" aria-label={`Ordine di ${o.customer}`}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <h2 className="mr-1 break-words font-semibold">{o.customer}</h2>
            <StatusBadge status={o.status} />
            <select aria-label="Pagamento" value={o.paid ? 'si' : 'no'} onChange={(e) => updateOrder(o.id, { paid: e.target.value === 'si' })}
              className={`cursor-pointer rounded-lg px-2 py-1 text-xs font-medium ring-1 ring-inset ${o.paid ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-white text-amber-700 ring-stone-300'}`}>
              <option value="no" className="bg-white text-stone-900">€ Da incassare</option>
              <option value="si" className="bg-white text-stone-900">✓ Pagato</option>
            </select>
            {toPrint > 1 && (
              <Button variant="secondary" size="sm" onClick={() => markPrinted(o.items.map((_, index) => ({ order: o, index })), 'stampato', maker)}>Tutto stampato</Button>
            )}
            {(isReadyForDelivery(o) || o.status === 'consegnato') && (
              <select
                aria-label={`Stato consegna dell'ordine di ${o.customer}`}
                value={o.status === 'consegnato' ? 'consegnato' : 'pronto'}
                onChange={(e) => updateOrder(o.id, { status: e.target.value as 'pronto' | 'consegnato' })}
                className={`cursor-pointer rounded-lg px-2 py-1 text-xs font-medium ring-1 ring-inset ${o.status === 'consegnato'
                  ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                  : 'bg-amber-50 text-amber-800 ring-amber-200'}`}
              >
                <option value="pronto" className="bg-white text-stone-900">Da consegnare</option>
                <option value="consegnato" className="bg-white text-stone-900">Consegnato</option>
              </select>
            )}
            {o.status === 'annullato' && <Button variant="secondary" size="sm" onClick={() => updateOrder(o.id, { status: orderStatus('da_stampare', o.items) })}>↺ Riapri</Button>}
            <Button variant="ghost" size="sm" onClick={onEdit} aria-label={`Modifica ordine di ${o.customer}`}>✎ Modifica</Button>
          </div>
          <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-stone-500">
            <span>Ordine {fmtDate(o.date.toDate())}</span>
            <DeliveryLabel order={o} />
            {rem.minutes > 0 && <span>⏱ {fmtMinutes(rem.minutes)} da stampare</span>}
          </div>
        </div>
        <div className="shrink-0 text-right tabular">
          <div className="font-semibold">{fmtEur(o.total)}</div>
          {o.agreedTotal !== undefined && <div className="text-[11px] text-stone-500">Pattuito · calcolato {fmtEur(calculatedTotal)}</div>}
          <div className="text-[11px] text-stone-500">costo {fmtEur(o.cost)}</div>
          <div className="text-[11px] text-stone-500">
            guadagno <span className={profit < 0 ? 'text-red-600' : 'text-emerald-700'}>{fmtEur(profit)}</span>
          </div>
        </div>
      </div>

      <ul className="mt-2 divide-y divide-stone-100 border-y border-stone-100">
        {o.items.flatMap((i, k) => Array.from({ length: i.qty }, (_, p) => (
          <li key={`${k}|${p}`} className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2 text-sm ${matchesPerson(i, who) ? '' : 'opacity-40'}`}>
            <div className="flex min-w-0 basis-full flex-wrap items-center gap-x-2 gap-y-1 lg:min-w-64 lg:flex-1 lg:basis-0">
              <span className="min-w-0 break-words">
                <b className="tabular">1×</b> {i.name}{i.format && i.format !== 'Unico' ? ` ${i.format}` : ''}
              </span>
              <ColorChip filament={filamentById.get(i.filamentId)} name={i.color} small />
              {(o.items.length > 1 || i.qty > 1) && <span className="text-xs text-stone-500 tabular">{fmtEur(i.unitPrice)}</span>}
            </div>
            <ItemControls order={o} index={k} piece />
          </li>
        )))}
      </ul>

      {o.notes && (
        <p className="mt-2 whitespace-pre-line break-words rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-stone-700">
          <b className="font-medium">Note:</b> {o.notes}
        </p>
      )}
    </article>
  )
}

function OrderForm({ initial, onClose }: { initial: Order | null; onClose: () => void }) {
  const { products, filaments, filamentById, productById, settings, orders } = useData()
  const { maker } = useMe()
  const [date, setDate] = useState(toInputDate(initial ? initial.date.toDate() : new Date()))
  const [deliveryDate, setDeliveryDate] = useState(initial?.deliveryDate ? toInputDate(initial.deliveryDate.toDate()) : '')
  const [customer, setCustomer] = useState(initial?.customer ?? '')
  const [items, setItems] = useState<OrderItem[]>(initial?.items.map((i) => ({ ...i })) ?? [])
  const [status, setStatus] = useState<OrderStatus>(initial?.status ?? 'da_stampare')
  const [paid, setPaid] = useState(initial?.paid ?? false)
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [agreedPrice, setAgreedPrice] = useState(initial?.agreedTotal !== undefined ? String(initial.agreedTotal).replace('.', ',') : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const customers = useMemo(() => [...new Set(orders.map((o) => o.customer))].sort(), [orders])
  const activeProducts = products.filter((p) => p.active !== false || items.some((i) => i.productId === p.id))

  /** Ricalcola i campi derivati dell'articolo a partire da prodotto e colore */
  const build = (productId: string, filamentId: string, base?: Partial<OrderItem>): OrderItem => {
    const p = productById.get(productId)!
    const f = filamentById.get(filamentId)
    const packaging = base?.packaging ?? true
    const { filament, energy, maintenance, packaging: packagingCost, total } = productCost(p, f, settings, packaging)
    return {
      productId, name: p.name, format: p.format, filamentId, color: f?.name ?? '',
      qty: base?.qty ?? 1,
      unitPrice: base?.unitPrice ?? p.price,
      packaging,
      grams: p.grams, printMinutes: p.printMinutes,
      unitCost: total, costBreakdown: { filament, energy, maintenance, packaging: packagingCost },
      printed: base?.printed ?? false,
      ...(base?.printing ? { printing: true } : {}),
      ...(base?.printedBy ? { printedBy: base.printedBy } : {}),
      ...(base?.assignee ? { assignee: base.assignee } : {}),
    }
  }

  const addItem = () => {
    const p = activeProducts[0]
    if (!p) return setError('Crea prima almeno un prodotto')
    // nuovo articolo: stesso responsabile del precedente, altrimenti chi sta creando l'ordine
    const assignee = items.length ? items[items.length - 1].assignee : maker
    setItems([...items, build(p.id, p.filamentIds[0] ?? filaments[0]?.id ?? '', { assignee })])
  }
  const patch = (idx: number, ch: Partial<OrderItem>) => setItems(items.map((it, i) => {
    if (i !== idx) return it
    const next = { ...it, ...ch }
    if (ch.productId && ch.productId !== it.productId) {
      const p = productById.get(ch.productId)!
      const fid = p.filamentIds.includes(it.filamentId) ? it.filamentId : p.filamentIds[0] ?? it.filamentId
      return build(p.id, fid, { qty: it.qty, packaging: it.packaging, printed: it.printed, printing: it.printing, printedBy: it.printedBy, assignee: it.assignee })
    }
    if (ch.filamentId !== undefined && ch.filamentId !== it.filamentId) return build(next.productId, next.filamentId, next)
    if (ch.packaging !== undefined) return withItemPackaging(it, ch.packaging, productById.get(it.productId)?.packagingCost ?? 0)
    return next
  }))

  const agreed = parseAgreedTotal(agreedPrice)
  const t = orderTotals(items, agreed ?? undefined)

  const save = async () => {
    if (!customer.trim()) return setError('Inserisci il cliente')
    if (!items.length) return setError('Aggiungi almeno un articolo')
    if (agreed === null) return setError('Inserisci un prezzo pattuito valido, con al massimo due decimali.')
    setBusy(true)
    try {
      await saveOrder({
        id: initial?.id,
        date: Timestamp.fromDate(new Date(date + 'T12:00:00')),
        deliveryDate: deliveryDate ? Timestamp.fromDate(new Date(deliveryDate + 'T12:00:00')) : undefined,
        customer: customer.trim(), items, status, paid, notes: notes.trim(), agreedTotal: agreed,
      }, initial ?? undefined)
      onClose()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!initial || !confirmAsk(`Eliminare l'ordine di ${initial.customer}?`)) return
    await deleteOrder(initial.id)
    onClose()
  }

  return (
    <Modal open onClose={onClose} wide title={initial ? `Ordine · ${initial.customer}` : 'Nuovo ordine'}
      footer={<>
        {initial && <Button variant="ghost" className="mr-auto text-red-600" onClick={remove}>Elimina</Button>}
        <span className="mr-2 self-center text-sm tabular text-stone-600">Totale <b>{fmtEur(t.total)}</b> · guadagno <b className={t.profit < 0 ? 'text-red-600' : 'text-emerald-700'}>{fmtEur(t.profit)}</b></span>
        <Button variant="secondary" onClick={onClose}>Annulla</Button>
        <Button onClick={save} disabled={busy}>Salva</Button>
      </>}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Cliente" className="sm:col-span-2">
          <input className="input" list="customers" value={customer} onChange={(e) => setCustomer(e.target.value)} autoFocus={!initial} />
          <datalist id="customers">{customers.map((c) => <option key={c} value={c} />)}</datalist>
        </Field>
        <Field label="Data ordine"><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Data di consegna (facoltativa)"><input type="date" className="input" value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} /></Field>
      </div>

      <div className="mt-5">
        <div className="mb-2 flex items-center justify-between">
          <span className="label mb-0">Articoli</span>
          <Button size="sm" variant="secondary" onClick={addItem}>+ Aggiungi articolo</Button>
        </div>
        {items.some((i) => i.printed) && (
          <p className="mb-2 text-xs text-stone-500">Se cambi quantità, colore o prodotto di un articolo già stampato, o lo rimuovi, le scorte di filamento vengono corrette in automatico.</p>
        )}
        {items.length === 0 && <p className="rounded-lg border border-dashed border-stone-300 py-6 text-center text-sm text-stone-500">Nessun articolo</p>}
        <div className="space-y-2">
          {items.map((it, idx) => {
            const p = productById.get(it.productId)
            const colorOpts = p?.filamentIds.length ? [...new Set([...p.filamentIds, it.filamentId])] : filaments.map((f) => f.id)
            return (
              <div key={idx} className="grid grid-cols-2 gap-2 rounded-lg border border-stone-200 p-3 sm:grid-cols-[2fr_1.4fr_70px_90px_1.3fr]">
                <Field label="Prodotto" className="col-span-2 sm:col-span-1">
                  <select className="input" value={it.productId} onChange={(e) => patch(idx, { productId: e.target.value })}>
                    {activeProducts.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.format}</option>)}
                  </select>
                </Field>
                <Field label="Colore" className="col-span-2 sm:col-span-1">
                  <select className="input" value={it.filamentId} onChange={(e) => patch(idx, { filamentId: e.target.value })}>
                    {colorOpts.map((fid) => <option key={fid} value={fid}>{filamentById.get(fid)?.name ?? it.color ?? fid}</option>)}
                    <optgroup label="Altri colori">
                      {filaments.filter((f) => !colorOpts.includes(f.id)).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                    </optgroup>
                  </select>
                </Field>
                <Field label="Q.tà"><input className="input" type="number" min={1} value={it.qty} onChange={(e) => patch(idx, { qty: Math.max(1, Number(e.target.value)) })} /></Field>
                <Field label="Prezzo unitario €"><input className="input" inputMode="decimal" value={it.unitPrice} onChange={(e) => patch(idx, { unitPrice: Number(e.target.value.replace(',', '.')) || 0 })} /></Field>
                <Field label="In carico a" className="col-span-2 sm:col-span-1">
                  <AssigneeSelect value={it.assignee} onChange={(v) => patch(idx, { assignee: v || undefined })} />
                </Field>
                <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 sm:col-span-5">
                  <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={it.packaging} onChange={(e) => patch(idx, { packaging: e.target.checked })} />Confezione</label>
                  <div className="flex items-center gap-2">
                  {it.printed && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200" title={it.printedBy ? `Stampato da ${it.printedBy}` : 'Già stampato'}>✓ Stampato</span>}
                  <span className="text-xs text-stone-500 tabular" title="Costo unitario">costo {fmtEur(it.unitCost)}</span>
                  <button className="rounded px-1.5 py-0.5 text-xs text-stone-400 hover:bg-red-50 hover:text-red-600" onClick={() => setItems(items.filter((_, i) => i !== idx))} aria-label="Rimuovi articolo">✕ Rimuovi</button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <section className="mt-5 rounded-xl border border-stone-200 bg-stone-50 p-4">
        <h3 className="mb-3 font-semibold">Totali ordine</h3>
        <Field label="Prezzo pattuito per l’ordine (€)" hint="Facoltativo. Lascia vuoto per usare il prezzo calcolato.">
          <input className="input max-w-xs" inputMode="decimal" value={agreedPrice} placeholder={fmtEur(t.calculatedTotal)}
            aria-invalid={agreed === null} onChange={(e) => setAgreedPrice(e.target.value)} />
        </Field>
        {agreed === null && <p className="mt-1 text-xs text-red-600">Inserisci un importo positivo o zero con al massimo due decimali.</p>}
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm tabular sm:max-w-md">
          <dt className="text-stone-600">Prezzo calcolato</dt><dd className="text-right">{fmtEur(t.calculatedTotal)}</dd>
          <dt className="text-stone-600" title="Filamento, luce, manutenzione e confezione">Costo totale</dt><dd className="text-right">{fmtEur(t.cost)}</dd>
          <dt className="font-medium">Prezzo finale</dt><dd className="text-right font-medium">{fmtEur(t.total)}</dd>
          <dt className="font-medium">Guadagno</dt><dd className={`text-right font-medium ${t.profit < 0 ? 'text-red-600' : 'text-emerald-700'}`}>{fmtEur(t.profit)}</dd>
        </dl>
        <p className="mt-2 text-xs text-stone-500">Il guadagno è il prezzo finale meno i costi di filamento, luce, manutenzione e confezione.</p>
      </section>

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        {/* Gli altri stati seguono gli articoli: qui si decide solo se l'ordine è chiuso */}
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm sm:col-span-3">
          <label className="flex items-center gap-2"><input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} />Pagato</label>
          {(['consegnato', 'annullato'] as const).map((s) => (
            <label key={s} className="flex items-center gap-2">
              <input type="checkbox" checked={status === s} onChange={(e) => setStatus(e.target.checked ? s : 'da_stampare')} />{STATUS_LABEL[s]}
            </label>
          ))}
        </div>
        <Field label="Note" className="sm:col-span-3"><textarea className="input min-h-14" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
    </Modal>
  )
}
