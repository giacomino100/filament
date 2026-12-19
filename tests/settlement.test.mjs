import assert from 'node:assert/strict'
import test from 'node:test'
import { itemCostDetails, mergeItems, settlementReport, withItemPackaging } from '../src/lib/calc.ts'

const settings = { energyCostPerMin: 0.01, maintenanceCostPerMin: 0.02 }
const filaments = new Map([['f', { spoolCost: 20, spoolWeightG: 1000 }]])
const products = new Map([['p', { packagingCost: 1 }]])
const parts = { filament: 2, energy: 1, maintenance: 2, packaging: 1 }
const item = (extra = {}) => ({ productId: 'p', filamentId: 'f', grams: 100, printMinutes: 100,
  qty: 1, packaging: true, unitCost: 6, costBreakdown: parts, printed: true, ...extra })
const order = (items, total, cost, status = 'consegnato') => ({ id: 'o', items, total, cost, status, paid: true })
const report = (orders) => settlementReport(orders, filaments, products, settings, ['Claudio', 'Giacomo'])

test('rimborsa i costi per persona e divide il guadagno dopo le confezioni', () => {
  const r = report([order([item({ qty: 2, printedBy: 'Claudio' }), item({ printedBy: 'Giacomo' })], 30, 18)])
  assert.equal(r.profit, 12)
  assert.equal(r.packaging, 3)
  assert.deepEqual(r.people, [
    { name: 'Claudio', filament: 4, energy: 2, maintenance: 4, expenses: 10, share: 6, payout: 16 },
    { name: 'Giacomo', filament: 2, energy: 1, maintenance: 2, expenses: 5, share: 6, payout: 11 },
  ])
  assert.equal(r.reserve, 3)
  assert.equal(r.historicalDifference, 0)
  assert.equal(r.rounding, 0)
})

test('ignora annullati, privilegia chi ha stampato e conserva i centesimi', () => {
  const r = report([order([item({ printedBy: ' giacomo ', assignee: 'Claudio' })], 10.01, 6),
    order([item({ printedBy: 'Claudio' })], 100, 6, 'annullato')])
  assert.equal(r.rows.length, 1)
  assert.equal(r.people[0].expenses, 0)
  assert.equal(r.people[1].expenses, 5)
  assert.equal(r.people[0].share, 2)
  assert.equal(r.people[1].share, 2.01)
  assert.equal(Math.round((r.people[0].share + r.people[1].share) * 100), 401)
})

test('segnala costi storici stimati e lascia i costi non attribuiti separati', () => {
  const legacy = item({ costBreakdown: undefined, unitCost: 8, assignee: 'Claudio' })
  const unknown = item({ printedBy: 'Altro' })
  const r = report([order([legacy, unknown], 20, 14)])
  assert.equal(r.rows[0].estimated, true)
  assert.equal(r.rows[0].makerInferred, true)
  assert.equal(r.rows[0].difference, 2)
  assert.equal(r.rows[1].person, -1)
  assert.equal(r.unassigned, 5)
  assert.equal(r.historicalDifference, 2)
  assert.equal(r.rounding, 0)
  assert.equal(r.reserve, 9)
  assert.equal(itemCostDetails(legacy, filaments, products, settings).parts.filament, 2)
})

test('ricostruisce i costi storici quando le tariffe coincidono con il costo salvato', () => {
  const legacy = item({ costBreakdown: undefined, printedBy: 'Claudio' })
  const details = itemCostDetails(legacy, filaments, products, settings)
  assert.deepEqual(details.parts, parts)
  assert.equal(details.reconstructed, true)
  assert.equal(details.estimated, false)
  assert.equal(itemCostDetails(legacy, new Map(), products, settings).estimated, true)
})

test('il prezzo pattuito cambia solo il guadagno comune, lasciando identiche le spese personali', () => {
  const items = [item({ qty: 2, printedBy: 'Claudio' }), item({ printedBy: 'Giacomo' })]
  const a = report([order(items, 30, 18)])
  const b = report([order(items, 24, 18)])
  assert.deepEqual(a.people.map(({ filament, energy, maintenance, expenses }) => ({ filament, energy, maintenance, expenses })),
    b.people.map(({ filament, energy, maintenance, expenses }) => ({ filament, energy, maintenance, expenses })))
  assert.equal(a.profit - b.profit, 6)
  assert.equal(a.people[0].share - b.people[0].share, 3)
  assert.equal(a.people[1].share - b.people[1].share, 3)
})

test('il cambio confezione preserva gli altri costi storici', () => {
  const i = item()
  const noBox = withItemPackaging(i, false, 99)
  assert.equal(noBox.unitCost, 5)
  assert.deepEqual(noBox.costBreakdown, { ...parts, packaging: 0 })
  assert.equal(withItemPackaging(noBox, true, 0.75).unitCost, 5.75)
  assert.equal(mergeItems([i, item({ costBreakdown: { ...parts, filament: 1, maintenance: 3 } })]).length, 2)
})

test('mantiene perdite e costi effettivi anche con prezzi pattuiti bassi', () => {
  const r = report([order([item({ printedBy: 'Claudio' })], 1, 6)])
  assert.equal(r.profit, -5)
  assert.equal(r.people[0].share, -2.5)
  assert.equal(r.people[0].payout, 2.5)
  assert.equal(r.people[1].payout, -2.5)
})
