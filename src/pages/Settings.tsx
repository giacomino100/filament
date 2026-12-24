import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { onSnapshot } from 'firebase/firestore'
import type { User } from 'firebase/auth'
import { accessRef, saveMemberMaker, saveSettings, setMembers, useData } from '../data'
import type { Settings } from '../types'
import { Button, Field, PageHeader, confirmAsk } from '../components/ui'

export default function SettingsPage({ user }: { user: User }) {
  const { settings } = useData()
  const [s, setS] = useState<Settings>(settings)
  const [makers, setMakers] = useState(settings.makers.join(', '))
  const [saved, setSaved] = useState(false)
  const [members, setMembersState] = useState<string[]>([])
  const [newMember, setNewMember] = useState('')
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

  return (
    <>
      <PageHeader title="Impostazioni" />
      <div className="mb-6 flex flex-wrap gap-2 md:hidden">
        <Link to="/clienti" className="card px-4 py-2 text-sm">☺ Clienti</Link>
        <Link to="/filamenti" className="card px-4 py-2 text-sm">◎ Filamenti</Link>
        <Link to="/bobine" className="card px-4 py-2 text-sm">⇄ Bobine</Link>
        <Link to="/ripartizione" className="card px-4 py-2 text-sm">€ Ripartizione</Link>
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
            <Field label="Persone del team (separate da virgola)" className="col-span-2" hint="Sono i nomi a cui assegnare gli articoli degli ordini."><input className="input" value={makers} onChange={(e) => setMakers(e.target.value)} /></Field>
          </div>
          <Button className="mt-4" onClick={save}>{saved ? 'Salvato ✓' : 'Salva parametri'}</Button>
        </section>

        <section className="card p-5">
          <h2 className="mb-1 font-semibold">Membri del team</h2>
          <p className="mb-4 text-xs text-stone-500">
            Solo questi account Google possono vedere e modificare i dati. Scegli il nome di ognuno:
            serve per il filtro <b>"I miei"</b> e per assegnare in automatico gli ordini che crea.
          </p>
          <ul className="mb-3 divide-y divide-stone-100 text-sm">
            {members.map((m) => (
              <li key={m} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span className="min-w-0 flex-1 truncate">{m}{m === user.email?.toLowerCase() && <span className="ml-2 text-xs text-stone-400">(tu)</span>}</span>
                <select className="input w-36 py-1 text-xs" value={settings.memberMakers[m] ?? ''} onChange={(e) => saveMemberMaker(m, e.target.value)} title="Nome nel team">
                  <option value="">— Nome —</option>
                  {settings.makers.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
                {m !== user.email?.toLowerCase()
                  ? <button className="w-14 text-right text-xs text-red-600 hover:underline" onClick={() => removeMember(m)}>Rimuovi</button>
                  : <span className="w-14" />}
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <input className="input" placeholder="email@gmail.com" value={newMember} onChange={(e) => setNewMember(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addMember()} />
            <Button onClick={addMember}>Aggiungi</Button>
          </div>
        </section>
      </div>
      {msg && <p className="mt-4 text-sm text-stone-700">{msg}</p>}
    </>
  )
}
