import type { OrderItem } from '../types'
import { useData } from '../data'
import { useMe } from '../me'
import { Segmented } from './ui'

/** Chi ha in carico l'articolo: il responsabile, o (per gli articoli vecchi) chi l'ha stampato */
export const owner = (i: OrderItem) => i.assignee || i.printedBy || ''

/** Colori fissi per persona, nell'ordine dell'elenco "Chi stampa" (il colore segue la persona) */
const PALETTE = ['#257de0', '#f47230', '#00a888', '#6a4ce2', '#e24d8b', '#0aac23', '#d28e05', '#ec4647']

export function usePersonColor() {
  const { settings } = useData()
  return (name: string) => {
    const i = settings.makers.indexOf(name)
    if (i >= 0) return PALETTE[i % PALETTE.length]
    let h = 0
    for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0
    return PALETTE[h % PALETTE.length]
  }
}

/** Pallino con iniziale + nome (mai solo colore). Senza nome: "Da assegnare". */
export function PersonChip({ name, size = 'md', showName = true }: { name?: string; size?: 'sm' | 'md'; showName?: boolean }) {
  const color = usePersonColor()
  const dot = size === 'sm' ? 'h-4 w-4 text-[9px]' : 'h-5 w-5 text-[10px]'
  if (!name)
    return (
      <span className={`inline-flex items-center gap-1 ${size === 'sm' ? 'text-[11px]' : 'text-xs'} font-medium text-amber-700`} title="Nessuno ha in carico questo articolo">
        <span className={`inline-flex ${dot} items-center justify-center rounded-full border border-dashed border-amber-500 font-semibold`}>?</span>
        {showName && 'Da assegnare'}
      </span>
    )
  return (
    <span className={`inline-flex items-center gap-1 ${size === 'sm' ? 'text-[11px]' : 'text-xs'} font-medium text-stone-700`} title={`In carico a ${name}`}>
      <span className={`inline-flex ${dot} items-center justify-center rounded-full font-semibold text-white`} style={{ background: color(name) }}>
        {name.slice(0, 1).toUpperCase()}
      </span>
      {showName && name}
    </span>
  )
}

/** Menu per scegliere il responsabile */
export function AssigneeSelect({ value, onChange, className = '' }: { value?: string; onChange: (v: string) => void; className?: string }) {
  const { settings } = useData()
  const names = value && !settings.makers.includes(value) ? [...settings.makers, value] : settings.makers
  return (
    <select className={`input ${className}`} value={value ?? ''} onChange={(e) => onChange(e.target.value)} title="In carico a">
      <option value="">— Da assegnare —</option>
      {names.map((m) => <option key={m} value={m}>{m}</option>)}
    </select>
  )
}

/** Filtro per persona: '' = tutti, '__none' = da assegnare, altrimenti il nome */
export const NONE = '__none'
export const matchesPerson = (i: OrderItem, who: string) => !who || (who === NONE ? !owner(i) : owner(i) === who)

export function PersonFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { settings } = useData()
  const { maker } = useMe()
  return (
    <Segmented
      value={value}
      onChange={onChange}
      options={[
        { value: '', label: 'Tutti' },
        // "I miei" per primo, poi gli altri del team
        ...[...settings.makers].sort((a, b) => Number(b === maker) - Number(a === maker)).map((m) => ({
          value: m,
          label: <span className="inline-flex items-center gap-1"><PersonChip name={m} size="sm" showName={false} />{m === maker ? `I miei (${m})` : m}</span>,
        })),
        { value: NONE, label: <span className="inline-flex items-center gap-1"><PersonChip size="sm" showName={false} />Da assegnare</span> },
      ]}
    />
  )
}
