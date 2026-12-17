import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  collection, deleteDoc, deleteField, doc, increment, onSnapshot, orderBy, query, serverTimestamp, setDoc,
  writeBatch,
} from 'firebase/firestore'
import { db } from './firebase'
import { DEFAULT_SETTINGS, itemState, type Filament, type ItemState, type Order, type OrderItem, type OrderStatus, type Product, type Settings } from './types'
import { orderTotals } from './lib/calc'
import { deletePhotoFile } from './lib/photos'

interface Data {
  loading: boolean
  error: string
  filaments: Filament[]
  products: Product[]
  orders: Order[]
  settings: Settings
  filamentById: Map<string, Filament>
  productById: Map<string, Product>
}

const Ctx = createContext<Data | null>(null)

/**
 * Ordini messi "In stampa" per intero, senza stato sui singoli articoli:
 * tutti gli articoli risultano in stampa.
 */
const withItemStates = (o: Order): Order =>
  o.status === 'in_stampa' && !o.items.some((i) => i.printed || i.printing)
    ? { ...o, items: o.items.map((i) => ({ ...i, printing: true })) }
    : o

export function DataProvider({ children }: { children: ReactNode }) {
  const [filaments, setFilaments] = useState<Filament[] | null>(null)
  const [products, setProducts] = useState<Product[] | null>(null)
  const [orders, setOrders] = useState<Order[] | null>(null)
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
        setOrders(s.docs.map((d) => withItemStates({ id: d.id, ...d.data() } as Order))), fail('orders')),
      onSnapshot(doc(db, 'settings', 'app'), (s) => setSettings({ ...DEFAULT_SETTINGS, ...(s.data() as Partial<Settings>) }), fail('settings')),
    ]
    return () => unsubs.forEach((u) => u())
  }, [])

  const value = useMemo<Data>(() => {
    const f = filaments ?? []
    const p = products ?? []
    return {
      loading: !filaments || !products || !orders,
      error,
      filaments: f,
      products: p,
      orders: orders ?? [],
      settings,
      filamentById: new Map(f.map((x) => [x.id, x])),
      productById: new Map(p.map((x) => [x.id, x])),
    }
  }, [filaments, products, orders, settings, error])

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
  const totals = orderTotals(data.items)
  const isNew = !id
  const batch = writeBatch(db)
  batch.set(
    doc(db, 'orders', id || newId('orders')),
    {
      ...clean(data),
      // senza data di consegna il campo va tolto (il merge lo lascerebbe)
      deliveryDate: data.deliveryDate ?? deleteField(),
      items: data.items.map(clean),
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

function autoStatus(status: OrderStatus, items: OrderItem[]): OrderStatus {
  if (status === 'consegnato' || status === 'annullato') return status
  const done = items.filter((i) => i.printed).length
  if (done === items.length && items.length) return 'pronto'
  return done > 0 || items.some((i) => i.printing) ? 'in_stampa' : 'da_stampare'
}

/**
 * Cambia lo stato di alcuni articoli (anche di ordini diversi) e aggiorna
 * automaticamente lo stato degli ordini. Le scorte di filamento cambiano solo
 * quando un articolo diventa stampato o smette di esserlo.
 */
export async function setItemsState(
  targets: { order: Order; index: number }[],
  state: ItemState,
  maker?: string,
) {
  const printed = state === 'stampato'
  const batch = writeBatch(db)
  const byOrder = new Map<string, { order: Order; items: OrderItem[] }>()
  const stockDelta = new Map<string, number>()

  for (const { order, index } of targets) {
    const entry = byOrder.get(order.id) ?? { order, items: order.items.map((i) => ({ ...i })) }
    byOrder.set(order.id, entry)
    const it = entry.items[index]
    if (!it || itemState(it) === state) continue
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

  for (const { order, items } of byOrder.values()) {
    batch.update(doc(db, 'orders', order.id), {
      items: items.map(clean),
      status: autoStatus(order.status, items),
      updatedAt: serverTimestamp(),
    })
  }
  for (const [fid, delta] of stockDelta) {
    if (delta) batch.update(doc(db, 'filaments', fid), { stockG: increment(delta) })
  }
  await batch.commit()
}

/** Salva i parametri senza toccare il collegamento account → nome */
export const saveSettings = ({ memberMakers: _ignored, ...s }: Settings) =>
  setDoc(doc(db, 'settings', 'app'), s, { merge: true })

/** Collega un account Google a un nome del team */
export const saveMemberMaker = (email: string, name: string) =>
  setDoc(doc(db, 'settings', 'app'), { memberMakers: { [email.toLowerCase()]: name } }, { merge: true })

/** Cambia il responsabile di un articolo */
export async function setItemAssignee(order: Order, index: number, assignee: string) {
  const items = order.items.map((i, k) => {
    if (k !== index) return clean({ ...i })
    const { assignee: _old, ...rest } = i
    return clean(assignee ? { ...rest, assignee } : rest)
  })
  await updateOrder(order.id, { items })
}

/** Assegna più articoli (anche di ordini diversi) alla stessa persona */
export async function setItemsAssignee(targets: { order: Order; index: number }[], assignee: string) {
  const byOrder = new Map<string, { order: Order; indexes: Set<number> }>()
  for (const { order, index } of targets) {
    const entry = byOrder.get(order.id) ?? { order, indexes: new Set<number>() }
    entry.indexes.add(index)
    byOrder.set(order.id, entry)
  }
  const batch = writeBatch(db)
  for (const { order, indexes } of byOrder.values()) {
    const items = order.items.map((i, k) => {
      if (!indexes.has(k)) return clean({ ...i })
      const { assignee: _old, ...rest } = i
      return clean(assignee ? { ...rest, assignee } : rest)
    })
    batch.update(doc(db, 'orders', order.id), { items, updatedAt: serverTimestamp() })
  }
  await batch.commit()
}

/* ----------------------------------------------------------------- accesso */

export const accessRef = doc(db, 'config', 'access')

export async function claimAccess(email: string) {
  await setDoc(accessRef, { emails: [email.toLowerCase()] })
}

export async function setMembers(emails: string[]) {
  await setDoc(accessRef, { emails: [...new Set(emails.map((e) => e.toLowerCase().trim()).filter(Boolean))] })
}
