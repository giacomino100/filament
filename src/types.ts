import type { Timestamp } from 'firebase/firestore'

export interface Filament {
  id: string
  name: string
  /** Prezzo pagato per una bobina (€) */
  spoolCost: number
  /** Peso netto della bobina (g) */
  spoolWeightG: number
  /** Grammi ancora disponibili in magazzino */
  stockG: number
  /** Colore per i badge (facoltativo) */
  hex?: string
  notes?: string
}

export interface Photo {
  /** URL https (Storage) oppure riferimento a Firestore: "fsb:<id>" (byte) / "fs:<id>" (vecchio base64) */
  url: string
  path: string
  /** Miniatura JPEG piccola (data URL) salvata nella scheda prodotto, per liste veloci */
  thumb?: string
}

export interface Product {
  id: string
  name: string
  format: string
  grams: number
  printMinutes: number
  packagingCost: number
  /** Prezzo di vendita (con confezione) */
  price: number
  /** Colori/filamenti in cui viene stampato */
  filamentIds: string[]
  photos: Photo[]
  notes: string
  active: boolean
}

export type OrderStatus = 'da_stampare' | 'in_stampa' | 'pronto' | 'consegnato' | 'annullato'

export interface UnitCostBreakdown {
  filament: number
  energy: number
  maintenance: number
  packaging: number
}

export interface OrderItem {
  productId: string
  name: string
  format: string
  filamentId: string
  color: string
  qty: number
  unitPrice: number
  packaging: boolean
  grams: number
  printMinutes: number
  /** Costo unitario calcolato al momento dell'ordine */
  unitCost: number
  costBreakdown?: UnitCostBreakdown
  printed: boolean
  /** In stampa adesso (solo se non ancora stampato) */
  printing?: boolean
  printedBy?: string
  /** Persona del team che ha in carico l'articolo */
  assignee?: string
}

/** Articolo di un ordine su cui agire; `qty` = solo alcuni dei suoi pezzi (se manca, tutti) */
export interface ItemTarget {
  order: Order
  index: number
  qty?: number
}

export interface Order {
  id: string
  date: Timestamp
  /** Data di consegna concordata (facoltativa) */
  deliveryDate?: Timestamp
  customer: string
  items: OrderItem[]
  status: OrderStatus
  paid: boolean
  notes: string
  /** Prezzo finale concordato per l'intero ordine, se diverso dal calcolo. */
  agreedTotal?: number
  /** Importo effettivo dell'ordine. */
  total: number
  cost: number
  createdAt?: Timestamp
  updatedAt?: Timestamp
}

/** Acquisto di filamento: chi l'ha pagato, per ripartire il costo delle bobine */
export interface SpoolPurchase {
  id: string
  date: Timestamp
  filamentId: string
  paidBy: string
  /** Numero di bobine acquistate */
  spools: number
  /** Importo pagato in tutto (€) */
  cost: number
  /** Grammi acquistati in tutto */
  grams: number
  /** I grammi sono stati aggiunti alle scorte: vanno tolti se l'acquisto viene eliminato */
  addedToStock: boolean
  notes?: string
}

/** Rimborso tra persone del team per pareggiare il saldo delle bobine */
export interface SpoolRefund {
  id: string
  date: Timestamp
  from: string
  to: string
  amount: number
  notes?: string
}

export interface Settings {
  energyCostPerMin: number
  maintenanceCostPerMin: number
  defaultPackagingCost: number
  makers: string[]
  lowStockG: number
  /** email dell'account Google → nome nel team (per "I miei") */
  memberMakers: Record<string, string>
  /** Data (AAAA-MM-GG) da cui conta la ripartizione delle bobine; vuota = da sempre */
  costSplitFrom: string
}

export const DEFAULT_SETTINGS: Settings = {
  energyCostPerMin: 0.0015,
  maintenanceCostPerMin: 0.005,
  defaultPackagingCost: 0.5,
  makers: ['Giacomo', 'Claudio'],
  lowStockG: 150,
  memberMakers: {},
  costSplitFrom: '',
}

export const STATUS_LABEL: Record<OrderStatus, string> = {
  da_stampare: 'Da stampare',
  in_stampa: 'In stampa',
  pronto: 'Pronto',
  consegnato: 'Consegnato',
  annullato: 'Annullato',
}

/** Stato del singolo articolo */
export type ItemState = 'da_stampare' | 'in_stampa' | 'stampato'
export const ITEM_STATE_LABEL: Record<ItemState, string> = {
  da_stampare: 'Da stampare',
  in_stampa: 'In stampa',
  stampato: 'Stampato',
}
export const ITEM_STATES: ItemState[] = ['da_stampare', 'in_stampa', 'stampato']
export const itemState = (i: OrderItem): ItemState => (i.printed ? 'stampato' : i.printing ? 'in_stampa' : 'da_stampare')

export const STATUS_ORDER: OrderStatus[] = ['da_stampare', 'in_stampa', 'pronto', 'consegnato', 'annullato']
