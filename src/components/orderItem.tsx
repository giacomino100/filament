import { setItemAssignee, setItemPackaging, useData } from '../data'
import { isOpen } from '../lib/calc'
import { fmtDate } from '../lib/format'
import { useMe } from '../me'
import { itemState, type Order } from '../types'
import { AssigneeSelect, owner } from './people'
import { ItemStateControl } from './ui'
import { usePrintConfirm } from './usePrintConfirm'

/**
 * Comandi di un articolo, uguali in Ordini e Coda di stampa: persona, confezione, stato.
 * Con più pezzi ogni pezzo ha il suo stato: cambiandolo, la riga si divide.
 */
export function ItemControls({ order, index }: { order: Order; index: number }) {
  const { productById } = useData()
  const { maker } = useMe()
  const changeState = usePrintConfirm()
  const i = order.items[index]
  const state = (
    <ItemStateControl label={`${i.name} ${i.color}`} value={itemState(i)} onChange={(s) => changeState([{ order, index }], s, maker)} />
  )
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <AssigneeSelect className={`w-36! py-1! text-xs! ${owner(i) ? '' : 'text-amber-700'}`} value={owner(i)} onChange={(v) => setItemAssignee(order, index, v)} />
      <label className="flex cursor-pointer items-center gap-1.5 text-xs text-stone-700" title="Con o senza confezione: aggiorna costo e guadagno">
        <input type="checkbox" checked={i.packaging} onChange={(e) => setItemPackaging(order, index, e.target.checked, productById.get(i.productId)?.packagingCost ?? 0)} />
        Confezione
      </label>
      {i.qty === 1 ? state : (
        <ol className="flex basis-full flex-col gap-1.5">
          {Array.from({ length: i.qty }, (_, k) => (
            <li key={k} className="flex flex-wrap items-center gap-2">
              <span className="w-14 text-xs text-stone-500 tabular">Pezzo {k + 1}</span>
              <ItemStateControl label={`pezzo ${k + 1} di ${i.name} ${i.color}`} value={itemState(i)}
                onChange={(s) => changeState([{ order, index, qty: 1 }], s, maker)} />
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

/** Data di consegna, evidenziata se è oggi o già passata */
export function DeliveryLabel({ order }: { order: Order }) {
  const d = order.deliveryDate?.toDate()
  if (!d) return <span className="font-medium text-stone-400">Consegna da definire</span>
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const today = new Date().setHours(0, 0, 0, 0)
  const late = isOpen(order) && day < today
  const dueToday = isOpen(order) && day === today
  return (
    <span className={`font-medium ${late ? 'text-red-700' : dueToday ? 'text-amber-700' : 'text-stone-600'}`}>
      {late ? 'Consegna scaduta' : dueToday ? 'Consegna oggi' : 'Consegna'} {fmtDate(d)}
    </span>
  )
}
