import { useState } from 'react'
import { Timestamp } from 'firebase/firestore'
import { deleteRefund, saveRefund, useData } from '../data'
import { toInputDate } from '../lib/format'
import type { SpoolRefund } from '../types'
import { Button, Field, Modal } from './ui'
import { useConfirm } from './confirm'

const num = (v: string) => Number(v.trim().replace(',', '.'))
const text = (n: number) => (n ? String(n).replace('.', ',') : '')

/** Rimborso tra due persone per il filamento usato: nuovo (eventualmente già compilato) o esistente */
export function RefundForm({ initial, onClose }: { initial?: Partial<SpoolRefund>; onClose: () => void }) {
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
      await saveRefund({
        id: initial?.id ?? '', from, to, amount: Math.round(a * 100) / 100,
        date: Timestamp.fromDate(new Date(date + 'T12:00:00')), notes: notes.trim() || undefined,
      })
      onClose()
    } catch (e) {
      setError(`Salvataggio non riuscito: ${(e as Error).message}`)
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!initial?.id) return
    if (!(await confirm({ title: 'Eliminare il rimborso?', confirmLabel: 'Elimina', danger: true }))) return
    await deleteRefund(initial.id)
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
