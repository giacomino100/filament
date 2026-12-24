import { useState } from 'react'
import { Timestamp } from 'firebase/firestore'
import { deletePurchase, deleteSettlement, savePurchase, saveSettlement, useData } from '../data'
import { useMe } from '../me'
import { toInputDate } from '../lib/format'
import type { Settlement, SpoolPurchase } from '../types'
import { Button, Field, Modal } from './ui'
import { useConfirm } from './confirm'

const num = (v: string) => Number(v.trim().replace(',', '.'))
const text = (n: number) => (n ? String(n).replace('.', ',') : '')
const toTimestamp = (date: string) => Timestamp.fromDate(new Date(date + 'T12:00:00'))

/** Persone del team, più un eventuale nome non più in elenco */
function usePeople(extra?: string) {
  const { settings } = useData()
  return extra && !settings.makers.includes(extra) ? [...settings.makers, extra] : settings.makers
}

/** Nuovo acquisto (con il filamento già scelto) o modifica di uno esistente */
export function PurchaseForm({ initial, filamentId, onClose }: { initial?: SpoolPurchase; filamentId?: string; onClose: () => void }) {
  const { filaments, filamentById } = useData()
  const { maker } = useMe()
  const confirm = useConfirm()
  const first = filamentById.get(initial?.filamentId ?? filamentId ?? '') ?? filaments[0]
  const [fid, setFid] = useState(first?.id ?? '')
  const [paidBy, setPaidBy] = useState(initial?.paidBy ?? maker ?? '')
  const [date, setDate] = useState(toInputDate(initial?.date.toDate() ?? new Date()))
  const [spools, setSpools] = useState(String(initial?.spools ?? 1))
  const [cost, setCost] = useState(text(initial?.cost ?? first?.spoolCost ?? 0))
  const [grams, setGrams] = useState(text(initial?.grams ?? first?.spoolWeightG ?? 0))
  const [addedToStock, setAddedToStock] = useState(initial?.addedToStock ?? true)
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const people = usePeople(initial?.paidBy)

  /** Cambiando filamento o numero di bobine, importo e grammi ripartono dai valori della scheda */
  const prefill = (id: string, n: string) => {
    const f = filamentById.get(id)
    const count = num(n)
    if (!f || !Number.isInteger(count) || count < 1) return
    setCost(text(Math.round(f.spoolCost * count * 100) / 100))
    setGrams(text(f.spoolWeightG * count))
  }

  const save = async () => {
    const n = num(spools)
    const c = num(cost)
    const g = num(grams)
    if (!fid) return setError('Scegli il filamento')
    if (!paidBy) return setError('Scegli chi ha pagato')
    if (!date) return setError('Inserisci la data')
    if (!Number.isInteger(n) || n < 1) return setError('Il numero di bobine deve essere un intero da 1 in su')
    if (!Number.isFinite(c) || c < 0) return setError('Importo non valido')
    if (!Number.isFinite(g) || g <= 0) return setError('I grammi devono essere maggiori di zero')
    setBusy(true)
    try {
      await savePurchase({
        id: initial?.id ?? '', date: toTimestamp(date), filamentId: fid, paidBy, spools: n,
        cost: Math.round(c * 100) / 100, grams: g, addedToStock, notes: notes.trim() || undefined,
      }, initial)
      onClose()
    } catch (e) {
      setError(`Salvataggio non riuscito: ${(e as Error).message}`)
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!initial) return
    const ok = await confirm({
      title: 'Eliminare l\'acquisto?',
      body: initial.addedToStock ? 'I grammi che aveva aggiunto vengono tolti dal magazzino.' : 'Il magazzino non cambia.',
      confirmLabel: 'Elimina', danger: true,
    })
    if (!ok) return
    await deletePurchase(initial)
    onClose()
  }

  return (
    <Modal open onClose={onClose} title={initial ? 'Modifica acquisto' : 'Acquisto bobina'}
      footer={<>
        {initial && <Button variant="ghost" className="mr-auto text-red-600" onClick={remove}>Elimina</Button>}
        <Button variant="secondary" onClick={onClose}>Annulla</Button>
        <Button onClick={save} disabled={busy}>Salva</Button>
      </>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Filamento" className="col-span-2">
          <select className="input" value={fid} onChange={(e) => { setFid(e.target.value); prefill(e.target.value, spools) }}>
            {filaments.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </Field>
        <Field label="Pagato da">
          <select className="input" value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
            <option value="">— Scegli —</option>
            {people.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </Field>
        <Field label="Data"><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Bobine"><input className="input" inputMode="numeric" value={spools} onChange={(e) => { setSpools(e.target.value); prefill(fid, e.target.value) }} /></Field>
        <Field label="Importo pagato (€)"><input className="input" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} /></Field>
        <Field label="Grammi in tutto"><input className="input" inputMode="decimal" value={grams} onChange={(e) => setGrams(e.target.value)} /></Field>
        <label className="col-span-2 flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5" checked={addedToStock} onChange={(e) => setAddedToStock(e.target.checked)} />
          <span>
            Aggiungi i grammi al magazzino
            <span className="block text-xs text-stone-500">Togli la spunta per bobine che sono già nelle scorte, per esempio quelle che avevate prima di iniziare a registrare gli acquisti.</span>
          </span>
        </label>
        <Field label="Note" className="col-span-2"><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Negozio, ordine online…" /></Field>
      </div>
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
    </Modal>
  )
}

/** Rimborso tra due persone: nuovo (eventualmente già compilato) o esistente */
export function SettlementForm({ initial, onClose }: { initial?: Partial<Settlement>; onClose: () => void }) {
  const { settings } = useData()
  const confirm = useConfirm()
  const [from, setFrom] = useState(initial?.from ?? '')
  const [to, setTo] = useState(initial?.to ?? '')
  const [amount, setAmount] = useState(text(initial?.amount ?? 0))
  const [date, setDate] = useState(toInputDate(initial?.date?.toDate() ?? new Date()))
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const people = [...new Set([...settings.makers, ...[initial?.from, initial?.to].filter((x): x is string => !!x)])]

  const save = async () => {
    const a = num(amount)
    if (!from || !to) return setError('Scegli chi dà e chi riceve')
    if (from === to) return setError('Chi dà e chi riceve devono essere persone diverse')
    if (!Number.isFinite(a) || a <= 0) return setError('Importo non valido')
    if (!date) return setError('Inserisci la data')
    setBusy(true)
    try {
      await saveSettlement({ id: initial?.id ?? '', from, to, amount: Math.round(a * 100) / 100, date: toTimestamp(date), notes: notes.trim() || undefined })
      onClose()
    } catch (e) {
      setError(`Salvataggio non riuscito: ${(e as Error).message}`)
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!initial?.id) return
    if (!(await confirm({ title: 'Eliminare il rimborso?', confirmLabel: 'Elimina', danger: true }))) return
    await deleteSettlement(initial.id)
    onClose()
  }

  return (
    <Modal open onClose={onClose} title={initial?.id ? 'Modifica rimborso' : 'Rimborso'}
      footer={<>
        {initial?.id && <Button variant="ghost" className="mr-auto text-red-600" onClick={remove}>Elimina</Button>}
        <Button variant="secondary" onClick={onClose}>Annulla</Button>
        <Button onClick={save} disabled={busy}>Salva</Button>
      </>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Chi dà">
          <select className="input" value={from} onChange={(e) => setFrom(e.target.value)}>
            <option value="">— Scegli —</option>
            {people.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </Field>
        <Field label="A chi">
          <select className="input" value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">— Scegli —</option>
            {people.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </Field>
        <Field label="Importo (€)"><input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus /></Field>
        <Field label="Data"><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Note" className="col-span-2"><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Contanti, bonifico…" /></Field>
      </div>
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
    </Modal>
  )
}
