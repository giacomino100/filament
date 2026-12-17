import { useEffect, useMemo, useState } from 'react'
import { Timestamp } from 'firebase/firestore'
import { useSearchParams } from 'react-router-dom'
import { deleteOrder, saveOrder, setItemAssignee, updateOrder, useData } from '../data'
import { useMe } from '../me'
import { AssigneeSelect, NONE, PersonChip, PersonFilter, matchesPerson, owner } from '../components/people'
import { usePrintConfirm } from '../components/usePrintConfirm'
import { isOpen, itemTotal, orderTotals, productCost, remainingPrint } from '../lib/calc'
import { fmtDate, fmtEur, fmtMinutes, norm, toInputDate } from '../lib/format'
import { STATUS_LABEL, STATUS_ORDER, itemState, type Order, type OrderItem, type OrderStatus } from '../types'
import { Button, ColorChip, Empty, Field, ItemStateControl, Modal, PageHeader, SearchInput, Segmented, StatusBadge, confirmAsk } from '../components/ui'

type Filter = 'aperti' | 'tutti' | 'da_incassare' | OrderStatus
type Sort = 'ordine_desc' | 'consegna_asc' | 'consegna_desc'

export default function Orders() {
  const { orders } = useData()
  const [params, setParams] = useSearchParams()
  const [filter, setFilter] = useState<Filter>((params.get('f') as Filter) || 'aperti')
  const [q, setQ] = useState(params.get('q') ?? '')
  const [who, setWho] = useState(params.get('chi') ?? '')
  const [sort, setSort] = useState<Sort>((params.get('sort') as Sort) || 'ordine_desc')
  const [editing, setEditing] = useState<Order | 'new' | null>(null)
  const [open, setOpen] = useState<string | null>(null)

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
  }), [orders, filter, q, who, sort])

  const sum = orderTotals(rows.filter((o) => o.status !== 'annullato').flatMap((o) => o.items))
  const syncParams = (f: Filter, w: string, s: Sort) => {
    const p: Record<string, string> = {}
    if (f !== 'aperti') p.f = f
    if (w) p.chi = w
    if (s !== 'ordine_desc') p.sort = s
    setParams(p, { replace: true })
  }
  const changeFilter = (f: Filter) => { setFilter(f); syncParams(f, who, sort) }
  const changeWho = (w: string) => { setWho(w); syncParams(filter, w, sort) }
  const changeSort = (s: Sort) => { setSort(s); syncParams(filter, who, s) }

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
          { value: 'aperti', label: 'Aperti' },
          { value: 'da_stampare', label: STATUS_LABEL.da_stampare },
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
        <div className="flex w-full flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-stone-500">In carico a</span>
          <PersonFilter value={who} onChange={changeWho} />
        </div>
      </div>

      {rows.length === 0 ? (
        <Empty action={<Button onClick={() => setEditing('new')}>Crea un ordine</Button>}>Nessun ordine in questa vista.</Empty>
      ) : (
        <div className="space-y-2">
          {rows.map((o) => (
            <OrderRow key={o.id} order={o} who={who} expanded={open === o.id} onToggle={() => setOpen(open === o.id ? null : o.id)} onEdit={() => setEditing(o)} />
          ))}
        </div>
      )}

      {editing && <OrderForm initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  )
}

function OrderRow({ order: o, who, expanded, onToggle, onEdit }: { order: Order; who: string; expanded: boolean; onToggle: () => void; onEdit: () => void }) {
  const { filamentById } = useData()
  const { maker } = useMe()
  const markPrinted = usePrintConfirm()
  const rem = remainingPrint(o)
  const profit = o.total - o.cost
  const delivery = o.deliveryDate?.toDate()
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const deliveryDay = delivery ? new Date(delivery.getFullYear(), delivery.getMonth(), delivery.getDate()) : null
  const late = !!(deliveryDay && isOpen(o) && deliveryDay < today)
  const dueToday = !!(deliveryDay && isOpen(o) && deliveryDay.getTime() === today.getTime())

  return (
    <div className="card overflow-hidden">
      <div className="flex items-stretch">
        {/* Clic ovunque per espandere; da tastiera si usa il pulsante col nome del cliente */}
        <div onClick={onToggle} className="grid min-w-0 flex-1 cursor-pointer gap-x-5 gap-y-2 py-3 pl-4 pr-2 text-left hover:bg-stone-50 sm:grid-cols-[minmax(140px,1fr)_minmax(0,2.2fr)_auto]">
          <div className="min-w-0">
            <button type="button" aria-expanded={expanded} className="block max-w-full truncate text-left font-medium">{o.customer}</button>
            <div className="text-xs text-stone-500">
              {fmtDate(o.date.toDate())}
              {rem.minutes > 0 && <> · ⏱ {fmtMinutes(rem.minutes)}</>}
            </div>
            <div className={`mt-0.5 text-xs font-medium ${late ? 'text-red-700' : dueToday ? 'text-amber-700' : delivery ? 'text-stone-600' : 'text-stone-400'}`}>
              {delivery ? `${late ? 'Consegna scaduta' : dueToday ? 'Consegna oggi' : 'Consegna'} · ${fmtDate(delivery)}` : 'Consegna da definire'}
            </div>
          </div>

          {/* Un rigo per articolo: chi ce l'ha in carico, cosa, colore, stato modificabile */}
          <div className="min-w-0">
          <ul className="space-y-1.5">
            {o.items.map((i, k) => (
              <li key={k} className={`flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-sm ${matchesPerson(i, who) ? '' : 'opacity-40'}`}>
                <span className="w-28 shrink-0"><PersonChip name={owner(i)} size="sm" /></span>
                <span className="min-w-0 truncate">
                  <b className="tabular">{i.qty}×</b> {i.name}{i.format && i.format !== 'Unico' ? ` ${i.format}` : ''}
                </span>
                <ColorChip filament={filamentById.get(i.filamentId)} name={i.color} small />
                <span className="cursor-default sm:ml-auto" onClick={(e) => e.stopPropagation()}>
                  <ItemStateControl label={`${i.name} ${i.color}`} value={itemState(i)} onChange={(s) => markPrinted([{ order: o, index: k }], s, maker)} />
                </span>
              </li>
            ))}
          </ul>
          {o.notes && (
            <p className="mt-2 whitespace-pre-line break-words rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-stone-700">
              <b className="font-medium">Note:</b> {o.notes}
            </p>
          )}
          </div>

          <div className="flex items-center justify-between gap-3 sm:flex-col sm:items-end sm:justify-start">
            <div className="text-right">
              <div className="font-semibold tabular">{fmtEur(o.total)}</div>
              <div className={`text-[11px] tabular ${o.paid ? 'text-emerald-700' : 'text-amber-700'}`}>{o.paid ? '✓ Pagato' : 'Da incassare'}</div>
            </div>
            <StatusBadge status={o.status} />
          </div>
        </div>
        <button onClick={onEdit} title="Modifica ordine" aria-label={`Modifica ordine di ${o.customer}`}
          className="flex shrink-0 items-center gap-1 border-l border-stone-100 px-3 text-sm text-stone-500 hover:bg-stone-100 hover:text-stone-900">
          ✎<span className="hidden lg:inline">Modifica</span>
        </button>
      </div>

      {expanded && (
        <div className="border-t border-stone-200 bg-stone-50/60 px-4 py-4">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="text-left text-xs text-stone-500">
                <tr>
                  <th className="pb-2 font-medium">Articolo</th>
                  <th className="pb-2 font-medium">Colore</th>
                  <th className="pb-2 text-right font-medium">Q.tà</th>
                  <th className="pb-2 text-right font-medium">Totale</th>
                  <th className="pb-2 pl-4 font-medium">In carico a</th>
                  <th className="pb-2 text-right font-medium">Stampa</th>
                </tr>
              </thead>
              <tbody>
                {o.items.map((i, idx) => (
                  <tr key={idx} className="border-t border-stone-200">
                    <td className="py-2">{i.name} <span className="text-stone-500">{i.format}</span>{!i.packaging && <span className="ml-1 text-xs text-stone-400">(senza confezione)</span>}</td>
                    <td className="py-2"><ColorChip filament={filamentById.get(i.filamentId)} name={i.color} small /></td>
                    <td className="py-2 text-right tabular">{i.qty}</td>
                    <td className="py-2 text-right tabular">{fmtEur(itemTotal(i))}</td>
                    <td className="py-2 pl-4">
                      <AssigneeSelect className="w-40 py-1 text-xs" value={i.assignee ?? i.printedBy} onChange={(v) => setItemAssignee(o, idx, v)} />
                    </td>
                    <td className="py-2 text-right">
                      <ItemStateControl label={`${i.name} ${i.color}`} value={itemState(i)} onChange={(s) => markPrinted([{ order: o, index: idx }], s, maker)} />
                      {i.printed && i.printedBy && <div className="mt-0.5 text-[11px] text-stone-500">da {i.printedBy}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-stone-600">
            <span>Costo {fmtEur(o.cost)}</span>
            <span className={profit < 0 ? 'text-red-600' : 'text-emerald-700'}>Guadagno <b>{fmtEur(profit)}</b></span>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <select className="input w-auto" value={o.status} onChange={(e) => updateOrder(o.id, { status: e.target.value as OrderStatus })}>
              {STATUS_ORDER.map((st) => <option key={st} value={st}>{STATUS_LABEL[st]}</option>)}
            </select>
            {o.items.some((i) => !i.printed) && (
              <Button variant="secondary" size="sm" onClick={() => markPrinted(o.items.map((_, index) => ({ order: o, index })), 'stampato', maker)}>Segna tutto stampato</Button>
            )}
            <Button variant="secondary" size="sm" onClick={() => updateOrder(o.id, { paid: !o.paid })}>{o.paid ? 'Segna non pagato' : '€ Segna pagato'}</Button>
            {o.status === 'pronto' && <Button size="sm" onClick={() => updateOrder(o.id, { status: 'consegnato' })}>✓ Consegnato</Button>}
            <Button variant="secondary" size="sm" className="ml-auto" onClick={onEdit}>✎ Modifica ordine</Button>
          </div>
        </div>
      )}
    </div>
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
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const customers = useMemo(() => [...new Set(orders.map((o) => o.customer))].sort(), [orders])
  const activeProducts = products.filter((p) => p.active !== false || items.some((i) => i.productId === p.id))

  /** Ricalcola i campi derivati dell'articolo a partire da prodotto e colore */
  const build = (productId: string, filamentId: string, base?: Partial<OrderItem>): OrderItem => {
    const p = productById.get(productId)!
    const f = filamentById.get(filamentId)
    const packaging = base?.packaging ?? true
    return {
      productId, name: p.name, format: p.format, filamentId, color: f?.name ?? '',
      qty: base?.qty ?? 1,
      unitPrice: base?.unitPrice ?? p.price,
      packaging,
      grams: p.grams, printMinutes: p.printMinutes,
      unitCost: productCost(p, f, settings, packaging).total,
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
    if (ch.filamentId !== undefined || ch.packaging !== undefined) return build(next.productId, next.filamentId, next)
    return next
  }))

  const t = orderTotals(items)

  const save = async () => {
    if (!customer.trim()) return setError('Inserisci il cliente')
    if (!items.length) return setError('Aggiungi almeno un articolo')
    setBusy(true)
    try {
      await saveOrder({
        id: initial?.id,
        date: Timestamp.fromDate(new Date(date + 'T12:00:00')),
        deliveryDate: deliveryDate ? Timestamp.fromDate(new Date(deliveryDate + 'T12:00:00')) : undefined,
        customer: customer.trim(), items, status, paid, notes: notes.trim(),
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
                <Field label="Prezzo €"><input className="input" inputMode="decimal" value={it.unitPrice} onChange={(e) => patch(idx, { unitPrice: Number(e.target.value.replace(',', '.')) || 0 })} /></Field>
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

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <Field label="Stato">
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value as OrderStatus)}>
            {STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
        </Field>
        <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} />Pagato</label>
        <Field label="Note" className="sm:col-span-3"><textarea className="input min-h-14" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
    </Modal>
  )
}
