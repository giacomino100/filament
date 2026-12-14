# Filament · gestione stampe 3D

App web per gestire **prodotti**, **filamenti**, **ordini** e **coda di stampa** di un'attività di
oggetti stampati in 3D. Nasce dal foglio `Sales.xlsx` (fogli *Prezzario*, *Filamenti*, *Ordini*) e ne
riprende le formule di costo.

**Online:** https://filament-3d1a1.web.app

## Funzioni

| Sezione | Cosa fa |
|---|---|
| **Dashboard** | Fatturato e guadagno (mese e totale), da incassare, ordini aperti, tempo di stampa in coda, fatturato per mese, prodotti più venduti, filamenti in esaurimento |
| **Ordini** | Ordini con più articoli, colore e confezione per articolo, stato (da stampare → in stampa → pronto → consegnato), pagato/da incassare, chi ha stampato |
| **Coda stampa** | Tutto ciò che resta da stampare, **raggruppato per colore** (meno cambi bobina) con i pezzi uguali accorpati in lotti; tempo macchina, grammi necessari e avviso se il filamento non basta |
| **Prodotti** | Catalogo con **foto** (più foto per prodotto, copertina, ridimensionate in automatico), colori disponibili, costo dettagliato per colore, margine e pezzi venduti |
| **Filamenti** | Costo bobina, costo al grammo, **scorte di magazzino** che si scalano da sole quando un pezzo viene segnato come stampato, "+ Bobina" per ricaricare |
| **Clienti** | Riepilogo per cliente ricavato dagli ordini: speso, guadagno, da incassare |
| **Impostazioni** | Costo luce e manutenzione al minuto, confezione predefinita, chi stampa, membri del team, importazione del foglio Excel |

### Formule di costo (come nel foglio Excel)

```
costo filamento = grammi × (prezzo bobina / peso bobina)
costo luce       = minuti × 0,0015 €
manutenzione     = minuti × 0,005 €
costo totale     = filamento + luce + manutenzione + confezione (se prevista)
guadagno         = prezzo − costo totale
```

Il costo di ogni articolo viene salvato nell'ordine al momento della creazione, così cambiare i
prezzi dei filamenti in futuro non altera i guadagni passati.

## Tecnologie

React + TypeScript + Vite + Tailwind, Firebase (Auth con Google, Firestore con cache offline,
Storage per le foto, Hosting).

### Dati in Firestore

| Collezione | Contenuto |
|---|---|
| `filaments` | `name, spoolCost, spoolWeightG, stockG, hex?, notes?` |
| `products` | `name, format, grams, printMinutes, packagingCost, price, filamentIds[], photos[], notes, active, legacyCodes` |
| `orders` | `date, customer, items[], status, paid, notes, total, cost` |
| `settings/app` | parametri di costo, chi stampa, soglia scorta bassa |
| `config/access` | `emails[]`: account autorizzati |
| `productPhotos` | foto salvate in Firestore se Storage non è attivo (vedi sotto) |

## Accesso e sicurezza

Si entra con Google. Solo le email in `config/access` possono leggere e scrivere i dati (regole in
[firestore.rules](firestore.rules) e [storage.rules](storage.rules)). **Il primo che accede** crea
l'elenco con la propria email; gli altri membri si aggiungono da *Impostazioni → Membri del team*.

Al primo avvio vai in *Impostazioni → Importa dal foglio Excel* per caricare i dati di `Sales.xlsx`
(da fare una sola volta).

## Configurazione Firebase ancora da completare nella console

1. **Accesso con Google**: Console → Authentication → *Get started* → Sign-in method → Google → Abilita.
2. **Storage per le foto** (consigliato): Console → Storage → *Get started*. Richiede il piano Blaze.
   Finché Storage non è attivo, le foto vengono compresse e salvate in Firestore: funziona, ma con
   foto più piccole. Attivato Storage, le nuove foto andranno lì senza cambiare nulla nel codice.

## Sviluppo

```bash
npm install
npm run dev        # http://localhost:5173
npm run build
npm run deploy     # deploy manuale (hosting + regole Firestore)
```

## Deploy automatico

Ad ogni push su `main` GitHub Actions ([.github/workflows/deploy.yml](.github/workflows/deploy.yml))
fa la build e pubblica hosting e regole su Firebase. Serve un secret una volta sola:

1. Firebase Console → ⚙ Impostazioni progetto → **Account di servizio** → *Genera nuova chiave privata*
   (scarica un file JSON).
2. GitHub → repository → Settings → Secrets and variables → Actions → *New repository secret*:
   nome `FIREBASE_SERVICE_ACCOUNT`, valore = l'intero contenuto del file JSON.
3. Elimina il file JSON dal computer.

In alternativa: `firebase init hosting:github` configura service account e secret in automatico.
