import { useEffect, useState, type ImgHTMLAttributes } from 'react'
import { addDoc, Bytes, collection, deleteDoc, doc, getDoc, serverTimestamp } from 'firebase/firestore'
import { deleteObject, ref } from 'firebase/storage'
import { db, storage } from '../firebase'
import type { Photo } from '../types'
import { compressImage } from './image'

/**
 * Foto gratuite su Firestore (piano Spark: 1 GiB inclusi).
 *
 * - Foto intera: JPEG salvato come byte (tipo Bytes, senza l'ingombro del base64) in
 *   productPhotos/{id}; si scarica solo quando la apri. Riferimento: "fsb:<id>".
 * - Miniatura: JPEG piccolo (~20–30 KB) dentro la scheda del prodotto, così liste e
 *   griglie non fanno letture extra.
 *
 * Restano leggibili anche le foto vecchie: URL https di Cloud Storage e "fs:<id>" (base64).
 */
const FSB = 'fsb:'
const FS = 'fs:'
/** Limite di un documento Firestore: 1 MiB. Teniamo margine per gli altri campi. */
const MAX_BYTES = 900_000

const blobToDataUrl = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(r.result as string)
    r.onerror = () => rej(r.error)
    r.readAsDataURL(b)
  })

/** Comprime finché la foto entra in un documento Firestore */
async function compressToFit(file: File) {
  for (const [side, q] of [[1600, 0.82], [1280, 0.78], [1024, 0.72], [800, 0.7]] as const) {
    const b = await compressImage(file, side, q)
    if (b.size <= MAX_BYTES) return b
  }
  throw new Error('Foto troppo grande anche dopo la compressione')
}

export async function uploadProductPhoto(productId: string, file: File): Promise<Photo> {
  const [full, thumbBlob] = await Promise.all([compressToFit(file), compressImage(file, 400, 0.72)])
  const d = await addDoc(collection(db, 'productPhotos'), {
    productId,
    type: 'image/jpeg',
    size: full.size,
    data: Bytes.fromUint8Array(new Uint8Array(await full.arrayBuffer())),
    createdAt: serverTimestamp(),
  })
  return { path: FSB + d.id, url: FSB + d.id, thumb: await blobToDataUrl(thumbBlob) }
}

export async function deletePhotoFile(path: string) {
  try {
    if (path.startsWith(FSB)) await deleteDoc(doc(db, 'productPhotos', path.slice(FSB.length)))
    else if (path.startsWith(FS)) await deleteDoc(doc(db, 'productPhotos', path.slice(FS.length)))
    else await deleteObject(ref(storage, path))
  } catch {
    /* già eliminata */
  }
}

const cache = new Map<string, Promise<string>>()
function resolve(url: string): Promise<string> {
  if (!url.startsWith(FSB) && !url.startsWith(FS)) return Promise.resolve(url)
  let p = cache.get(url)
  if (!p) {
    const id = url.slice(url.startsWith(FSB) ? FSB.length : FS.length)
    p = getDoc(doc(db, 'productPhotos', id)).then((s) => {
      const data = s.data()?.data
      if (data instanceof Bytes) {
        const blob = new Blob([data.toUint8Array() as BlobPart], { type: s.data()?.type ?? 'image/jpeg' })
        return URL.createObjectURL(blob)
      }
      return (data as string) ?? ''
    })
    p.catch(() => cache.delete(url))
    cache.set(url, p)
  }
  return p
}

export function usePhotoUrl(url?: string) {
  const isRemoteRef = !!url && (url.startsWith(FSB) || url.startsWith(FS))
  const [src, setSrc] = useState(url && !isRemoteRef ? url : '')
  useEffect(() => {
    let alive = true
    if (url) resolve(url).then((s) => alive && setSrc(s)).catch(() => {})
    return () => { alive = false }
  }, [url])
  return src
}

/**
 * Mostra una foto prodotto. Di default usa la miniatura (nessuna lettura extra);
 * con `full` carica la foto intera mostrando nel frattempo la miniatura.
 */
export function PhotoImg({ photo, full, ...rest }: { photo: Photo; full?: boolean } & ImgHTMLAttributes<HTMLImageElement>) {
  const useThumb = !full && !!photo.thumb
  const src = usePhotoUrl(useThumb ? undefined : photo.url)
  const shown = useThumb ? photo.thumb : src || photo.thumb
  return shown ? <img src={shown} {...rest} /> : <div className={`animate-pulse bg-stone-200 ${rest.className ?? ''}`} />
}
