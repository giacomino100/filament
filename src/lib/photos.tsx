import { useEffect, useState, type ImgHTMLAttributes } from 'react'
import { addDoc, collection, deleteDoc, doc, getDoc } from 'firebase/firestore'
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage'
import { db, storage } from '../firebase'
import type { Photo } from '../types'
import { compressImage } from './image'

/**
 * Le foto vanno su Cloud Storage. Se Storage non è ancora attivo sul progetto,
 * la foto viene compressa e salvata in Firestore (collezione productPhotos):
 * in quel caso url/path iniziano con "fs:".
 */
const FS = 'fs:'
const MAX_DOC_CHARS = 900_000

const blobToDataUrl = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(r.result as string)
    r.onerror = () => rej(r.error)
    r.readAsDataURL(b)
  })

export async function uploadProductPhoto(productId: string, file: File): Promise<Photo> {
  const blob = await compressImage(file)
  const path = `products/${productId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`
  try {
    const r = ref(storage, path)
    await uploadBytes(r, blob, { contentType: 'image/jpeg', cacheControl: 'public, max-age=31536000' })
    return { path, url: await getDownloadURL(r) }
  } catch (e) {
    console.warn('Storage non disponibile, salvo la foto in Firestore', e)
  }
  // Riserva: immagine più piccola dentro un documento Firestore (limite 1 MB)
  let data = await blobToDataUrl(await compressImage(file, 1200, 0.8))
  if (data.length > MAX_DOC_CHARS) data = await blobToDataUrl(await compressImage(file, 900, 0.7))
  if (data.length > MAX_DOC_CHARS) throw new Error('Foto troppo grande')
  const d = await addDoc(collection(db, 'productPhotos'), { productId, data })
  return { path: FS + d.id, url: FS + d.id }
}

export async function deletePhotoFile(path: string) {
  try {
    if (path.startsWith(FS)) await deleteDoc(doc(db, 'productPhotos', path.slice(FS.length)))
    else await deleteObject(ref(storage, path))
  } catch {
    /* già eliminata */
  }
}

const cache = new Map<string, Promise<string>>()
function resolve(url: string): Promise<string> {
  if (!url.startsWith(FS)) return Promise.resolve(url)
  let p = cache.get(url)
  if (!p) {
    p = getDoc(doc(db, 'productPhotos', url.slice(FS.length))).then((s) => (s.data()?.data as string) ?? '')
    cache.set(url, p)
  }
  return p
}

export function usePhotoUrl(url?: string) {
  const [src, setSrc] = useState(url && !url.startsWith(FS) ? url : '')
  useEffect(() => {
    let alive = true
    if (url) resolve(url).then((s) => alive && setSrc(s))
    return () => { alive = false }
  }, [url])
  return src
}

export function PhotoImg({ photo, ...rest }: { photo: Photo } & ImgHTMLAttributes<HTMLImageElement>) {
  const src = usePhotoUrl(photo.url)
  return src ? <img src={src} {...rest} /> : <div className={`animate-pulse bg-stone-200 ${rest.className ?? ''}`} />
}
