import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  collection, deleteDoc, deleteField, doc, increment, onSnapshot, orderBy, query, serverTimestamp, setDoc,
  writeBatch,
} from 'firebase/firestore'
import { db } from './firebase'
import {
  DEFAULT_SETTINGS, itemState, type Filament, type ItemState, type ItemTarget, type Order, type OrderItem, type Product,
  type Settings, type SpoolPurchase, type SpoolRefund, type UnitCostBreakdown,
} from './types'
import { mergeItems, orderStatus, orderTotals, sumCostParts, withItemPackaging } from './lib/calc'
import { deletePhotoFile } from './lib/photos'

interface Data {
  loading: boolean
  error: string
  filaments: Filament[]
  products: Product[]
  orders: Order[]
  purchases: SpoolPurchase[]
  refunds: SpoolRefund[]
  settings: Settings
  filamentById: Map<string, Filament>
  productById: Map<string, Product>
}

const Ctx = createContext<Data | null>(null)

/**
 * Lo stato dell'ordine segue sempre gli articoli. Gli ordini vecchi messi "In stampa"
 * per intero, senza stato sui singoli articoli, hanno tutti gli articoli in stampa.
 */
const withStatus = (o: Order): Order => {
  const legacy = o.status === 'in_stampa' && !o.items.some((i) => i.printed || i.printing)
  const items = legacy ? o.items.map((i) => ({ ...i, printing: true })) : o.items
  return { ...o, items, status: orderStatus(o.status, items) }
}

export function DataProvider({ children }: { children: ReactNode }) {
  const [filaments, setFilaments] = useState<Filament[] | null>(null)
  const [products, setProducts] = useState<Product[] | null>(null)
  const [orders, setOrders] = useState<Order[] | null>(null)
  const [purchases, setPurchases] = useState<SpoolPurchase[] | null>(null)
  const [refunds, setRefunds] = useState<SpoolRefund[] | null>(null)
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [error, setError] = useState('')

  useEffect(() => {
    const fail = (what: string) => (e: Error & { code?: string }) => {
      console.error(`Lettura ${what} fallita`, e)
      setError(`Impossibile leggere "${what}": ${e.code ?? ''} ${e.message}`)
    }
    const unsubs = [
      onSnapshot(query(collection(db, 'filaments'), orderBy('name')), (s) =>
        setFilaments(s.docs.map((d) => ({ id: d.id, ...d.data() }) as Filament)), fail('filaments')),
      onSnapshot(query(collection(db, 'products'), orderBy('name')), (s) =>
        setProducts(s.docs.map((d) => ({ photos: [], filamentIds: [], notes: '', active: true, id: d.id, ...d.data() }) as unknown as Product)), fail('products')),
      onSnapshot(query(collection(db, 'orders'), orderBy('date', 'desc')), (s) =>
        setOrders(s.docs.map((d) => withStatus({ id: d.id, ...d.data() } as Order))), fail('orders')),
      onSnapshot(query(collection(db, 'purchases'), orderBy('date', 'desc')), (s) =>
        setPurchases(s.docs.map((d) => ({ id: d.id, ...d.data() }) as SpoolPurchase)), fail('purchases')),
      onSnapshot(query(collection(db, 'refunds'), orderBy('date', 'desc')), (s) =>
        setRefunds(s.docs.map((d) => ({ id: d.id, ...d.data() }) as SpoolRefund)), fail('refunds')),
      onSnapshot(doc(db, 'settings', 'app'), (s) => setSettings({ ...DEFAULT_SETTINGS, ...(s.data() as Partial<Settings>) }), fail('settings')),
    ]
    return () => unsubs.forEach((u) => u())
  }, [])

  const value = useMemo<Data>(() => {
    const f = filaments ?? []
    const p = products ?? []
    return {
      loading: !filaments || !products || !orders || !purchases || !refunds,
      error,
      filaments: f,
      products: p,
      orders: orders ?? [],
      purchases: purchases ?? [],
      refunds: refunds ?? [],
      settings,
      filamentById: new Map(f.map((x) => [x.id, x])),
      productById: new Map(p.map((x) => [x.id, x])),
    }
  }, [filaments, products, orders, purchases, refunds, settings, error])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useData() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useData fuori da DataProvider')
  return v
}

/* ---------------------------------------------------------------- scritture */

const clean = <T extends object>(o: T) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T

export const newId = (col: string) => doc(collection(db, col)).id

export async function saveFilament({ id, ...data }: Filament) {
  await setDoc(doc(db, 'filaments', id || newId('filaments')), clean(data), { merge: true })
}
export const deleteFilament = (id: string) => deleteDoc(doc(db, 'filaments', id))

export async function saveProduct({ id, ...data }: Product) {
  const rest = clean(data) as Record<string, unknown>
  delete rest.legacyCodes
  await setDoc(doc(db, 'products', id), { ...rest, legacyCodes: deleteField(), updatedAt: serverTimestamp() }, { merge: true })
}

export async function deleteProduct(p: Product) {
  await Promise.all(p.photos.map((ph) => deletePhotoFile(ph.path)))
  await deleteDoc(doc(db, 'products', p.id))
}

export { deletePhotoFile, uploadProductPhoto } from './lib/photos'

/** Grammi di filamento già consumati (articoli stampati), per filamento */
function printedGrams(items: OrderItem[]) {
  const m = new Map<string, number>()
  for (const i of items) if (i.printed) m.set(i.filamentId, (m.get(i.filamentId) ?? 0) + i.grams * i.qty)
  return m
}

/**
 * Crea o modifica un ordine. In modifica, se cambiano articoli già stampati
 * (quantità, colore, prodotto, articolo rimosso) le scorte di filamento vengono riallineate.
 */
export async function saveOrder(o: Omit<Order, 'id' | 'total' | 'cost'> & { id?: string }, previous?: Order) {
  const { id, ...data } = o
  const totals = orderTotals(data.items, data.agreedTotal)
  const isNew = !id
  const batch = writeBatch(db)
  batch.set(
    doc(db, 'orders', id || newId('orders')),
    {
      ...clean(data),
      // senza data di consegna il campo va tolto (il merge lo lascerebbe)
      deliveryDate: data.deliveryDate ?? deleteField(),
      agreedTotal: data.agreedTotal ?? deleteField(),
      items: data.items.map(clean),
      status: orderStatus(data.status, data.items),
      total: totals.total,
      cost: totals.cost,
      updatedAt: serverTimestamp(),
      ...(isNew ? { createdAt: serverTimestamp() } : {}),
    },
    { merge: true },
  )
  const before = printedGrams(previous?.items ?? [])
  const after = printedGrams(data.items)
  for (const fid of new Set([...before.keys(), ...after.keys()])) {
    const delta = (before.get(fid) ?? 0) - (after.get(fid) ?? 0)
    if (delta && fid) batch.update(doc(db, 'filaments', fid), { stockG: increment(delta) })
  }
  await batch.commit()
}

export const deleteOrder = (id: string) => deleteDoc(doc(db, 'orders', id))

export const updateOrder = (id: string, patch: Partial<Order>) =>
  setDoc(doc(db, 'orders', id), { ...patch, updatedAt: serverTimestamp() }, { merge: true })

/**
 * Cambia lo stato di alcuni articoli (anche di ordini diversi) e aggiorna
 * automaticamente lo stato degli ordini. Le scorte di filamento cambiano solo
 * quando un articolo diventa stampato o smette di esserlo.
 * Se si spostano solo alcuni pezzi, la riga si divide; le righe tornate uguali si riuniscono.
 */
export async function setItemsState(targets: ItemTarget[], state: ItemState, maker?: string) {
  const printed = state === 'stampato'
  const batch = writeBatch(db)
  // ogni riga dell'ordine è un elenco: diventa di due parti quando si divide
  const byOrder = new Map<string, { order: Order; rows: OrderItem[][] }>()
  const stockDelta = new Map<string, number>()

  for (const { order, index, qty } of targets) {
    const entry = byOrder.get(order.id) ?? { order, rows: order.items.map((i) => [{ ...i }]) }
    byOrder.set(order.id, entry)
    let it = entry.rows[index]?.[0]
    if (!it || itemState(it) === state) continue
    if (qty !== undefined && qty < it.qty) {
      if (qty < 1) continue
      it.qty -= qty
      it = { ...it, qty }
      entry.rows[index].push(it)
    }
    if (state === 'in_stampa') it.printing = true
    else delete it.printing
    if (it.printed === printed) continue
    it.printed = printed
    if (printed) {
      // chi stampa: il responsabile dell'articolo, altrimenti chi lo segna
      const who = it.assignee || maker
      if (who) it.printedBy = who
      if (!it.assignee && maker) it.assignee = maker
    } else delete it.printedBy
    const g = it.grams * it.qty * (printed ? -1 : 1)
    stockDelta.set(it.filamentId, (stockDelta.get(it.filamentId) ?? 0) + g)
  }

  for (const { order, rows } of byOrder.values()) {
    const items = mergeItems(rows.flat())
    batch.update(doc(db, 'orders', order.id), {
      items: items.map(clean),
      status: orderStatus(order.status, items),
      updatedAt: serverTimestamp(),
    })
  }
  for (const [fid, delta] of stockDelta) {
    if (delta) batch.update(doc(db, 'filaments', fid), { stockG: increment(delta) })
  }
  await batch.commit()
}

/* ------------------------------------------------- ripartizione bobine */

/** Grammi che un acquisto ha aggiunto alle scorte, per filamento */
const purchaseStock = (p?: Pick<SpoolPurchase, 'filamentId' | 'grams' | 'addedToStock'>) =>
  p?.addedToStock && p.filamentId ? [[p.filamentId, p.grams] as const] : []

/**
 * Crea o modifica un acquisto di bobine. Se l'acquisto aggiunge i grammi alle scorte,
 * in modifica le scorte vengono riallineate (grammi o filamento cambiati, spunta tolta).
 */
export async function savePurchase({ id, ...data }: SpoolPurchase, previous?: SpoolPurchase) {
  const batch = writeBatch(db)
  batch.set(doc(db, 'purchases', id || newId('purchases')), { ...clean(data), notes: data.notes ?? deleteField() }, { merge: true })
  const delta = new Map<string, number>()
  for (const [fid, g] of purchaseStock(previous)) delta.set(fid, (delta.get(fid) ?? 0) - g)
  for (const [fid, g] of purchaseStock(data)) delta.set(fid, (delta.get(fid) ?? 0) + g)
  for (const [fid, g] of delta) if (g) batch.update(doc(db, 'filaments', fid), { stockG: increment(g) })
  await batch.commit()
}

/** Elimina un acquisto e toglie dalle scorte i grammi che aveva aggiunto */
export async function deletePurchase(p: SpoolPurchase) {
  const batch = writeBatch(db)
  batch.delete(doc(db, 'purchases', p.id))
  for (const [fid, g] of purchaseStock(p)) batch.update(doc(db, 'filaments', fid), { stockG: increment(-g) })
  await batch.commit()
}

export const saveRefund = ({ id, ...data }: SpoolRefund) =>
  setDoc(doc(db, 'refunds', id || newId('refunds')), { ...clean(data), notes: data.notes ?? deleteField() }, { merge: true })
export const deleteRefund = (id: string) => deleteDoc(doc(db, 'refunds', id))

/** Salva i parametri senza toccare il collegamento account → nome */
export const saveSettings = ({ memberMakers: _ignored, ...s }: Settings) =>
  setDoc(doc(db, 'settings', 'app'), s, { merge: true })

/** Collega un account Google a un nome del team */
export const saveMemberMaker = (email: string, name: string) =>
  setDoc(doc(db, 'settings', 'app'), { memberMakers: { [email.toLowerCase()]: name } }, { merge: true })

/**
 * Modifica un articolo, o solo `qty` dei suoi pezzi: in quel caso la riga si divide.
 * Le righe tornate uguali si riuniscono; totali e stato dell'ordine vengono ricalcolati.
 */
async function changeItem(order: Order, index: number, change: (i: OrderItem) => OrderItem, qty?: number) {
  const items = order.items.flatMap((i, k) => {
    if (k !== index) return [{ ...i }]
    if (qty !== undefined && qty >= 1 && qty < i.qty) return [{ ...i, qty: i.qty - qty }, change({ ...i, qty })]
    return [change({ ...i })]
  })
  const merged = mergeItems(items).map(clean)
  const { total, cost } = orderTotals(merged, order.agreedTotal)
  await updateOrder(order.id, { items: merged, total, cost, status: orderStatus(order.status, merged) })
}

/** Cambia il responsabile di un articolo (o di `qty` suoi pezzi) */
export const setItemAssignee = (order: Order, index: number, assignee: string, qty?: number) =>
  changeItem(order, index, ({ assignee: _old, ...rest }) => (assignee ? { ...rest, assignee } : rest), qty)

/**
 * Articolo (o `qty` suoi pezzi) con o senza confezione. Cambia solo la parte di costo
 * della confezione: il resto resta quello salvato quando è stato creato l'ordine.
 */
export const setItemPackaging = (order: Order, index: number, packaging: boolean, packagingCost: number, qty?: number) =>
  changeItem(order, index, (i) => withItemPackaging(i, packaging, packagingCost), qty)

/** Corregge l'attribuzione usata per il rimborso dello stampatore. */
export const setItemSettlementMaker = (order: Order, index: number, maker: string) =>
  updateOrder(order.id, { items: order.items.map((i, k) => {
    if (k !== index) return i
    const { printedBy: _printedBy, assignee: _assignee, ...rest } = i
    if (!maker) return rest
    return i.printed || order.status === 'pronto' || order.status === 'consegnato'
      ? { ...rest, printedBy: maker, ...(i.assignee ? { assignee: i.assignee } : {}) }
      : { ...rest, assignee: maker }
  }).map(clean) })

/** Il dettaglio storico deve sommare al costo unitario già registrato. */
export const setItemCostBreakdown = (order: Order, index: number, parts: UnitCostBreakdown) => {
  const item = order.items[index]
  if (!item || Object.values(parts).some((n) => !Number.isFinite(n) || n < 0) || Math.abs(sumCostParts(parts) - item.unitCost) > 0.000001)
    return Promise.reject(new Error('Il dettaglio deve coincidere con il costo unitario registrato.'))
  return updateOrder(order.id, { items: order.items.map((i, k) => k === index ? { ...i, costBreakdown: parts } : i).map(clean) })
}

/* ----------------------------------------------------------------- accesso */

export const accessRef = doc(db, 'config', 'access')

export async function claimAccess(email: string) {
  await setDoc(accessRef, { emails: [email.toLowerCase()] })
}

export async function setMembers(emails: string[]) {
  await setDoc(accessRef, { emails: [...new Set(emails.map((e) => e.toLowerCase().trim()).filter(Boolean))] })
}
