import type { Filament, Order, OrderItem, OrderStatus, Product, Settings } from '../types'

export const costPerGram = (f?: Filament) => (f && f.spoolWeightG > 0 ? f.spoolCost / f.spoolWeightG : 0)

export interface CostBreakdown {
  filament: number
  energy: number
  maintenance: number
  packaging: number
  total: number
}

/** Stesse formule del foglio "Prezzario" */
export function productCost(
  p: Pick<Product, 'grams' | 'printMinutes' | 'packagingCost'>,
  f: Filament | undefined,
  s: Settings,
  withPackaging = true,
): CostBreakdown {
  const filament = (p.grams || 0) * costPerGram(f)
  const energy = (p.printMinutes || 0) * s.energyCostPerMin
  const maintenance = (p.printMinutes || 0) * s.maintenanceCostPerMin
  const packaging = withPackaging ? p.packagingCost || 0 : 0
  return { filament, energy, maintenance, packaging, total: filament + energy + maintenance + packaging }
}

export const itemTotal = (i: OrderItem) => i.qty * i.unitPrice
export const itemCost = (i: OrderItem) => i.qty * i.unitCost

const roundMoney = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100

/** Il campo vuoto usa il prezzo calcolato. `null` indica un importo non valido. */
export function parseAgreedTotal(value: string): number | undefined | null {
  const text = value.trim()
  if (!text) return undefined
  if (!/^(?:\d+(?:[.,]\d{0,2})?|[.,]\d{1,2})$/.test(text)) return null
  const amount = Number(text.replace(',', '.'))
  return Number.isFinite(amount) && Number.isSafeInteger(Math.round(amount * 100)) ? amount : null
}

export function orderTotals(items: OrderItem[], agreedTotal?: number) {
  const calculatedTotal = roundMoney(items.reduce((a, i) => a + itemTotal(i), 0))
  const total = agreedTotal ?? calculatedTotal
  const cost = items.reduce((a, i) => a + itemCost(i), 0)
  return { calculatedTotal, total, cost, profit: total - cost }
}

/** Ripartisce il prezzo pattuito tra gli articoli per i riepiloghi per prodotto. */
export function allocatedItemTotals(items: OrderItem[], agreedTotal?: number): number[] {
  if (!items.length) return []
  const { total } = orderTotals(items, agreedTotal)
  const prices = items.map((i) => Math.max(0, itemTotal(i)))
  const weights = prices.some((p) => p > 0) ? prices : items.map((i) => Math.max(0, i.qty))
  const sum = weights.reduce((a, n) => a + n, 0)
  if (!sum) return items.map(() => 0)
  let cumulative = 0
  let assignedCents = 0
  return weights.map((weight) => {
    cumulative += weight
    const cents = Math.round(Math.round(total * 100) * cumulative / sum)
    const amount = (cents - assignedCents) / 100
    assignedCents = cents
    return amount
  })
}

/**
 * Stato dell'ordine ricavato dai suoi articoli. Solo "consegnato" e "annullato"
 * sono decisi a mano sull'intero ordine e restano come sono.
 */
export function orderStatus(current: OrderStatus, items: OrderItem[]): OrderStatus {
  if (current === 'consegnato' || current === 'annullato') return current
  if (items.length && items.every((i) => i.printed)) return 'pronto'
  return items.some((i) => i.printed || i.printing) ? 'in_stampa' : 'da_stampare'
}

/** Unisce le righe uguali in tutto (stato, persona, confezione, prezzo...) tranne la quantità */
export function mergeItems(items: OrderItem[]): OrderItem[] {
  const key = (i: OrderItem) => JSON.stringify([
    i.productId, i.name, i.format, i.filamentId, i.color, i.unitPrice, i.packaging, i.grams, i.printMinutes,
    i.unitCost.toFixed(6), i.printed, !!i.printing, i.printedBy ?? '', i.assignee ?? '',
  ])
  const merged = new Map<string, OrderItem>()
  for (const i of items) {
    const same = merged.get(key(i))
    if (same) same.qty += i.qty
    else merged.set(key(i), { ...i })
  }
  return [...merged.values()]
}

/** Ordine ancora da preparare: i pronti hanno una vista separata e non sono più "aperti". */
export const isOpen = (o: Order) => o.status === 'da_stampare' || o.status === 'in_stampa'

/** Ordine completato ma non ancora consegnato al cliente. */
export const isReadyForDelivery = (o: Order) => o.status === 'pronto'

/** La scadenza resta attiva finché l'ordine non è consegnato o annullato. */
export const isUndelivered = (o: Order) => o.status !== 'consegnato' && o.status !== 'annullato'
export const counts = (o: Order) => o.status !== 'annullato'

export function remainingPrint(o: Order) {
  let minutes = 0
  let grams = 0
  for (const i of o.items) {
    if (i.printed) continue
    minutes += i.printMinutes * i.qty
    grams += i.grams * i.qty
  }
  return { minutes, grams }
}
