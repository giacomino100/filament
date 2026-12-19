import { useEffect, useState, type ReactNode } from 'react'
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth'
import { onSnapshot } from 'firebase/firestore'
import { auth, googleProvider } from './firebase'
import { accessRef, claimAccess } from './data'
import { Button } from './components/ui'

type Access = 'loading' | 'missing' | 'denied' | 'member'

function Screen({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <div className="card w-full max-w-sm p-7 text-center">
        <img src="/favicon.png" alt="" className="mx-auto mb-3 h-16 w-16" />
        <h1 className="text-xl font-semibold">Filament</h1>
        <p className="mb-6 text-sm text-stone-500">Gestione ordini e prodotti stampati in 3D</p>
        {children}
      </div>
    </div>
  )
}

export function AuthGate({ children }: { children: (user: User) => ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(undefined)
  const [access, setAccess] = useState<Access>('loading')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => onAuthStateChanged(auth, setUser), [])

  useEffect(() => {
    if (!user) return
    setAccess('loading')
    return onSnapshot(
      accessRef,
      { includeMetadataChanges: true },
      (s) => {
        // Aspetta che il server abbia confermato le modifiche all'elenco membri:
        // le regole di sicurezza lato server leggono quella versione.
        if (s.metadata.hasPendingWrites) return
        if (!s.exists()) return setAccess(s.metadata.fromCache ? 'loading' : 'missing')
        const emails: string[] = s.data().emails ?? []
        setAccess(emails.includes((user.email ?? '').toLowerCase()) ? 'member' : 'denied')
      },
      (e) => {
        setError(e.message)
        setAccess('denied')
      },
    )
  }, [user])

  const login = async () => {
    setError('')
    setBusy(true)
    try {
      await signInWithPopup(auth, googleProvider)
    } catch (e) {
      const code = (e as { code?: string }).code ?? ''
      setError(
        code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found'
          ? 'L\'accesso con Google non è ancora attivo: abilitalo in Firebase Console → Authentication → Sign-in method.'
          : code === 'auth/popup-closed-by-user' ? '' : (e as Error).message,
      )
    } finally {
      setBusy(false)
    }
  }

  if (user === undefined) return <Screen><p className="text-sm text-stone-500">Caricamento…</p></Screen>

  if (!user)
    return (
      <Screen>
        <Button className="w-full" onClick={login} disabled={busy}>
          <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.3 0-9.7-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
          Accedi con Google
        </Button>
        {error && <p className="mt-4 text-sm text-red-600">{error}</p>}
      </Screen>
    )

  if (access === 'loading') return <Screen><p className="text-sm text-stone-500">Verifica accesso…</p></Screen>

  if (access === 'missing')
    return (
      <Screen>
        <p className="mb-4 text-sm text-stone-600">
          Primo avvio: nessun membro configurato. Entra come primo membro del team con <b>{user.email}</b>.
          Potrai aggiungere gli altri da Impostazioni.
        </p>
        <Button className="w-full" disabled={busy} onClick={async () => {
          setBusy(true)
          try { await claimAccess(user.email!) } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
        }}>Configura e entra</Button>
        {error && <p className="mt-4 text-sm text-red-600">{error}</p>}
        <button className="mt-3 text-xs text-stone-500 underline" onClick={() => signOut(auth)}>Esci</button>
      </Screen>
    )

  if (access === 'denied')
    return (
      <Screen>
        <p className="text-sm text-stone-600">
          L'account <b>{user.email}</b> non è autorizzato. Chiedi a un membro del team di aggiungerlo in Impostazioni.
        </p>
        {error && <p className="mt-3 text-xs text-stone-400">{error}</p>}
        <Button variant="secondary" className="mt-5 w-full" onClick={() => signOut(auth)}>Cambia account</Button>
      </Screen>
    )

  return <>{children(user)}</>
}
