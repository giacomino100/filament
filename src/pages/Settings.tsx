import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { onSnapshot } from 'firebase/firestore'
import type { User } from 'firebase/auth'
import { accessRef, importSeed, saveSettings, setMembers, useData } from '../data'
import type { Settings } from '../types'
import { Button, Field, PageHeader, confirmAsk } from '../components/ui'

export default function SettingsPage({ user }: { user: User }) {
  const { settings, products, orders, filaments } = useData()
  const [s, setS] = useState<Settings>(settings)
  const [makers, setMakers] = useState(settings.makers.join(', '))
  const [saved, setSaved] = useState(false)
  const [members, setMembersState] = useState<string[]>([])
  const [newMember, setNewMember] = useState('')
  const [importing, setImporting] = useState(false)
  const [msg, setMsg] = useState('')

  useEffect(() => { setS(settings); setMakers(settings.makers.join(', ')) }, [settings])
  useEffect(() => onSnapshot(accessRef, (d) => setMembersState(d.data()?.emails ?? [])), [])

  const n = (v: string) => Number(v.replace(',', '.')) || 0
  const save = async () => {
    await saveSettings({ ...s, makers: makers.split(',').map((m) => m.trim()).filter(Boolean) })
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  const addMember = async () => {
    const e = newMember.trim().toLowerCase()
    if (!/^\S+@\S+\.\S+$/.test(e)) return setMsg('Email non valida')
    await setMembers([...members, e])
    setNewMember('')
    setMsg('')
  }
  const removeMember = async (e: string) => {
    if (e === user.email?.toLowerCase()) return setMsg('Non puoi rimuovere te stesso')
    if (confirmAsk(`Rimuovere ${e}?`)) await setMembers(members.filter((m) => m !== e))
  }

  const doImport = async () => {
    const hasData = products.length || orders.length || filaments.length
    if (hasData && !confirmAsk('Ci sono già dati. L\'importazione aggiorna filamenti e prodotti con gli stessi nomi e aggiunge di nuovo gli ordini del foglio Excel. Continuare?')) return
    setImporting(true)
    try {
      await importSeed()
      setMsg('Dati del foglio Excel importati ✓')
    } catch (e) {
      setMsg((e as Error).message)
    } finally {
      setImporting(false)
    }
  }

  return (
    <>
      <PageHeader title="Impostazioni" />
      <div className="mb-6 flex flex-wrap gap-2 md:hidden">
        <Link to="/clienti" className="card px-4 py-2 text-sm">☺ Clienti</Link>
        <Link to="/filamenti" className="card px-4 py-2 text-sm">◎ Filamenti</Link>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="mb-1 font-semibold">Parametri di costo</h2>
          <p className="mb-4 text-xs text-stone-500">Valgono per i nuovi ordini e per i costi mostrati nel catalogo. Gli ordini già salvati mantengono il costo calcolato all'epoca.</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Luce (€ / minuto)"><input className="input" inputMode="decimal" value={s.energyCostPerMin} onChange={(e) => setS({ ...s, energyCostPerMin: n(e.target.value) })} /></Field>
            <Field label="Manutenzione (€ / minuto)"><input className="input" inputMode="decimal" value={s.maintenanceCostPerMin} onChange={(e) => setS({ ...s, maintenanceCostPerMin: n(e.target.value) })} /></Field>
            <Field label="Confezione predefinita (€)"><input className="input" inputMode="decimal" value={s.defaultPackagingCost} onChange={(e) => setS({ ...s, defaultPackagingCost: n(e.target.value) })} /></Field>
            <Field label="Avviso scorta bassa (g)"><input className="input" inputMode="decimal" value={s.lowStockG} onChange={(e) => setS({ ...s, lowStockG: n(e.target.value) })} /></Field>
            <Field label="Chi stampa (separati da virgola)" className="col-span-2"><input className="input" value={makers} onChange={(e) => setMakers(e.target.value)} /></Field>
          </div>
          <Button className="mt-4" onClick={save}>{saved ? 'Salvato ✓' : 'Salva parametri'}</Button>
        </section>

        <section className="card p-5">
          <h2 className="mb-1 font-semibold">Membri del team</h2>
          <p className="mb-4 text-xs text-stone-500">Solo questi account Google possono vedere e modificare i dati.</p>
          <ul className="mb-3 divide-y divide-stone-100 text-sm">
            {members.map((m) => (
              <li key={m} className="flex items-center justify-between py-2">
                <span>{m}{m === user.email?.toLowerCase() && <span className="ml-2 text-xs text-stone-400">(tu)</span>}</span>
                {m !== user.email?.toLowerCase() && <button className="text-xs text-red-600 hover:underline" onClick={() => removeMember(m)}>Rimuovi</button>}
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <input className="input" placeholder="email@gmail.com" value={newMember} onChange={(e) => setNewMember(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addMember()} />
            <Button onClick={addMember}>Aggiungi</Button>
          </div>
        </section>

        <section className="card p-5">
          <h2 className="mb-1 font-semibold">Importa dal foglio Excel</h2>
          <p className="mb-4 text-xs text-stone-500">
            Carica i dati di <b>Sales.xlsx</b> (16 filamenti, 8 prodotti con le varianti di colore, 4 ordini).
            Da fare una sola volta, al primo avvio.
          </p>
          <Button variant="secondary" onClick={doImport} disabled={importing}>{importing ? 'Importazione…' : 'Importa dati iniziali'}</Button>
        </section>
      </div>
      {msg && <p className="mt-4 text-sm text-stone-700">{msg}</p>}
    </>
  )
}
