import { useEffect, type ButtonHTMLAttributes, type ReactNode } from 'react'
import type { Filament, ItemState, OrderStatus } from '../types'
import { ITEM_STATES, ITEM_STATE_LABEL, STATUS_LABEL } from '../types'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
const variants: Record<Variant, string> = {
  primary: 'bg-stone-900 text-white hover:bg-stone-700',
  secondary: 'border border-stone-300 bg-white text-stone-800 hover:bg-stone-100',
  ghost: 'text-stone-600 hover:bg-stone-100',
  danger: 'bg-red-600 text-white hover:bg-red-700',
}

export function Button({
  variant = 'primary', size = 'md', className = '', ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' }) {
  const s = size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-sm'
  return (
    <button
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${s} ${variants[variant]} ${className}`}
      {...rest}
    />
  )
}

export function Modal({
  open, onClose, title, children, footer, wide,
}: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-stone-900/40 p-0 sm:items-center sm:p-4" onMouseDown={onClose}>
      <div
        className={`flex max-h-[95vh] w-full flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl ${wide ? 'sm:max-w-4xl' : 'sm:max-w-lg'}`}
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3.5">
          <h2 className="text-base font-semibold">{title}</h2>
          <button onClick={onClose} className="rounded-md p-1 text-stone-500 hover:bg-stone-100" aria-label="Chiudi">✕</button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-stone-200 px-5 py-3">{footer}</div>}
      </div>
    </div>
  )
}

export function Field({ label, children, hint, className = '' }: { label: string; children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-stone-500">{hint}</span>}
    </label>
  )
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-stone-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'good' | 'warn' }) {
  return (
    <div className="card p-4">
      <div className="text-xs font-medium text-stone-500">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular ${tone === 'good' ? 'text-emerald-700' : tone === 'warn' ? 'text-amber-700' : ''}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-stone-500">{sub}</div>}
    </div>
  )
}

export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center gap-3 px-6 py-12 text-center text-sm text-stone-500">
      {children}
      {action}
    </div>
  )
}

export const statusStyle: Record<OrderStatus, string> = {
  da_stampare: 'bg-amber-50 text-amber-800 ring-amber-200',
  in_stampa: 'bg-sky-50 text-sky-800 ring-sky-200',
  pronto: 'bg-violet-50 text-violet-800 ring-violet-200',
  consegnato: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  annullato: 'bg-stone-100 text-stone-500 ring-stone-200',
}
const statusIcon: Record<OrderStatus, string> = {
  da_stampare: '○', in_stampa: '◐', pronto: '●', consegnato: '✓', annullato: '✕',
}

export function StatusBadge({ status }: { status: OrderStatus }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${statusStyle[status]}`}>
      <span aria-hidden>{statusIcon[status]}</span>
      {STATUS_LABEL[status]}
    </span>
  )
}

const itemStateStyle: Record<ItemState, string> = {
  da_stampare: 'bg-amber-100 text-amber-900',
  in_stampa: 'bg-sky-100 text-sky-900',
  stampato: 'bg-emerald-100 text-emerald-900',
}
const itemStateIcon: Record<ItemState, string> = { da_stampare: '○', in_stampa: '◐', stampato: '✓' }

/** Stato di un articolo, modificabile con un clic */
export function ItemStateControl({ value, onChange, label }: { value: ItemState; onChange: (v: ItemState) => void; label: string }) {
  return (
    <span role="group" aria-label={`Stato di ${label}`} className="inline-flex shrink-0 rounded-lg border border-stone-200 bg-white p-0.5">
      {ITEM_STATES.map((s) => (
        <button key={s} type="button" aria-pressed={value === s} onClick={() => value !== s && onChange(s)}
          className={`whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-medium transition ${value === s ? itemStateStyle[s] : 'text-stone-500 hover:bg-stone-100 hover:text-stone-800'}`}>
          {value === s && <span aria-hidden>{itemStateIcon[s]} </span>}{ITEM_STATE_LABEL[s]}
        </button>
      ))}
    </span>
  )
}

const NAME_HEX: [RegExp, string][] = [
  [/oro/i, '#d4a72c'], [/avorio/i, '#efe6cf'], [/osso/i, '#e8e0cc'], [/bianco/i, '#ffffff'],
  [/nero/i, '#1c1917'], [/rosso/i, '#dc2626'], [/arancio/i, '#f97316'], [/giallo/i, '#facc15'],
  [/azzurro/i, '#38bdf8'], [/blu/i, '#1d4ed8'], [/smeraldo/i, '#059669'], [/pino/i, '#166534'],
  [/verde/i, '#16a34a'], [/grigio/i, '#9ca3af'], [/viola/i, '#7c3aed'], [/rosa/i, '#f472b6'],
]
export const guessHex = (name: string) => NAME_HEX.find(([r]) => r.test(name))?.[1] ?? '#a8a29e'
export const filamentHex = (f?: Pick<Filament, 'hex' | 'name'>) => (f ? f.hex || guessHex(f.name) : '#d6d3d1')

export function ColorChip({ filament, name, small }: { filament?: Filament; name?: string; small?: boolean }) {
  const label = filament?.name ?? name ?? '—'
  const silk = /silk/i.test(label)
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-white ${small ? 'px-1.5 py-0 text-[11px]' : 'px-2 py-0.5 text-xs'} text-stone-700`}>
      <span
        className={`inline-block rounded-full ring-1 ring-stone-300 ${small ? 'h-2.5 w-2.5' : 'h-3 w-3'}`}
        style={{ background: silk ? `linear-gradient(135deg, ${filamentHex(filament ?? { name: label })}, #fff 60%, ${filamentHex(filament ?? { name: label })})` : filamentHex(filament ?? { name: label }) }}
      />
      {label}
    </span>
  )
}

export function SearchInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400">⌕</span>
      <input className="input pl-8" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder ?? 'Cerca…'} />
    </div>
  )
}

export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[] }) {
  return (
    <div className="inline-flex flex-wrap rounded-lg border border-stone-200 bg-white p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${value === o.value ? 'bg-stone-900 text-white' : 'text-stone-600 hover:bg-stone-100'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function confirmAsk(msg: string) {
  return window.confirm(msg)
}
