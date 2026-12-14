import { initializeApp } from 'firebase/app'
import { getAnalytics, isSupported } from 'firebase/analytics'
import { getAuth, GoogleAuthProvider } from 'firebase/auth'
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore'
import { getStorage } from 'firebase/storage'

// La config web di Firebase non è un segreto: l'accesso ai dati è protetto
// dalle regole di sicurezza (firestore.rules / storage.rules).
const firebaseConfig = {
  apiKey: 'AIzaSyCvAyiBu_4bwus2oujNC2EN5zmiEO9f9Fs',
  authDomain: 'filament-3d1a1.firebaseapp.com',
  projectId: 'filament-3d1a1',
  storageBucket: 'filament-3d1a1.firebasestorage.app',
  messagingSenderId: '263033771445',
  appId: '1:263033771445:web:40754d88c13203ea06f5fc',
  measurementId: 'G-CDQ37H8VG0',
}

export const app = initializeApp(firebaseConfig)
export const auth = getAuth(app)
export const googleProvider = new GoogleAuthProvider()
// Cache offline: l'app resta veloce e funziona anche con connessione instabile
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
})
export const storage = getStorage(app)

isSupported().then((ok) => ok && getAnalytics(app)).catch(() => {})
