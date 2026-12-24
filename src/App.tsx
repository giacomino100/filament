import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { signOut, type User } from 'firebase/auth'
import { auth } from './firebase'
import { AuthGate } from './AuthGate'
import { DataProvider, useData } from './data'
import { ConfirmProvider } from './components/confirm'
import { MeProvider } from './me'
import Dashboard from './pages/Dashboard'
import Orders from './pages/Orders'
import PrintQueue from './pages/PrintQueue'
import Products from './pages/Products'
import Filaments from './pages/Filaments'
import Customers from './pages/Customers'
import SettingsPage from './pages/Settings'
import Settlement from './pages/Settlement'
import CostSplit from './pages/CostSplit'

const NAV = [
  { to: '/', label: 'Dashboard', icon: '◧', end: true },
  { to: '/ordini', label: 'Ordini', icon: '☰' },
  { to: '/coda', label: 'Coda stampa', icon: '⎙' },
  { to: '/prodotti', label: 'Prodotti', icon: '◈' },
  { to: '/filamenti', label: 'Filamenti', icon: '◎' },
  { to: '/bobine', label: 'Bobine', icon: '⇄' },
  { to: '/clienti', label: 'Clienti', icon: '☺' },
  { to: '/impostazioni', label: 'Impostazioni', icon: '⚙' },
  { to: '/ripartizione', label: 'Ripartizione', icon: '€' },
]

function QueueBadge() {
  const { orders } = useData()
  const n = orders.filter((o) => o.status !== 'annullato' && o.status !== 'consegnato')
    .reduce((a, o) => a + o.items.filter((i) => !i.printed).reduce((b, i) => b + i.qty, 0), 0)
  return n ? <span className="ml-auto rounded-full bg-brand-500 px-1.5 text-[10px] font-semibold text-white tabular">{n}</span> : null
}

function Shell({ user }: { user: User }) {
  const { loading, error } = useData()
  return (
    <div className="flex min-h-full">
      <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col border-r border-stone-200 bg-white px-3 py-5 md:flex">
        <div className="mb-6 flex items-center gap-2.5 px-2">
          <img src="/favicon.png" alt="" className="h-9 w-9 shrink-0" />
          <div>
            <div className="font-semibold leading-tight">Filament</div>
            <div className="text-[11px] text-stone-500">Stampe 3D</div>
          </div>
        </div>
        <nav className="flex flex-1 flex-col gap-0.5">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) =>
                `flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition ${isActive ? 'bg-stone-900 text-white' : 'text-stone-700 hover:bg-stone-100'}`}
            >
              <span className="w-4 text-center opacity-80">{n.icon}</span>
              {n.label}
              {n.to === '/coda' && <QueueBadge />}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-stone-200 px-2 pt-3 text-xs text-stone-500">
          <div className="truncate" title={user.email ?? ''}>{user.displayName || user.email}</div>
          <button className="mt-1 underline hover:text-stone-800" onClick={() => signOut(auth)}>Esci</button>
        </div>
      </aside>

      <main className="min-w-0 flex-1 px-4 pb-24 pt-5 sm:px-6 md:pb-10 lg:px-8">
        {error ? (
          <div className="mx-auto mt-16 max-w-lg rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">
            <div className="mb-1 font-semibold">Errore di connessione al database</div>
            <p className="break-words font-mono text-xs">{error}</p>
            <p className="mt-3 text-xs text-red-700">Account: {user.email}</p>
            <button className="mt-4 rounded-lg bg-red-700 px-3 py-1.5 text-xs font-medium text-white" onClick={() => location.reload()}>Riprova</button>
          </div>
        ) : loading ? (
          <div className="py-20 text-center text-sm text-stone-500">Caricamento dati…</div>
        ) : (
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/ordini" element={<Orders />} />
            <Route path="/coda" element={<PrintQueue />} />
            <Route path="/prodotti" element={<Products />} />
            <Route path="/filamenti" element={<Filaments />} />
            <Route path="/bobine" element={<CostSplit />} />
            <Route path="/clienti" element={<Customers />} />
            <Route path="/impostazioni" element={<SettingsPage user={user} />} />
            <Route path="/ripartizione" element={<Settlement />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        )}
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t border-stone-200 bg-white/95 backdrop-blur md:hidden">
        {NAV.slice(0, 5).map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.end}
            className={({ isActive }) => `flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] ${isActive ? 'text-brand-600' : 'text-stone-500'}`}
          >
            <span className="text-lg leading-none">{n.icon}</span>
            {n.label}
          </NavLink>
        ))}
        <NavLink to="/impostazioni" className={({ isActive }) => `flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] ${isActive ? 'text-brand-600' : 'text-stone-500'}`}>
          <span className="text-lg leading-none">⋯</span>Altro
        </NavLink>
      </nav>
    </div>
  )
}

export default function App() {
  return (
    <AuthGate>
      {(user) => (
        <DataProvider>
          <MeProvider user={user}>
            <ConfirmProvider>
              <Shell user={user} />
            </ConfirmProvider>
          </MeProvider>
        </DataProvider>
      )}
    </AuthGate>
  )
}
