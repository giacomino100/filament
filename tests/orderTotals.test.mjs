import assert from 'node:assert/strict'
import test from 'node:test'
import { allocatedItemTotals, isOpen, isReadyForDelivery, orderTotals, parseAgreedTotal } from '../src/lib/calc.ts'

const item = (qty, unitPrice, unitCost) => ({ qty, unitPrice, unitCost })

test('il prezzo pattuito cambia il guadagno mantenendo invariati i costi', () => {
  const items = [item(2, 15, 4), item(1, 10, 3)]
  assert.deepEqual(orderTotals(items), { calculatedTotal: 40, total: 40, cost: 11, profit: 29 })
  assert.deepEqual(orderTotals(items, 32), { calculatedTotal: 40, total: 32, cost: 11, profit: 21 })
  assert.deepEqual(orderTotals(items, 0), { calculatedTotal: 40, total: 0, cost: 11, profit: -11 })
})

test('accetta importi italiani, zero e campo vuoto', () => {
  assert.equal(parseAgreedTotal(' 12,50 '), 12.5)
  assert.equal(parseAgreedTotal('0'), 0)
  assert.equal(parseAgreedTotal(''), undefined)
  for (const invalid of ['-2', '12,345', 'abc', '1e3']) assert.equal(parseAgreedTotal(invalid), null)
})

test('ripartisce il prezzo pattuito mantenendo il totale al centesimo', () => {
  assert.deepEqual(allocatedItemTotals([item(1, 10, 2), item(1, 20, 3)], 25), [8.33, 16.67])
  assert.deepEqual(allocatedItemTotals([item(1, 0, 2), item(2, 0, 3)], 9), [3, 6])
  assert.deepEqual(allocatedItemTotals([item(1, 10, 2)], 0), [0])
})

test('gli ordini pronti non sono più aperti e restano da consegnare', () => {
  assert.equal(isOpen({ status: 'da_stampare' }), true)
  assert.equal(isOpen({ status: 'in_stampa' }), true)
  assert.equal(isOpen({ status: 'pronto' }), false)
  assert.equal(isReadyForDelivery({ status: 'pronto' }), true)
  assert.equal(isReadyForDelivery({ status: 'consegnato' }), false)
})
