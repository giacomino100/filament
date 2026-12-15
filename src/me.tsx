import { createContext, useContext, type ReactNode } from 'react'
import type { User } from 'firebase/auth'
import { useData } from './data'

interface Me {
  user: User
  /** Nome nel team collegato a questo account (Impostazioni → Membri del team) */
  maker?: string
}

const Ctx = createContext<Me | null>(null)

export function MeProvider({ user, children }: { user: User; children: ReactNode }) {
  const { settings } = useData()
  const maker = settings.memberMakers[(user.email ?? '').toLowerCase()] || undefined
  return <Ctx.Provider value={{ user, maker }}>{children}</Ctx.Provider>
}

export function useMe() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useMe fuori da MeProvider')
  return v
}
