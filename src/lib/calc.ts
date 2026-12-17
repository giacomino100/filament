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

export function orderTotals(items: OrderItem[]) {
  const total = items.reduce((a, i) => a + itemTotal(i), 0)
  const cost = items.reduce((a, i) => a + itemCost(i), 0)
  return { total, cost, profit: total - cost }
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

export const isOpen = (o: Order) => o.status !== 'consegnato' && o.status !== 'annullato'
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
