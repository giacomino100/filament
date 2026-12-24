import type { Filament, OrderItem } from '../types'

/**
 * Bobine: chi stampa con il filamento di un altro, glielo paga.
 *
 * Ogni filamento può avere un proprietario (chi ha comprato quelle bobine); senza
 * proprietario è comune e non crea debiti. Per ogni pezzo stampato con il filamento di
 * un altro, chi l'ha stampato (altrimenti chi lo aveva in carico) deve al proprietario
 * grammi × quantità × costo al grammo della scheda filamento.
 * Saldo = quanto gli altri hanno usato del suo − quanto ha usato degli altri
 *       + rimborsi dati − rimborsi ricevuti.
 *
 * Contano anche i pezzi stampati di ordini annullati: il filamento è stato usato comunque.
 */

type SplitItem = Pick<OrderItem, 'filamentId' | 'grams' | 'qty' | 'printed' | 'printedBy' | 'assignee'>

export interface SplitInput {
  orders: { date: Date; items: SplitItem[] }[]
  refunds: { date: Date; from: string; to: string; amount: number }[]
  filaments: Pick<Filament, 'id' | 'spoolCost' | 'spoolWeightG' | 'owner'>[]
  /** Persone del team, nell'ordine in cui mostrarle */
  people: string[]
  /** Conta solo ordini e rimborsi da questa data in poi */
  from?: Date
}

export interface PersonSplit {
  name: string
  /** Filamento degli altri usato da questa persona */
  usedOthers: number
  usedOthersG: number
  /** Filamento di questa persona usato dagli altri */
  lent: number
  lentG: number
  /** Rimborsi dati ad altri */
  sent: number
  /** Rimborsi ricevuti da altri */
  received: number
  balance: number
}

/** Filamento di `owner` usato da `user`, per filamento */
export interface Usage {
  user: string
  owner: string
  filamentId: string
  grams: number
  cost: number
}

export interface Transfer {
  from: string
  to: string
  amount: number
}

export interface CostSplit {
  people: PersonSplit[]
  usages: Usage[]
  /** Pezzi stampati con un filamento con proprietario ma senza persona: non attribuiti */
  unassigned: { grams: number; cost: number }
  /** Rimborsi da fare per pareggiare */
  transfers: Transfer[]
}

const cents = (n: number) => Math.round((n + Number.EPSILON) * 100)
const money = (n: number) => cents(n) / 100
const key = (s: string) => s.trim().toLocaleLowerCase('it-IT')

export function splitCosts({ orders, refunds, filaments, people, from }: SplitInput): CostSplit {
  const since = from?.getTime() ?? -Infinity
  const inRange = <T extends { date: Date }>(l: T[]) => l.filter((x) => x.date.getTime() >= since)
  const filamentById = new Map(filaments.map((f) => [f.id, f]))

  // stesso nome scritto in modi diversi ("giacomo ", "Giacomo") = stessa persona
  const byKey = new Map<string, PersonSplit>()
  const person = (name: string) => {
    let p = byKey.get(key(name))
    if (!p) byKey.set(key(name), (p = { name: name.trim(), usedOthers: 0, usedOthersG: 0, lent: 0, lentG: 0, sent: 0, received: 0, balance: 0 }))
    return p
  }
  for (const name of people) person(name)

  const usages = new Map<string, Usage>()
  const unassigned = { grams: 0, cost: 0 }
  for (const o of inRange(orders)) {
    for (const i of o.items) {
      if (!i.printed) continue
      const f = filamentById.get(i.filamentId)
      if (!f?.owner) continue
      const grams = (i.grams || 0) * (i.qty || 0)
      // stesso calcolo di costPerGram (calc.ts), senza importarlo: i test caricano questo file da solo
      const cost = grams * (f.spoolWeightG > 0 ? f.spoolCost / f.spoolWeightG : 0)
      const who = i.printedBy || i.assignee
      if (!who) {
        unassigned.grams += grams
        unassigned.cost += cost
        continue
      }
      const user = person(who)
      const owner = person(f.owner)
      if (user === owner) continue
      user.usedOthers += cost
      user.usedOthersG += grams
      owner.lent += cost
      owner.lentG += grams
      const k = `${user.name}\n${owner.name}\n${f.id}`
      const u = usages.get(k) ?? { user: user.name, owner: owner.name, filamentId: f.id, grams: 0, cost: 0 }
      u.grams += grams
      u.cost += cost
      usages.set(k, u)
    }
  }

  for (const r of inRange(refunds)) {
    person(r.from).sent += r.amount
    person(r.to).received += r.amount
  }

  const list = [...byKey.values()].map((p) => ({
    ...p,
    usedOthers: money(p.usedOthers),
    lent: money(p.lent),
    sent: money(p.sent),
    received: money(p.received),
    balance: money(p.lent - p.usedOthers + p.sent - p.received),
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

  return {
    people: list,
    usages: [...usages.values()].map((u) => ({ ...u, cost: money(u.cost) })).sort((a, b) => b.cost - a.cost),
    unassigned: { grams: unassigned.grams, cost: money(unassigned.cost) },
    transfers,
  }
}
