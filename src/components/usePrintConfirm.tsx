import { setItemsState } from '../data'
import { fmtGrams } from '../lib/format'
import { ITEM_STATE_LABEL, type ItemState, type Order } from '../types'
import { useConfirm } from './confirm'
import { PersonChip } from './people'

type Target = { order: Order; index: number }

/**
 * Cambia lo stato degli articoli. Chiede conferma solo se tocca il magazzino, cioè
 * quando si segna "stampato" (o lo si annulla), mostrando quanto filamento cambia.
 */
export function usePrintConfirm() {
  const confirm = useConfirm()

  return async (targets: Target[], state: ItemState, maker?: string) => {
    const printed = state === 'stampato'
    const items = targets
      .map(({ order, index }) => ({ order, it: order.items[index] }))
      .filter(({ it }) => it && it.printed !== printed)
    if (!items.length) {
      // solo da stampare ↔ in stampa: nessun effetto sulle scorte, niente conferma
      await setItemsState(targets, state, maker)
      return true
    }

    const grams = items.reduce((a, { it }) => a + it.grams * it.qty, 0)
    const pieces = items.reduce((a, { it }) => a + it.qty, 0)

    const ok = await confirm({
      title: printed ? 'Sei sicuro? Segna come stampato' : `Sei sicuro? Rimetti "${ITEM_STATE_LABEL[state]}"`,
      confirmLabel: printed ? `Sì, stampato${pieces > 1 ? ` (${pieces} pz)` : ''}` : `Sì, rimetti ${ITEM_STATE_LABEL[state].toLowerCase()}`,
      body: (
        <>
          <ul className="mb-3 divide-y divide-stone-100 rounded-lg border border-stone-200">
            {items.map(({ order, it }, k) => (
              <li key={k} className="flex justify-between gap-3 px-3 py-2">
                <span>
                  <b className="tabular">{it.qty}×</b> {it.name}{it.format && it.format !== 'Unico' ? ` ${it.format}` : ''}
                  <span className="text-stone-500"> · {it.color}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="truncate text-xs text-stone-500">{order.customer}</span>
                  {printed && <PersonChip name={it.assignee || maker} size="sm" />}
                </span>
              </li>
            ))}
          </ul>
          {printed ? (
            <p>
              Verranno scalati <b>{fmtGrams(grams)}</b> di filamento dal magazzino.
              Come stampatore viene registrato chi ha in carico l'articolo
              {maker ? <> (se non c'è nessuno: <b>{maker}</b>)</> : null}.
            </p>
          ) : (
            <p><b>{fmtGrams(grams)}</b> di filamento verranno riaggiunti al magazzino.</p>
          )}
        </>
      ),
    })
    if (ok) await setItemsState(targets, state, maker)
    return ok
  }
}
