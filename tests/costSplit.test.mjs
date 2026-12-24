import assert from 'node:assert/strict'
import test from 'node:test'
import { splitCosts } from '../src/lib/split.ts'

const d = (s) => new Date(s + 'T12:00:00')
const pla = { id: 'pla', spoolCost: 20, spoolWeightG: 1000 }
const printed = (grams, qty, printedBy, extra = {}) => ({ filamentId: 'pla', grams, qty, printed: true, printedBy, ...extra })
const base = { filaments: [pla], people: ['Giacomo', 'Claudio'], settlements: [] }
const byName = (r, n) => r.people.find((p) => p.name === n)

test('chi consuma più di quanto ha pagato deve la differenza', () => {
  const r = splitCosts({
    ...base,
    purchases: [
      { date: d('2026-01-01'), filamentId: 'pla', paidBy: 'Giacomo', cost: 60, grams: 3000 },
      { date: d('2026-01-02'), filamentId: 'pla', paidBy: 'Claudio', cost: 20, grams: 1000 },
    ],
    // 0,02 €/g: Giacomo 1500 g = 30 €, Claudio 2250 g = 45 €
    orders: [{ date: d('2026-02-01'), items: [printed(500, 3, 'Giacomo'), printed(750, 3, 'Claudio')] }],
  })
  assert.deepEqual(byName(r, 'Giacomo'), { name: 'Giacomo', paid: 60, consumed: 30, consumedG: 1500, sent: 0, received: 0, balance: 30 })
  assert.equal(byName(r, 'Claudio').balance, -25)
  assert.deepEqual(r.transfers, [{ from: 'Claudio', to: 'Giacomo', amount: 25 }])
  assert.equal(r.uncovered, 0)
})

test('il consumo usa il prezzo medio pagato e ignora i pezzi non stampati', () => {
  const r = splitCosts({
    ...base,
    purchases: [
      { date: d('2026-01-01'), filamentId: 'pla', paidBy: 'Giacomo', cost: 18, grams: 1000 },
      { date: d('2026-01-01'), filamentId: 'pla', paidBy: 'Giacomo', cost: 24, grams: 1000 },
    ],
    orders: [{ date: d('2026-02-01'), items: [printed(100, 1, 'Claudio'), { ...printed(900, 1, 'Claudio'), printed: false }] }],
  })
  assert.equal(r.pricePerGram.get('pla'), 0.021)
  assert.equal(byName(r, 'Claudio').consumed, 2.1)
  assert.deepEqual(r.transfers, [{ from: 'Claudio', to: 'Giacomo', amount: 2.1 }])
})

test('i rimborsi azzerano il saldo', () => {
  const r = splitCosts({
    ...base,
    purchases: [{ date: d('2026-01-01'), filamentId: 'pla', paidBy: 'Giacomo', cost: 20, grams: 1000 }],
    orders: [{ date: d('2026-02-01'), items: [printed(500, 1, 'Claudio')] }],
    settlements: [{ date: d('2026-02-10'), from: 'Claudio', to: 'Giacomo', amount: 10 }],
  })
  assert.equal(byName(r, 'Claudio').balance, 0)
  assert.equal(byName(r, 'Giacomo').balance, 10)
  assert.deepEqual(r.transfers, [])
})

test('senza persona il pezzo usa chi lo aveva in carico, altrimenti resta non attribuito', () => {
  const r = splitCosts({
    ...base,
    purchases: [],
    orders: [{ date: d('2026-02-01'), items: [printed(100, 1, undefined, { assignee: 'Claudio' }), printed(50, 2, undefined)] }],
  })
  assert.equal(byName(r, 'Claudio').consumed, 2)
  assert.deepEqual(r.unassigned, { grams: 100, cost: 2 })
  // nessun acquisto registrato: il debito non è coperto da nessuno
  assert.equal(r.uncovered, 2)
  assert.deepEqual(r.transfers, [])
})

test('conta solo da una data in poi', () => {
  const r = splitCosts({
    ...base,
    from: d('2026-03-01'),
    purchases: [
      { date: d('2026-01-01'), filamentId: 'pla', paidBy: 'Claudio', cost: 20, grams: 1000 },
      { date: d('2026-03-01'), filamentId: 'pla', paidBy: 'Giacomo', cost: 20, grams: 1000 },
    ],
    orders: [
      { date: d('2026-02-01'), items: [printed(1000, 1, 'Giacomo')] },
      { date: d('2026-03-05'), items: [printed(250, 1, 'Claudio')] },
    ],
  })
  assert.equal(byName(r, 'Claudio').paid, 0)
  assert.equal(byName(r, 'Giacomo').consumed, 0)
  assert.deepEqual(r.transfers, [{ from: 'Claudio', to: 'Giacomo', amount: 5 }])
})
