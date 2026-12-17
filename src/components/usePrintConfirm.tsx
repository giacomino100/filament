import { useState } from 'react'
import { setItemsState } from '../data'
import { fmtGrams } from '../lib/format'
import { ITEM_STATE_LABEL, itemState, type ItemState, type ItemTarget } from '../types'
import { useConfirm } from './confirm'
import { PersonChip } from './people'
import { Button } from './ui'

/**
 * Cambia lo stato degli articoli. Se una riga ha più pezzi e non si è detto quanti, chiede quanti spostarne;
 * se tocca il magazzino, cioè quando si segna "stampato" (o lo si annulla), chiede
 * conferma mostrando quanto filamento cambia.
 */
export function usePrintConfirm() {
  const confirm = useConfirm()

  return async (list: ItemTarget[], state: ItemState, maker?: string) => {
    // più pezzi della stessa riga (es. righe "1×" mostrate separate) diventano un solo bersaglio
    const same = new Map<string, ItemTarget>()
    for (const t of list) {
      const k = `${t.order.id}|${t.index}`
      const prev = same.get(k)
      if (!prev) same.set(k, { ...t })
      else prev.qty = prev.qty === undefined || t.qty === undefined ? undefined : prev.qty + t.qty
    }
    const all = [...same.values()].map((t) => (t.qty !== undefined && t.qty >= t.order.items[t.index].qty ? { ...t, qty: undefined } : t))
    const targets = all.filter(({ order, index }) => order.items[index] && itemState(order.items[index]) !== state)
    if (!targets.length) return false

    const single = targets.length === 1 ? targets[0].order.items[targets[0].index] : null
    const choose = !!single && single.qty > 1 && targets[0].qty === undefined
    const pieces = (t: ItemTarget) => t.qty ?? t.order.items[t.index].qty
    const stock = targets.some(({ order, index }) => order.items[index].printed !== (state === 'stampato'))
    let qty = single?.qty
    if (choose || stock) {
      const label = ITEM_STATE_LABEL[state]
      const ok = await confirm({
        title: choose ? `Quanti pezzi passano a "${label}"?` : state === 'stampato' ? 'Sei sicuro? Segna come stampato' : `Sei sicuro? Rimetti "${label}"`,
        confirmLabel: choose ? 'Conferma' : state === 'stampato' ? 'Sì, stampato' : `Sì, rimetti ${label.toLowerCase()}`,
        body: <Details targets={targets} pieces={pieces} state={state} maker={maker} choose={choose} onQty={(n) => { qty = n }} />,
      })
      if (!ok) return false
    }
    await setItemsState(choose ? [{ ...targets[0], qty }] : targets, state, maker)
    return true
  }
}

function Details({ targets, pieces, state, maker, choose, onQty }: { targets: ItemTarget[]; pieces: (t: ItemTarget) => number; state: ItemState; maker?: string; choose: boolean; onQty: (n: number) => void }) {
  const rows = targets.map((t) => ({ order: t.order, it: t.order.items[t.index], qty: pieces(t) }))
  const max = rows[0].it.qty
  const [n, setN] = useState(max)
  const pick = (v: number) => { setN(v); onQty(v) }
  const printed = state === 'stampato'
  // grammi che entrano o escono dal magazzino
  const grams = rows.filter(({ it }) => it.printed !== printed).reduce((a, { it, qty }) => a + it.grams * (choose ? n : qty), 0)

  return (
    <>
      <ul className="mb-3 divide-y divide-stone-100 rounded-lg border border-stone-200">
        {rows.map(({ order, it, qty }, k) => (
          <li key={k} className="flex justify-between gap-3 px-3 py-2">
            <span>
              <b className="tabular">{qty}×</b> {it.name}{it.format && it.format !== 'Unico' ? ` ${it.format}` : ''}
              <span className="text-stone-500"> · {it.color}</span>
            </span>
            <span className="flex shrink-0 items-center gap-2">
              <span className="truncate text-xs text-stone-500">{order.customer}</span>
              {printed && <PersonChip name={it.assignee || maker} size="sm" />}
            </span>
          </li>
        ))}
      </ul>
      {choose && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Button variant="secondary" aria-label="Un pezzo in meno" disabled={n <= 1} onClick={() => pick(n - 1)}>−</Button>
          <span className="min-w-20 text-center tabular" aria-live="polite"><b className="text-lg">{n}</b> di {max}</span>
          <Button variant="secondary" aria-label="Un pezzo in più" disabled={n >= max} onClick={() => pick(n + 1)}>+</Button>
          {max > 2 && n !== 1 && <Button variant="ghost" size="sm" onClick={() => pick(1)}>Solo 1</Button>}
          {n < max && <Button variant="ghost" size="sm" onClick={() => pick(max)}>Tutti</Button>}
          {n < max && <span className="basis-full text-xs text-stone-500">{max - n === 1 ? 'L\'altro pezzo resta' : `Gli altri ${max - n} pezzi restano`} "{ITEM_STATE_LABEL[itemState(rows[0].it)]}".</span>}
        </div>
      )}
      {grams > 0 && (printed ? (
        <p>
          Verranno scalati <b>{fmtGrams(grams)}</b> di filamento dal magazzino.
          Come stampatore viene registrato chi ha in carico l'articolo
          {maker ? <> (se non c'è nessuno: <b>{maker}</b>)</> : null}.
        </p>
      ) : (
        <p><b>{fmtGrams(grams)}</b> di filamento verranno riaggiunti al magazzino.</p>
      ))}
    </>
  )
}
