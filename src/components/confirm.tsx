import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'
import { Button, Modal } from './ui'

interface ConfirmOptions {
  title: string
  body?: ReactNode
  confirmLabel?: string
  danger?: boolean
}

const Ctx = createContext<((o: ConfirmOptions) => Promise<boolean>) | null>(null)

/** Finestra di conferma riutilizzabile: `if (await confirm({...})) ...` */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null)
  const resolver = useRef<(v: boolean) => void>(() => {})

  const confirm = useCallback((o: ConfirmOptions) => {
    setOpts(o)
    return new Promise<boolean>((res) => { resolver.current = res })
  }, [])

  const close = (v: boolean) => {
    resolver.current(v)
    setOpts(null)
  }

  return (
    <Ctx.Provider value={confirm}>
      {children}
      {opts && (
        <Modal open onClose={() => close(false)} title={opts.title}
          footer={<>
            <Button variant="secondary" onClick={() => close(false)}>Annulla</Button>
            <Button variant={opts.danger ? 'danger' : 'primary'} onClick={() => close(true)} autoFocus>{opts.confirmLabel ?? 'Conferma'}</Button>
          </>}>
          <div className="text-sm text-stone-700">{opts.body}</div>
        </Modal>
      )}
    </Ctx.Provider>
  )
}

export function useConfirm() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useConfirm fuori da ConfirmProvider')
  return c
}
