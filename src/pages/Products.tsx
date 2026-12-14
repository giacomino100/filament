import { useMemo, useRef, useState } from 'react'
import { deletePhotoFile, deleteProduct, newId, saveProduct, uploadProductPhoto, useData } from '../data'
import { productCost } from '../lib/calc'
import { fmtEur, fmtGrams, fmtMinutes, fmtPct, norm } from '../lib/format'
import type { Photo, Product } from '../types'
import { PhotoImg } from '../lib/photos'
import { Button, ColorChip, Empty, Field, Modal, PageHeader, SearchInput, Segmented, confirmAsk } from '../components/ui'

type Sort = 'name' | 'margin' | 'sold'

/** Le miniature stanno nella scheda prodotto (limite Firestore 1 MiB per documento) */
const MAX_PHOTOS = 20

export default function Products() {
  const { products, filamentById, settings, orders } = useData()
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<Sort>('name')
  const [showInactive, setShowInactive] = useState(false)
  const [editing, setEditing] = useState<Product | null>(null)
  const [viewer, setViewer] = useState<{ photos: Photo[]; i: number } | null>(null)

  const sold = useMemo(() => {
    const m = new Map<string, number>()
    for (const o of orders) if (o.status !== 'annullato') for (const i of o.items) m.set(i.productId, (m.get(i.productId) ?? 0) + i.qty)
    return m
  }, [orders])

  const rows = useMemo(() => {
    const list = products
      .filter((p) => showInactive || p.active !== false)
      .filter((p) => !q || norm(`${p.name} ${p.format} ${Object.keys(p.legacyCodes ?? {}).join(' ')}`).includes(norm(q)))
      .map((p) => {
        const costs = (p.filamentIds.length ? p.filamentIds : ['']).map((fid) => productCost(p, filamentById.get(fid), settings).total)
        const maxCost = Math.max(...costs)
        const minCost = Math.min(...costs)
        return { p, minCost, maxCost, margin: p.price ? (p.price - maxCost) / p.price : 0, sold: sold.get(p.id) ?? 0 }
      })
    if (sort === 'margin') list.sort((a, b) => b.margin - a.margin)
    else if (sort === 'sold') list.sort((a, b) => b.sold - a.sold)
    return list
  }, [products, q, sort, showInactive, filamentById, settings, sold])

  const blank = (): Product => ({
    id: newId('products'), name: '', format: 'Unico', grams: 0, printMinutes: 0,
    packagingCost: settings.defaultPackagingCost, price: 0, filamentIds: [], photos: [], notes: '', active: true,
  })

  return (
    <>
      <PageHeader
        title="Prodotti"
        subtitle={`${products.filter((p) => p.active !== false).length} prodotti a catalogo`}
        actions={<Button onClick={() => setEditing(blank())}>+ Nuovo prodotto</Button>}
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="w-full sm:w-72"><SearchInput value={q} onChange={setQ} placeholder="Cerca nome, formato o codice…" /></div>
        <Segmented value={sort} onChange={setSort} options={[
          { value: 'name', label: 'A–Z' }, { value: 'margin', label: 'Margine' }, { value: 'sold', label: 'Più venduti' },
        ]} />
        <label className="flex items-center gap-1.5 text-xs text-stone-600">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Mostra non attivi
        </label>
      </div>

      {rows.length === 0 ? (
        <Empty action={<Button onClick={() => setEditing(blank())}>Aggiungi il primo prodotto</Button>}>Nessun prodotto trovato.</Empty>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {rows.map(({ p, minCost, maxCost, margin, sold }) => (
            <div key={p.id} className={`card flex flex-col overflow-hidden ${p.active === false ? 'opacity-60' : ''}`}>
              <button
                className="relative aspect-[4/3] bg-stone-100"
                onClick={() => (p.photos.length ? setViewer({ photos: p.photos, i: 0 }) : setEditing(p))}
              >
                {p.photos[0] ? (
                  <PhotoImg photo={p.photos[0]} alt={p.name} loading="lazy" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full flex-col items-center justify-center gap-1 text-stone-400">
                    <span className="text-3xl">📷</span>
                    <span className="text-xs">Aggiungi foto</span>
                  </div>
                )}
                {p.photos.length > 1 && (
                  <span className="absolute bottom-2 right-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] text-white">{p.photos.length} foto</span>
                )}
              </button>
              <div className="flex flex-1 flex-col gap-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold">{p.name}</div>
                    <div className="text-xs text-stone-500">{p.format} · {fmtGrams(p.grams)} · {fmtMinutes(p.printMinutes)}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-semibold tabular">{fmtEur(p.price)}</div>
                    <div className="text-[11px] text-stone-500 tabular">
                      costo {minCost === maxCost ? fmtEur(maxCost) : `${fmtEur(minCost)}–${fmtEur(maxCost)}`}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {p.filamentIds.map((fid) => <ColorChip key={fid} filament={filamentById.get(fid)} small />)}
                </div>
                <div className="mt-auto flex items-center justify-between pt-2 text-xs">
                  <span className={`font-medium ${margin < 0.3 ? 'text-amber-700' : 'text-emerald-700'}`}>
                    Margine {fmtPct(margin)} · {fmtEur(p.price - maxCost)}
                  </span>
                  <span className="text-stone-500">{sold} venduti</span>
                </div>
                <Button variant="secondary" size="sm" onClick={() => setEditing(p)}>Modifica</Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && <ProductForm key={editing.id} initial={editing} isNew={!products.some((p) => p.id === editing.id)} onClose={() => setEditing(null)} />}
      {viewer && <PhotoViewer {...viewer} onClose={() => setViewer(null)} />}
    </>
  )
}

function PhotoViewer({ photos, i, onClose }: { photos: Photo[]; i: number; onClose: () => void }) {
  const [idx, setIdx] = useState(i)
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4" onClick={onClose}>
      <PhotoImg full key={photos[idx].path} photo={photos[idx]} className="max-h-full max-w-full rounded-lg object-contain" onClick={(e) => e.stopPropagation()} />
      {photos.length > 1 && (
        <>
          <button className="absolute left-4 top-1/2 rounded-full bg-white/20 px-3 py-2 text-2xl text-white" onClick={(e) => { e.stopPropagation(); setIdx((idx - 1 + photos.length) % photos.length) }}>‹</button>
          <button className="absolute right-4 top-1/2 rounded-full bg-white/20 px-3 py-2 text-2xl text-white" onClick={(e) => { e.stopPropagation(); setIdx((idx + 1) % photos.length) }}>›</button>
        </>
      )}
      <button className="absolute right-4 top-4 text-2xl text-white" onClick={onClose}>✕</button>
    </div>
  )
}

function ProductForm({ initial, isNew, onClose }: { initial: Product; isNew: boolean; onClose: () => void }) {
  const { filaments, filamentById, settings } = useData()
  const [p, setP] = useState<Product>(initial)
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(0)
  const [error, setError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const uploaded = useRef<string[]>([])
  const set = <K extends keyof Product>(k: K, v: Product[K]) => setP((x) => ({ ...x, [k]: v }))
  const num = (v: string) => (v === '' ? 0 : Number(v.replace(',', '.')))

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return
    if (p.photos.length + files.length > MAX_PHOTOS) return setError(`Massimo ${MAX_PHOTOS} foto per prodotto`)
    setError('')
    setUploading((n) => n + files.length)
    await Promise.all([...files].map(async (f) => {
      try {
        const ph = await uploadProductPhoto(p.id, f)
        uploaded.current.push(ph.path)
        setP((x) => ({ ...x, photos: [...x.photos, ph] }))
      } catch (e) {
        setError(`Caricamento non riuscito: ${(e as Error).message}`)
      } finally {
        setUploading((n) => n - 1)
      }
    }))
  }

  const removePhoto = (ph: Photo) => setP((x) => ({ ...x, photos: x.photos.filter((y) => y.path !== ph.path) }))
  const makeCover = (ph: Photo) => setP((x) => ({ ...x, photos: [ph, ...x.photos.filter((y) => y.path !== ph.path)] }))

  const cancel = () => {
    // elimina le foto caricate in questa sessione e non salvate
    uploaded.current.forEach(deletePhotoFile)
    onClose()
  }

  const save = async () => {
    if (!p.name.trim()) return setError('Inserisci il nome del prodotto')
    setBusy(true)
    try {
      await saveProduct({ ...p, name: p.name.trim(), format: p.format.trim() })
      // rimuove dallo storage le foto tolte dal prodotto
      const kept = new Set(p.photos.map((x) => x.path))
      initial.photos.filter((x) => !kept.has(x.path)).forEach((x) => deletePhotoFile(x.path))
      onClose()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!confirmAsk(`Eliminare "${p.name}" e le sue foto?`)) return
    setBusy(true)
    await deleteProduct(initial)
    onClose()
  }

  const toggleFil = (id: string) =>
    set('filamentIds', p.filamentIds.includes(id) ? p.filamentIds.filter((x) => x !== id) : [...p.filamentIds, id])

  return (
    <Modal open onClose={cancel} wide title={isNew ? 'Nuovo prodotto' : `Modifica · ${initial.name}`}
      footer={<>
        {!isNew && <Button variant="ghost" className="mr-auto text-red-600" onClick={remove} disabled={busy}>Elimina</Button>}
        <Button variant="secondary" onClick={cancel}>Annulla</Button>
        <Button onClick={save} disabled={busy || uploading > 0}>{uploading ? 'Caricamento foto…' : 'Salva'}</Button>
      </>}
    >
      <div className="grid gap-6 md:grid-cols-[1fr_280px]">
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Nome" className="col-span-2 sm:col-span-1"><input className="input" value={p.name} onChange={(e) => set('name', e.target.value)} autoFocus /></Field>
            <Field label="Formato / variante" className="col-span-2 sm:col-span-1"><input className="input" value={p.format} onChange={(e) => set('format', e.target.value)} placeholder="es. 21 cm, Unico" /></Field>
            <Field label="Grammi di filamento"><input className="input" inputMode="decimal" value={p.grams || ''} onChange={(e) => set('grams', num(e.target.value))} /></Field>
            <Field label="Tempo di stampa (min)" hint={p.printMinutes ? fmtMinutes(p.printMinutes) : undefined}>
              <input className="input" inputMode="decimal" value={p.printMinutes || ''} onChange={(e) => set('printMinutes', num(e.target.value))} />
            </Field>
            <Field label="Costo confezione (€)"><input className="input" inputMode="decimal" value={p.packagingCost} onChange={(e) => set('packagingCost', num(e.target.value))} /></Field>
            <Field label="Prezzo di vendita (€)"><input className="input" inputMode="decimal" value={p.price || ''} onChange={(e) => set('price', num(e.target.value))} /></Field>
          </div>

          <div>
            <span className="label">Colori disponibili</span>
            <div className="flex flex-wrap gap-1.5">
              {filaments.map((f) => (
                <button key={f.id} type="button" onClick={() => toggleFil(f.id)}
                  className={`rounded-full ring-2 transition ${p.filamentIds.includes(f.id) ? 'ring-brand-500' : 'ring-transparent opacity-60 hover:opacity-100'}`}>
                  <ColorChip filament={f} />
                </button>
              ))}
            </div>
          </div>

          <Field label="Note"><textarea className="input min-h-16" value={p.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Impostazioni di stampa, file STL, supporti…" /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={p.active !== false} onChange={(e) => set('active', e.target.checked)} /> Prodotto attivo a catalogo</label>

          <div>
            <span className="label">Foto</span>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {p.photos.map((ph, i) => (
                <div key={ph.path} className="group relative aspect-square overflow-hidden rounded-lg bg-stone-100">
                  <PhotoImg photo={ph} className="h-full w-full object-cover" />
                  {i === 0 && <span className="absolute left-1 top-1 rounded bg-black/60 px-1.5 text-[10px] text-white">Copertina</span>}
                  <div className="absolute inset-x-0 bottom-0 flex justify-between gap-1 bg-gradient-to-t from-black/70 p-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
                    {i !== 0 ? <button className="rounded bg-white/90 px-1.5 text-[10px]" onClick={() => makeCover(ph)}>★ Copertina</button> : <span />}
                    <button className="rounded bg-white/90 px-1.5 text-[10px] text-red-600" onClick={() => removePhoto(ph)}>Rimuovi</button>
                  </div>
                </div>
              ))}
              {Array.from({ length: uploading }).map((_, i) => (
                <div key={`u${i}`} className="flex aspect-square animate-pulse items-center justify-center rounded-lg bg-stone-100 text-xs text-stone-400">Caricamento…</div>
              ))}
              <button type="button" onClick={() => fileRef.current?.click()}
                className="flex aspect-square flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-stone-300 text-stone-500 hover:border-brand-500 hover:text-brand-600">
                <span className="text-2xl">＋</span><span className="text-xs">Aggiungi foto</span>
              </button>
            </div>
            <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { onFiles(e.target.files); e.target.value = '' }} />
            <p className="mt-1 text-xs text-stone-500">Le foto vengono compresse e salvate gratis nel database (più una miniatura per le liste).</p>
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>

        <aside className="space-y-3">
          <div className="rounded-xl bg-stone-50 p-4">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-500">Costo per colore</div>
            {(p.filamentIds.length ? p.filamentIds : ['']).map((fid) => {
              const f = filamentById.get(fid)
              const c = productCost(p, f, settings)
              const profit = p.price - c.total
              return (
                <div key={fid || 'none'} className="mb-3 border-b border-stone-200 pb-3 last:mb-0 last:border-0 last:pb-0">
                  <div className="mb-1.5">{f ? <ColorChip filament={f} small /> : <span className="text-xs text-stone-500">Nessun colore selezionato</span>}</div>
                  <dl className="grid grid-cols-2 gap-y-0.5 text-xs tabular">
                    <dt className="text-stone-500">Filamento</dt><dd className="text-right">{fmtEur(c.filament)}</dd>
                    <dt className="text-stone-500">Luce</dt><dd className="text-right">{fmtEur(c.energy)}</dd>
                    <dt className="text-stone-500">Manutenzione</dt><dd className="text-right">{fmtEur(c.maintenance)}</dd>
                    <dt className="text-stone-500">Confezione</dt><dd className="text-right">{fmtEur(c.packaging)}</dd>
                    <dt className="font-medium">Totale costo</dt><dd className="text-right font-medium">{fmtEur(c.total)}</dd>
                    <dt className="font-medium">Guadagno</dt>
                    <dd className={`text-right font-semibold ${profit < 0 ? 'text-red-600' : 'text-emerald-700'}`}>{fmtEur(profit)} {p.price ? `(${fmtPct(profit / p.price)})` : ''}</dd>
                  </dl>
                </div>
              )
            })}
          </div>
          {p.legacyCodes && Object.keys(p.legacyCodes).length > 0 && (
            <div className="text-xs text-stone-500">
              Codici Excel: {Object.entries(p.legacyCodes).map(([c, fid]) => `${c} (${filamentById.get(fid)?.name ?? fid})`).join(', ')}
            </div>
          )}
        </aside>
      </div>
    </Modal>
  )
}
