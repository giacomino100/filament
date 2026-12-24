import { useMemo, useState } from 'react'
import { increment, doc, updateDoc } from 'firebase/firestore'
import { db } from '../firebase'
import { deleteFilament, saveFilament, useData } from '../data'
import { costPerGram, isOpen } from '../lib/calc'
import { fmtEur, fmtGrams, fmtNum } from '../lib/format'
import type { Filament } from '../types'
import { Button, ColorChip, Empty, Field, Modal, PageHeader, confirmAsk, guessHex } from '../components/ui'
import { PersonChip } from '../components/people'

export default function Filaments() {
  const { filaments, orders, products, settings } = useData()
  const [editing, setEditing] = useState<Filament | null>(null)

  const usage = useMemo(() => {
    const m = new Map<string, { used: number; needed: number }>()
    for (const o of orders) {
      if (o.status === 'annullato') continue
      for (const i of o.items) {
        const u = m.get(i.filamentId) ?? { used: 0, needed: 0 }
        if (i.printed) u.used += i.grams * i.qty
        else if (isOpen(o)) u.needed += i.grams * i.qty
        m.set(i.filamentId, u)
      }
    }
    return m
  }, [orders])

  const blank: Filament = { id: '', name: '', spoolCost: 0, spoolWeightG: 1000, stockG: 1000 }
  const addSpool = (f: Filament) => updateDoc(doc(db, 'filaments', f.id), { stockG: increment(f.spoolWeightG) })

  return (
    <>
      <PageHeader title="Filamenti" subtitle="Costi, scorte di magazzino e di chi è ogni filamento. Le scorte si scalano da sole quando segni un pezzo come stampato."
        actions={<Button onClick={() => setEditing(blank)}>+ Nuovo filamento</Button>} />

      {filaments.length === 0 ? <Empty>Nessun filamento.</Empty> : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="border-b border-stone-200 text-left text-xs text-stone-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">Colore</th>
                <th className="px-4 py-2.5 font-medium">Di chi è</th>
                <th className="px-4 py-2.5 text-right font-medium">Bobina</th>
                <th className="px-4 py-2.5 text-right font-medium">€ / g</th>
                <th className="px-4 py-2.5 font-medium">Magazzino</th>
                <th className="px-4 py-2.5 text-right font-medium">Usato</th>
                <th className="px-4 py-2.5 text-right font-medium">Serve in coda</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {filaments.map((f) => {
                const u = usage.get(f.id) ?? { used: 0, needed: 0 }
                const pct = Math.max(0, Math.min(1, f.stockG / (f.spoolWeightG || 1)))
                const low = f.stockG < settings.lowStockG
                const short = u.needed > f.stockG
                return (
                  <tr key={f.id} className="hover:bg-stone-50">
                    <td className="px-4 py-2.5"><ColorChip filament={f} /></td>
                    <td className="px-4 py-2.5">{f.owner ? <PersonChip name={f.owner} size="sm" /> : <span className="text-xs text-stone-500">Comune</span>}</td>
                    <td className="px-4 py-2.5 text-right tabular">{fmtEur(f.spoolCost)} <span className="text-stone-400">/ {fmtGrams(f.spoolWeightG)}</span></td>
                    <td className="px-4 py-2.5 text-right tabular">{fmtNum(costPerGram(f) * 100)} ¢</td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-24 overflow-hidden rounded-full bg-stone-100">
                          <div className={`h-full rounded-full ${low ? 'bg-amber-500' : 'bg-series'}`} style={{ width: `${pct * 100}%` }} />
                        </div>
                        <span className={`text-xs tabular ${low ? 'font-medium text-amber-700' : ''}`}>{low && '⚠ '}{fmtGrams(f.stockG)}</span>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right tabular text-stone-600">{fmtGrams(u.used)}</td>
                    <td className={`px-4 py-2.5 text-right tabular ${short ? 'font-medium text-amber-700' : 'text-stone-600'}`}>{short && '⚠ '}{fmtGrams(u.needed)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right">
                      <Button size="sm" variant="secondary" onClick={() => addSpool(f)} title="Aggiungi una bobina alle scorte">+ Bobina</Button>
                      <Button size="sm" variant="ghost" onClick={() => setEditing(f)}>Modifica</Button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {editing && <FilamentForm initial={editing} inUse={products.some((p) => p.filamentIds.includes(editing.id))} onClose={() => setEditing(null)} />}
    </>
  )
}

function FilamentForm({ initial, inUse, onClose }: { initial: Filament; inUse: boolean; onClose: () => void }) {
  const { settings } = useData()
  const owners = initial.owner && !settings.makers.includes(initial.owner) ? [...settings.makers, initial.owner] : settings.makers
  const [f, setF] = useState<Filament>({ ...initial, hex: initial.hex || guessHex(initial.name) })
  const [error, setError] = useState('')
  const n = (v: string) => Number(v.replace(',', '.')) || 0
  const save = async () => {
    if (!f.name.trim()) return setError('Inserisci il nome')
    if (f.spoolWeightG <= 0) return setError('Il peso della bobina deve essere maggiore di zero')
    await saveFilament({ ...f, name: f.name.trim() })
    onClose()
  }
  const remove = async () => {
    if (inUse) return setError('Questo filamento è usato da almeno un prodotto: rimuovilo prima dai prodotti.')
    if (!confirmAsk(`Eliminare ${f.name}?`)) return
    await deleteFilament(f.id)
    onClose()
  }
  return (
    <Modal open onClose={onClose} title={initial.id ? `Modifica · ${initial.name}` : 'Nuovo filamento'}
      footer={<>
        {initial.id && <Button variant="ghost" className="mr-auto text-red-600" onClick={remove}>Elimina</Button>}
        <Button variant="secondary" onClick={onClose}>Annulla</Button>
        <Button onClick={save}>Salva</Button>
      </>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Nome colore" className="col-span-2">
          <div className="flex gap-2">
            <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value, hex: initial.hex ? f.hex : guessHex(e.target.value) })} autoFocus />
            <input type="color" className="h-9 w-12 cursor-pointer rounded border border-stone-300" value={f.hex} onChange={(e) => setF({ ...f, hex: e.target.value })} title="Colore del badge" />
          </div>
        </Field>
        <Field label="Prezzo bobina (€)"><input className="input" inputMode="decimal" value={f.spoolCost || ''} onChange={(e) => setF({ ...f, spoolCost: n(e.target.value) })} /></Field>
        <Field label="Peso bobina (g)"><input className="input" inputMode="decimal" value={f.spoolWeightG || ''} onChange={(e) => setF({ ...f, spoolWeightG: n(e.target.value) })} /></Field>
        <Field label="In magazzino (g)" hint="Grammi rimasti, sommando tutte le bobine"><input className="input" inputMode="decimal" value={f.stockG} onChange={(e) => setF({ ...f, stockG: n(e.target.value) })} /></Field>
        <Field label="Costo al grammo"><div className="input bg-stone-50 tabular">{fmtEur(costPerGram(f))}</div></Field>
        <Field label="Di chi è" className="col-span-2" hint="Chi ha comprato queste bobine. Chi stampa con il filamento di un altro glielo paga (pagina Bobine).">
          <select className="input" value={f.owner ?? ''} onChange={(e) => setF({ ...f, owner: e.target.value || undefined })}>
            <option value="">Comune: non crea debiti</option>
            {owners.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </Field>
        <Field label="Note" className="col-span-2"><input className="input" value={f.notes ?? ''} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="Marca, materiale (PLA, PETG…), temperatura" /></Field>
      </div>
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
    </Modal>
  )
}
