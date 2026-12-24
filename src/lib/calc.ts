import type { Filament, Order, OrderItem, OrderStatus, Product, Settings, UnitCostBreakdown } from '../types'

export const costPerGram = (f?: Filament) => (f && f.spoolWeightG > 0 ? f.spoolCost / f.spoolWeightG : 0)

export interface CostBreakdown {
  filament: number
  energy: number
  maintenance: number
  packaging: number
  total: number
}

export const sumCostParts = (p: UnitCostBreakdown) => p.filament + p.energy + p.maintenance + p.packaging

/** Cambia solo la confezione, mantenendo i costi storici delle altre voci. */
export function withItemPackaging(i: OrderItem, packaging: boolean, packagingCost: number): OrderItem {
  if (i.packaging === packaging) return i
  if (i.costBreakdown) {
    const costBreakdown = { ...i.costBreakdown, packaging: packaging ? packagingCost : 0 }
    return { ...i, packaging, costBreakdown, unitCost: sumCostParts(costBreakdown) }
  }
  return { ...i, packaging, unitCost: Math.max(0, i.unitCost + (packaging ? packagingCost : -packagingCost)) }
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

/** Ricostruisce le voci storiche con le tariffe disponibili e le confronta con il costo salvato. */
export function itemCostDetails(i: OrderItem, filaments: Map<string, Filament>, products: Map<string, Product>, settings: Settings) {
  const f = filaments.get(i.filamentId)
  const { filament, energy, maintenance, packaging } = productCost({
    grams: i.grams, printMinutes: i.printMinutes, packagingCost: products.get(i.productId)?.packagingCost ?? 0,
  }, f, settings, i.packaging)
  const parts = i.costBreakdown ?? { filament, energy, maintenance, packaging }
  const difference = i.unitCost - sumCostParts(parts)
  const missingRates = !i.costBreakdown && ((i.grams > 0 && (!f || f.spoolWeightG <= 0))
    || (i.packaging && !products.has(i.productId)))
  const estimated = missingRates || Math.abs(difference) > 0.000001
  return { parts, difference, estimated, reconstructed: !i.costBreakdown && !estimated }
}

/** Ripartisce i costi per stampatore e il margine comune in centesimi. */
export function settlementReport(
  orders: Order[], filaments: Map<string, Filament>, products: Map<string, Product>, settings: Settings,
  makers: readonly [string, string],
) {
  const personal = makers.map((name) => ({ name, filament: 0, energy: 0, maintenance: 0 }))
  const rows: {
    order: Order; index: number; item: OrderItem; maker: string; person: number; parts: UnitCostBreakdown;
    estimated: boolean; reconstructed: boolean; difference: number; makerInferred: boolean
  }[] = []
  let revenue = 0, cost = 0, packaging = 0, unassigned = 0, detailedCost = 0
  const nameKey = (s: string) => s.trim().toLocaleLowerCase('it-IT')
  for (const order of orders) {
    if (!counts(order)) continue
    revenue += order.total
    cost += order.cost
    for (const [index, item] of order.items.entries()) {
      const maker = item.printedBy || item.assignee || ''
      const person = makers.findIndex((name) => nameKey(name) === nameKey(maker))
      const { parts, estimated, reconstructed, difference } = itemCostDetails(item, filaments, products, settings)
      const qty = item.qty
      detailedCost += sumCostParts(parts) * qty
      packaging += parts.packaging * qty
      if (person >= 0) {
        personal[person].filament += parts.filament * qty
        personal[person].energy += parts.energy * qty
        personal[person].maintenance += parts.maintenance * qty
      } else unassigned += (parts.filament + parts.energy + parts.maintenance) * qty
      const makerInferred = !item.printedBy && !!item.assignee && (item.printed || order.status === 'pronto' || order.status === 'consegnato')
      rows.push({ order, index, item, maker, person, parts, estimated, reconstructed, difference, makerInferred })
    }
  }
  const cents = (n: number) => Math.round((n + Number.EPSILON) * 100)
  const revenueCents = cents(revenue), costCents = cents(cost)
  const profitCents = revenueCents - costCents
  const firstShare = Math.floor(profitCents / 2)
  const shares = [firstShare, profitCents - firstShare]
  const people = personal.map((p, index) => {
    const filament = cents(p.filament), energy = cents(p.energy), maintenance = cents(p.maintenance)
    const expenses = filament + energy + maintenance
    return { name: p.name, filament: filament / 100, energy: energy / 100, maintenance: maintenance / 100,
      expenses: expenses / 100, share: shares[index] / 100, payout: (expenses + shares[index]) / 100 }
  })
  const reserveCents = costCents - personal.reduce((n, p) => n + cents(p.filament) + cents(p.energy) + cents(p.maintenance), 0)
  const packagingCents = cents(packaging), unassignedCents = cents(unassigned)
  const historicalCents = cents(cost - detailedCost)
  return {
    rows, people, revenue: revenueCents / 100, cost: costCents / 100, profit: profitCents / 100,
    reserve: reserveCents / 100, packaging: packagingCents / 100, unassigned: unassignedCents / 100,
    historicalDifference: historicalCents / 100,
    rounding: (reserveCents - packagingCents - unassignedCents - historicalCents) / 100,
  }
}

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
    i.unitCost.toFixed(6), i.costBreakdown ?? null, i.printed, !!i.printing, i.printedBy ?? '', i.assignee ?? '',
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
