import type { Filament, OrderItem } from '../types'

/**
 * Ripartizione del costo delle bobine: chi paga contro chi consuma.
 *
 * - Ognuno ha pagato le bobine registrate a suo nome.
 * - Ognuno ha consumato il filamento dei pezzi che ha stampato (chi l'ha stampato,
 *   altrimenti chi lo aveva in carico), valutato al prezzo medio d'acquisto di quel
 *   filamento. Senza acquisti registrati si usa il prezzo della scheda filamento.
 * - Saldo = pagato + rimborsi dati − rimborsi ricevuti − consumato.
 *   Chi ha saldo negativo ha usato filamento pagato da altri e deve la differenza.
 *
 * Contano anche i pezzi stampati di ordini annullati: il filamento è stato usato comunque.
 */

type SplitItem = Pick<OrderItem, 'filamentId' | 'grams' | 'qty' | 'printed' | 'printedBy' | 'assignee'>

export interface SplitInput {
  orders: { date: Date; items: SplitItem[] }[]
  purchases: { date: Date; filamentId: string; paidBy: string; cost: number; grams: number }[]
  settlements: { date: Date; from: string; to: string; amount: number }[]
  filaments: Pick<Filament, 'id' | 'spoolCost' | 'spoolWeightG'>[]
  /** Persone del team, nell'ordine in cui mostrarle */
  people: string[]
  /** Conta solo ordini, acquisti e rimborsi da questa data in poi */
  from?: Date
}

export interface PersonSplit {
  name: string
  paid: number
  consumed: number
  consumedG: number
  /** Rimborsi dati ad altri */
  sent: number
  /** Rimborsi ricevuti da altri */
  received: number
  balance: number
}

export interface Transfer {
  from: string
  to: string
  amount: number
}

export interface CostSplit {
  people: PersonSplit[]
  /** Filamento stampato senza persona: non attribuito a nessuno */
  unassigned: { grams: number; cost: number }
  /** Debito che nessun credito copre: consumo di filamento non registrato tra gli acquisti */
  uncovered: number
  /** Rimborsi da fare per pareggiare */
  transfers: Transfer[]
  /** Prezzo al grammo usato per ogni filamento */
  pricePerGram: Map<string, number>
}

const cents = (n: number) => Math.round((n + Number.EPSILON) * 100)
const money = (n: number) => cents(n) / 100

export function splitCosts({ orders, purchases, settlements, filaments, people, from }: SplitInput): CostSplit {
  const since = from?.getTime() ?? -Infinity
  const inRange = <T extends { date: Date }>(l: T[]) => l.filter((x) => x.date.getTime() >= since)
  const buys = inRange(purchases)

  // prezzo medio pagato per ogni filamento
  const bought = new Map<string, { cost: number; grams: number }>()
  for (const p of buys) {
    const b = bought.get(p.filamentId) ?? { cost: 0, grams: 0 }
    b.cost += p.cost
    b.grams += p.grams
    bought.set(p.filamentId, b)
  }
  const pricePerGram = new Map<string, number>()
  // stesso calcolo di costPerGram (calc.ts), senza importarlo: i test caricano questo file da solo
  for (const f of filaments) pricePerGram.set(f.id, f.spoolWeightG > 0 ? f.spoolCost / f.spoolWeightG : 0)
  for (const [id, b] of bought) if (b.grams > 0) pricePerGram.set(id, b.cost / b.grams)

  const byName = new Map<string, PersonSplit>()
  const person = (name: string) => {
    let p = byName.get(name)
    if (!p) byName.set(name, (p = { name, paid: 0, consumed: 0, consumedG: 0, sent: 0, received: 0, balance: 0 }))
    return p
  }
  for (const name of people) person(name)

  for (const p of buys) person(p.paidBy).paid += p.cost

  const unassigned = { grams: 0, cost: 0 }
  for (const o of inRange(orders)) {
    for (const i of o.items) {
      if (!i.printed) continue
      const grams = (i.grams || 0) * (i.qty || 0)
      const cost = grams * (pricePerGram.get(i.filamentId) ?? 0)
      const who = i.printedBy || i.assignee
      if (who) {
        const p = person(who)
        p.consumedG += grams
        p.consumed += cost
      } else {
        unassigned.grams += grams
        unassigned.cost += cost
      }
    }
  }

  for (const s of inRange(settlements)) {
    person(s.from).sent += s.amount
    person(s.to).received += s.amount
  }

  const list = [...byName.values()].map((p) => ({
    ...p,
    paid: money(p.paid),
    consumed: money(p.consumed),
    sent: money(p.sent),
    received: money(p.received),
    balance: money(p.paid + p.sent - p.received - p.consumed),
  }))

  // abbina chi deve a chi ha credito, dal debito più grande
  const debtors = list.filter((p) => p.balance < 0).map((p) => ({ name: p.name, left: -cents(p.balance) })).sort((a, b) => b.left - a.left)
  const creditors = list.filter((p) => p.balance > 0).map((p) => ({ name: p.name, left: cents(p.balance) })).sort((a, b) => b.left - a.left)
  const transfers: Transfer[] = []
  for (const d of debtors) {
    for (const c of creditors) {
      if (!d.left) break
      const amount = Math.min(d.left, c.left)
      if (!amount) continue
      transfers.push({ from: d.name, to: c.name, amount: amount / 100 })
      d.left -= amount
      c.left -= amount
    }
  }
  const uncovered = debtors.reduce((a, d) => a + d.left, 0) / 100

  return { people: list, unassigned: { grams: unassigned.grams, cost: money(unassigned.cost) }, uncovered, transfers, pricePerGram }
}
