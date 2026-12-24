# Filament · gestione stampe 3D

App web per gestire **prodotti**, **filamenti**, **ordini** e **coda di stampa** di un'attività di
oggetti stampati in 3D. Nasce dal foglio `Sales.xlsx` (fogli *Prezzario*, *Filamenti*, *Ordini*) e ne
riprende le formule di costo.

**Online:** https://filament-3d1a1.web.app

## Funzioni

| Sezione | Cosa fa |
|---|---|
| **Dashboard** | Fatturato e guadagno (mese e totale), da incassare, ordini aperti, tempo di stampa in coda, fatturato per mese, prodotti più venduti, filamenti in esaurimento |
| **Ordini** | Ordini con più articoli; per ogni articolo colore, confezione e **chi lo ha in carico**; filtro per persona ("I miei", "Da assegnare") e per data di ordine o consegna; stato **di ogni articolo** (da stampare, in stampa, stampato) con un clic, anche per ogni singolo pezzo: la riga si divide, da cui si ricava quello dell'ordine (da stampare → in stampa → pronto); consegnato e annullato si segnano a mano, note sempre visibili, data di consegna facoltativa, pagato/da incassare |
| **Coda stampa** | Riepilogo dei pezzi da stampare per prodotto e colore. Segue lo stato di ogni articolo: **in stampa adesso** e **da stampare**, **raggruppati per colore** (meno cambi bobina) e per prodotto, ordinati per data di consegna o di ordine a scelta; ogni pezzo ha la sua riga; persona, confezione e stato si cambiano da qui; tempo macchina, grammi necessari e avviso se il filamento non basta |
| **Prodotti** | Catalogo con **foto** (più foto per prodotto, copertina, ridimensionate in automatico), colori disponibili, costo dettagliato per colore, margine e pezzi venduti |
| **Filamenti** | Costo bobina, costo al grammo, **di chi è** il filamento, **scorte di magazzino** che si scalano da sole quando un pezzo viene segnato come stampato, "+ Bobina" per ricaricare |
| **Clienti** | Riepilogo per cliente ricavato dagli ordini: speso, guadagno, da incassare |
| **Impostazioni** | Costo luce e manutenzione al minuto, confezione predefinita, chi stampa, membri del team |
| **Ripartizione** | Spese di filamento, luce e manutenzione per Claudio e Giacomo, quota del guadagno comune e totale spettante a ciascuno |
| **Bobine** | Chi ha stampato con il filamento di un altro, saldo e rimborsi tra le persone del team |

### Ripartizione dei guadagni

La pagina **Ripartizione** mostra per impostazione iniziale gli ordini pagati e consegnati.
È possibile selezionare tutti gli ordini non annullati o filtrare per data dell'ordine.
Le spese di stampa sono attribuite a chi ha stampato. Se manca questo dato, viene usata
l'assegnazione e viene richiesto di confermarla. Il guadagno comune è il ricavo effettivo
meno tutti i costi, comprese le confezioni, e viene diviso in due al centesimo.
Le confezioni restano tra i costi condivisi. Le spese senza attribuzione e le differenze
storiche sono esposte separatamente.

Il prezzo pattuito modifica solo il guadagno comune. Le spese di filamento, luce e
manutenzione dipendono da quantità, grammi, minuti e tariffe. I nuovi articoli salvano il
dettaglio al momento dell'ordine. Per gli articoli storici il dettaglio viene ricostruito
con le tariffe attuali e confrontato con il costo unitario registrato. Le differenze e i dati
mancanti sono segnalati. Il dettaglio può essere corretto e salvato dalla pagina Ripartizione
mantenendo invariato il costo già registrato.

### Bobine: chi usa il filamento dell'altro, glielo paga

In **Filamenti** ogni filamento può avere un proprietario ("Di chi è": chi ha comprato quelle
bobine) oppure essere comune. Per ogni pezzo segnato come stampato con il filamento di un altro,
chi l'ha stampato (altrimenti chi lo aveva in carico) deve al proprietario grammi × costo al grammo
della scheda filamento. I filamenti comuni e il proprio filamento non creano debiti.
La pagina **Bobine** mostra il saldo, il dettaglio per filamento e i rimborsi registrati, che
azzerano il saldo. "Conta dal" esclude gli ordini (per data dell'ordine) e i rimborsi precedenti.
Contano anche i pezzi stampati di ordini annullati. Il valore usa il prezzo attuale della scheda:
se cambia, cambia anche il valore dei consumi passati di quel filamento.

Questa pagina completa **Ripartizione**, che rimborsa a chi stampa le spese di stampa dando per
scontato che il filamento sia suo: se ha usato quello di un altro, il saldo delle bobine lo
riporta al proprietario.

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

React + TypeScript + Vite + Tailwind, Firebase (Auth con Google, Firestore con cache offline anche per le foto,
Hosting).

### Dati in Firestore

| Collezione | Contenuto |
|---|---|
| `filaments` | `name, spoolCost, spoolWeightG, stockG, hex?, notes?` |
| `products` | `name, format, grams, printMinutes, packagingCost, price, filamentIds[], photos[], notes, active` |
| `orders` | `date, deliveryDate?, customer, items[], status, paid, notes, total, cost` |
| `settings/app` | parametri di costo, persone del team, soglia scorta bassa, `memberMakers` (email → nome) |
| `config/access` | `emails[]`: account autorizzati |
| `productPhotos` | foto dei prodotti: JPEG compresso salvato come byte (`data: Bytes`) |

## Accesso e sicurezza

Si entra con Google. Solo le email in `config/access` possono leggere e scrivere i dati (regole in
[firestore.rules](firestore.rules) e [storage.rules](storage.rules)). **Il primo che accede** crea
l'elenco con la propria email; gli altri membri si aggiungono da *Impostazioni → Membri del team*.

## Configurazione Firebase ancora da completare nella console

1. **Accesso con Google**: Console → Authentication → *Get started* → Sign-in method → Google → Abilita.

### Foto gratis, senza Cloud Storage

Le foto non richiedono il piano Blaze: vengono salvate in Firestore, che sul piano gratuito (Spark)
offre 1 GiB di spazio, 50.000 letture e 20.000 scritture al giorno.

- La **foto intera** viene compressa nel browser (fino a 1600 px, JPEG) e salvata come **byte**
  (tipo `Bytes`, senza l'ingombro del base64) in `productPhotos/{id}`, al massimo ~900 KB.
  Si scarica solo quando la apri.
- Una **miniatura** di ~20–30 KB è salvata dentro la scheda del prodotto, così il catalogo si
  carica senza letture in più.
- Massimo 20 foto per prodotto. Con foto da ~250 KB, 1 GiB basta per circa 4.000 foto.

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
