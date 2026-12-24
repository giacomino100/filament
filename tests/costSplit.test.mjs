import assert from 'node:assert/strict'
import test from 'node:test'
import { splitCosts } from '../src/lib/split.ts'

const d = (s) => new Date(s + 'T12:00:00')
// 0,02 €/g
const nero = { id: 'nero', spoolCost: 20, spoolWeightG: 1000, owner: 'Giacomo' }
const rosso = { id: 'rosso', spoolCost: 30, spoolWeightG: 1000, owner: 'Claudio' }
const bianco = { id: 'bianco', spoolCost: 20, spoolWeightG: 1000 }
const printed = (filamentId, grams, qty, printedBy, extra = {}) => ({ filamentId, grams, qty, printed: true, printedBy, ...extra })
const base = { filaments: [nero, rosso, bianco], people: ['Giacomo', 'Claudio'], refunds: [] }
const byName = (r, n) => r.people.find((p) => p.name === n)

test('chi stampa con il filamento dell\'altro glielo paga', () => {
  const r = splitCosts({
    ...base,
    orders: [{ date: d('2026-02-01'), items: [
      printed('nero', 100, 3, 'Claudio'), // 300 g di Giacomo = 6 €
      printed('nero', 500, 1, 'Giacomo'), // suo: non conta
      printed('rosso', 100, 1, 'Giacomo'), // 100 g di Claudio = 3 €
      printed('bianco', 1000, 1, 'Claudio'), // comune: non conta
    ] }],
  })
  assert.deepEqual(byName(r, 'Claudio'), { name: 'Claudio', usedOthers: 6, usedOthersG: 300, lent: 3, lentG: 100, sent: 0, received: 0, balance: -3 })
  assert.equal(byName(r, 'Giacomo').balance, 3)
  assert.deepEqual(r.transfers, [{ from: 'Claudio', to: 'Giacomo', amount: 3 }])
  assert.deepEqual(r.usages, [
    { user: 'Claudio', owner: 'Giacomo', filamentId: 'nero', grams: 300, cost: 6 },
    { user: 'Giacomo', owner: 'Claudio', filamentId: 'rosso', grams: 100, cost: 3 },
  ])
})

test('ignora i pezzi non stampati e usa chi aveva in carico il pezzo se manca chi l\'ha stampato', () => {
  const r = splitCosts({
    ...base,
    orders: [{ date: d('2026-02-01'), items: [
      printed('nero', 100, 1, undefined, { assignee: 'Claudio' }),
      { ...printed('nero', 900, 1, 'Claudio'), printed: false },
      printed('nero', 50, 2, undefined),
    ] }],
  })
  assert.equal(byName(r, 'Claudio').usedOthers, 2)
  assert.deepEqual(r.unassigned, { grams: 100, cost: 2 })
})

test('i rimborsi azzerano il saldo', () => {
  const r = splitCosts({
    ...base,
    orders: [{ date: d('2026-02-01'), items: [printed('nero', 500, 1, 'Claudio')] }],
    refunds: [{ date: d('2026-02-10'), from: 'Claudio', to: 'Giacomo', amount: 10 }],
  })
  assert.equal(byName(r, 'Claudio').balance, 0)
  assert.equal(byName(r, 'Giacomo').balance, 0)
  assert.deepEqual(r.transfers, [])
})

test('conta solo da una data in poi e riconosce i nomi scritti diversamente', () => {
  const r = splitCosts({
    ...base,
    from: d('2026-03-01'),
    orders: [
      { date: d('2026-02-01'), items: [printed('nero', 1000, 1, 'Claudio')] },
      { date: d('2026-03-05'), items: [printed('nero', 250, 1, ' claudio ')] },
    ],
    refunds: [{ date: d('2026-02-10'), from: 'Claudio', to: 'Giacomo', amount: 20 }],
  })
  assert.equal(r.people.length, 2)
  assert.deepEqual(r.transfers, [{ from: 'Claudio', to: 'Giacomo', amount: 5 }])
})
