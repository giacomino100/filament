import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  collection, deleteDoc, doc, increment, onSnapshot, orderBy, query, serverTimestamp, setDoc,
  Timestamp, writeBatch, getDoc,
} from 'firebase/firestore'
import { db } from './firebase'
import { DEFAULT_SETTINGS, type Filament, type Order, type OrderItem, type OrderStatus, type Product, type Settings } from './types'
import { orderTotals, productCost } from './lib/calc'
import { deletePhotoFile } from './lib/photos'
import seed from './seed/seed.json'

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
        setOrders(s.docs.map((d) => ({ id: d.id, ...d.data() }) as Order)), fail('orders')),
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
  await setDoc(doc(db, 'products', id), { ...clean(data), updatedAt: serverTimestamp() }, { merge: true })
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
  if (done > 0) return 'in_stampa'
  return status === 'pronto' ? 'da_stampare' : status
}

/**
 * Segna come stampati/non stampati alcuni articoli (anche di ordini diversi)
 * e aggiorna automaticamente le scorte di filamento e lo stato degli ordini.
 */
export async function setItemsPrinted(
  targets: { order: Order; index: number }[],
  printed: boolean,
  maker?: string,
) {
  const batch = writeBatch(db)
  const byOrder = new Map<string, { order: Order; items: OrderItem[] }>()
  const stockDelta = new Map<string, number>()

  for (const { order, index } of targets) {
    const entry = byOrder.get(order.id) ?? { order, items: order.items.map((i) => ({ ...i })) }
    byOrder.set(order.id, entry)
    const it = entry.items[index]
    if (!it || it.printed === printed) continue
    it.printed = printed
    if (printed && maker) it.printedBy = maker
    if (!printed) delete it.printedBy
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

export const saveSettings = (s: Settings) => setDoc(doc(db, 'settings', 'app'), s)

/* ----------------------------------------------------------------- accesso */

export const accessRef = doc(db, 'config', 'access')

export async function claimAccess(email: string) {
  await setDoc(accessRef, { emails: [email.toLowerCase()] })
}

export async function setMembers(emails: string[]) {
  await setDoc(accessRef, { emails: [...new Set(emails.map((e) => e.toLowerCase().trim()).filter(Boolean))] })
}

/* --------------------------------------------- importazione dal foglio Excel */

export async function importSeed() {
  const existing = await getDoc(doc(db, 'settings', 'app'))
  const settings = { ...DEFAULT_SETTINGS, ...(existing.data() as Partial<Settings> | undefined) }
  const batch = writeBatch(db)
  const fil = new Map<string, Filament>()
  for (const f of seed.filaments) {
    fil.set(f.id, f as Filament)
    batch.set(doc(db, 'filaments', f.id), { name: f.name, spoolCost: f.spoolCost, spoolWeightG: f.spoolWeightG, stockG: f.stockG })
  }
  const prod = new Map<string, Product>()
  for (const { id, ...p } of seed.products) {
    prod.set(id, { id, ...p } as unknown as Product)
    batch.set(doc(db, 'products', id), { ...p, updatedAt: serverTimestamp() })
  }
  for (const o of seed.orders) {
    const p = prod.get(o.productId)!
    const f = fil.get(o.filamentId)
    const item: OrderItem = {
      productId: p.id,
      name: p.name,
      format: p.format,
      filamentId: o.filamentId,
      color: f?.name ?? '',
      qty: o.qty,
      unitPrice: p.price,
      packaging: o.packaging,
      grams: p.grams,
      printMinutes: p.printMinutes,
      unitCost: productCost(p, f, settings, o.packaging).total,
      printed: !!o.printedBy,
      ...(o.printedBy ? { printedBy: o.printedBy } : {}),
    }
    const t = orderTotals([item])
    batch.set(doc(collection(db, 'orders')), {
      date: Timestamp.fromDate(new Date(o.date + 'T12:00:00')),
      customer: o.customer,
      items: [item],
      status: item.printed ? 'pronto' : 'da_stampare',
      paid: false,
      notes: o.notes,
      total: t.total,
      cost: t.cost,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  }
  if (!existing.exists()) batch.set(doc(db, 'settings', 'app'), DEFAULT_SETTINGS)
  await batch.commit()
}
