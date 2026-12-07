# POPPY TOWER 2.0

POPPY TOWER è il registro digitale del **condominio botanico**: l’amministrazione tiene l’anagrafe degli inquilini verdi e annota le loro innaffiature e gli altri eventi di cura. L’interfaccia usa la terminologia condominiale; nel codice le schede restano registrate come `plants`.

L’applicazione è una PWA statica in italiano. I dati sono salvati localmente nel browser, senza account, backend, sincronizzazione cloud o servizi esterni.

## Funzioni

- Anagrafe degli inquilini, con schede individuali e dati modificabili.
- Data di ingresso facoltativa, frequenza di innaffiatura in giorni o settimane e note.
- Eventi con data, tipologia e note, consultabili in ordine cronologico e modificabili o eliminabili.
- Semaforo di stato, giorni dall’ultima innaffiatura e ordinamento per nome o per giorni trascorsi.
- Impostazione della soglia di tolleranza prima dello stato rosso.
- Esportazione e ripristino del database tramite file JSON.
- Risorse dell’app disponibili offline dopo essere state memorizzate nella cache del browser.

## Tecnologie e architettura

L’app usa HTML, CSS e JavaScript senza framework o dipendenze. `app.js` gestisce l’interfaccia, le regole del registro, IndexedDB e i backup. Non è previsto un server applicativo: per servire i file occorre solo un’origine compatibile con le PWA.

| File                                                                   | Funzione                                                      |
| ---------------------------------------------------------------------- | ------------------------------------------------------------- |
| `index.html`                                                           | Contenitore dell’interfaccia e collegamento ai file dell’app. |
| `styles.css`                                                           | Aspetto responsive e tema grafico.                            |
| `app.js`                                                               | Anagrafe, eventi, impostazioni, persistenza e backup.         |
| `service-worker.js`                                                    | Cache delle risorse e risposta alle richieste offline.        |
| `manifest.webmanifest`                                                 | Nome, icone, ambito e modalità di apertura della PWA.         |
| `icon.svg`, `icon-180.png`, `icon-192.png`, `icon-512.png`, `icon.png` | Risorse grafiche dell’app e icone per i dispositivi.          |
| `README.md`                                                            | Documentazione del progetto.                                  |

### PWA e modalità offline

Il manifest usa percorsi relativi (`./`), modalità `standalone` e icone PNG. Il service worker viene registrato su HTTPS oppure su `localhost` e `127.0.0.1`. In installazione precarica le risorse fondamentali elencate in `CORE`, poi attiva la nuova versione. All’attivazione elimina le vecchie cache con prefisso `poppy-tower-` e prende il controllo delle pagine aperte.

Per le richieste GET della stessa origine la strategia è **network-first**: una risposta HTTP 200 viene memorizzata nella cache; se la rete non è disponibile, il service worker restituisce la risorsa memorizzata. Per una navigazione senza copia disponibile prova a servire `index.html` dalla cache. Le risorse devono essere state caricate e memorizzate almeno una volta perché siano disponibili offline. L’uso offline dei dati dipende inoltre dalla disponibilità di IndexedDB nel browser.

Il nome cache corrente è `poppy-tower-v2.4`. Quando si pubblicano modifiche alle risorse dell’app, va aggiornato il valore `CACHE` in `service-worker.js`, così il browser installa la nuova cache.

## Anagrafe condominiale

Nella schermata **I Condomini**, l’amministrazione può aggiungere un inquilino. Nome e frequenza sono obbligatori; la data di ingresso, l’ultima innaffiatura iniziale e le note sono facoltative. La data di ingresso non può essere futura. Se viene indicata un’innaffiatura iniziale, non può precedere la data di ingresso.

Aprendo la scheda inquilino si possono modificare nome, data di ingresso, frequenza e note. La data di ingresso non può essere impostata dopo un evento già registrato. L’azione **ALLONTANA INQUILINO** apre una richiesta di conferma e rimuove l’inquilino insieme al suo storico.

## Eventi e innaffiature

Il pulsante **AZIONI** apre un modulo per registrare un evento. La tipologia iniziale proposta è l’Innaffiatura; la data predefinita è quella odierna e può essere modificata. Le note sono facoltative. La data deve essere valida, non futura e non precedente alla data di ingresso. Per uno stesso inquilino non si può registrare più di un evento `watering` nella stessa data.

Le tipologie attualmente disponibili sono definite in un elenco statico in `app.js`:

| Codice nel dato | Etichetta nell’interfaccia |
| --------------- | -------------------------- |
| `watering`      | Innaffiatura               |
| `fertilizing`   | Concimazione               |
| `repotting`     | Rinvaso                    |
| `pruning`       | Potatura                   |
| `treatment`     | Trattamento                |
| `observation`   | Osservazione               |
| `other`         | Altro                      |

La scheda inquilino mostra lo storico in ordine decrescente per data. Ogni riga riporta data, tipologia, note e comandi per modificare o eliminare l’evento; l’eliminazione richiede conferma.

**Solo gli eventi con `type: "watering"`** determinano la data dell’ultima innaffiatura, i giorni trascorsi, il semaforo e l’ordinamento per giorni. Concimazioni e altri eventi non spostano la scadenza dell’acqua. Se non esiste un evento `watering`, lo stato è **NON REGISTRATA**.

Il semaforo confronta i giorni trascorsi con la frequenza convertita in giorni:

- verde (**TUTTO OK**) prima che sia raggiunta la frequenza;
- giallo (**DA CONTROLLARE**) quando la frequenza è raggiunta e durante la tolleranza impostata;
- rosso (**IN RITARDO**) dopo la tolleranza;
- grigio (**NON REGISTRATA**) se manca una innaffiatura.

L’ordinamento può essere alfabetico oppure per giorni trascorsi dall’ultima innaffiatura, dal valore più alto al più basso. Gli inquilini senza innaffiature restano in fondo. Il calcolo dei giorni usa le componenti di calendario convertite in UTC per evitare errori dovuti ai cambi d’ora.

## Struttura dei dati

IndexedDB usa il database `poppy-tower`, versione `2`, e due object store: `plants` (chiave `id`) e `settings` (chiave `key`). Ogni record dell’anagrafe conserva le proprietà seguenti:

- `id`: identificativo della scheda, creato con UUID;
- `name`: nome dell’inquilino;
- `entryDate`: data di ingresso ISO `YYYY-MM-DD`, oppure stringa vuota;
- `frequency`: frequenza intera;
- `frequencyUnit`: `days` o `weeks`;
- `notes`: note dell’anagrafe;
- `events`: array di eventi.

Ogni evento contiene `id`, `date`, `type` e `notes`. L’identificativo è generato separatamente dalla data. Le date sono stringhe ISO `YYYY-MM-DD`; le note dell’anagrafe e degli eventi possono essere vuote.

Esempio esclusivamente fittizio:

```json
{
  "id": "inquilino-demo-01",
  "name": "Felce dimostrativa",
  "entryDate": "2026-01-15",
  "frequency": 7,
  "frequencyUnit": "days",
  "notes": "Esempio sintetico per la documentazione",
  "events": [
    {
      "id": "evento-demo-01",
      "date": "2026-12-05",
      "type": "watering",
      "notes": "Innaffiatura di esempio"
    },
    {
      "id": "evento-demo-02",
      "date": "2026-12-06",
      "type": "observation",
      "notes": "Nuova foglia"
    }
  ]
}
```

Le preferenze sono conservate nel record `settings` con chiave `general`; attualmente includono `redDelay` e `sort` (`name` o `days`). Ogni installazione/browser mantiene il proprio database IndexedDB, distinto per origine. Non c’è sincronizzazione automatica tra dispositivi o tra installazione locale e GitHub Pages.

## Backup JSON

Da **Impostazioni** si può esportare il database o selezionare un file JSON da importare. L’esportazione contiene `format`, `version: 2`, `schemaVersion: 2`, `exportedAt`, `settings` e tutte le schede con i rispettivi eventi. Il browser scarica il file; se supportato, può proporre la condivisione del file.

Prima dell’importazione l’app valida il formato, le impostazioni, gli ID delle schede e degli eventi, le tipologie, le date, le frequenze e i duplicati di innaffiatura. Le date non possono essere future; un evento non può precedere la data di ingresso. Un file non valido viene rifiutato prima di toccare il database. Un file valido viene importato solo dopo conferma e sostituisce l’intero contenuto degli store `plants` e `settings` in una transazione IndexedDB.

Le date sono salvate come stringhe di calendario `YYYY-MM-DD`. Esempio ridotto del formato v2, con dati fittizi:

```json
{
  "format": "poppy-tower-backup",
  "version": 2,
  "schemaVersion": 2,
  "exportedAt": "2026-12-07",
  "settings": { "redDelay": 3, "sort": "name" },
  "plants": [
    {
      "id": "inquilino-demo-01",
      "name": "Felce dimostrativa",
      "entryDate": "2026-01-15",
      "frequency": 7,
      "frequencyUnit": "days",
      "notes": "Esempio sintetico",
      "events": [
        {
          "id": "evento-demo-01",
          "date": "2026-12-05",
          "type": "watering",
          "notes": "Innaffiatura di esempio"
        }
      ]
    }
  ]
}
```

### Compatibilità e migrazione v1 → v2

La versione 2 ha introdotto una nuova struttura per la gestione degli eventi, sostituendo il precedente storico delle innaffiature (`wateringHistory`) con un sistema generalizzato basato su eventi identificati individualmente.

La migrazione del database IndexedDB converte le date del precedente storico in eventi di tipo `watering`, generando nuovi identificativi e preservando le impostazioni esistenti.

Il formato dati attualmente utilizzato è quello della versione 2. Il campo anagrafico relativo alla data di ingresso è `entryDate`.

**Nota sulla compatibilità:** la conversione automatica dei vecchi dati V1 non garantisce il recupero del precedente campo `purchaseDate`. L'importazione di backup V1 non è pertanto garantita. Per il normale utilizzo di POPPY TOWER 2.0 si utilizzano database e backup nel formato attuale.

Tecnicamente, l’aggiornamento IndexedDB da versione 1 a 2 avviene nella transazione `versionchange`: il cursore visita i record di `plants`, aggiunge gli eventi per le date valide non già registrate, poi rimuove `wateringHistory`. Gli eventi migrati hanno note vuote; le impostazioni non vengono riscritte. L’aggiornamento versionato è atomico.

## Installazione e pubblicazione

### Uso locale su PC

Le PWA e IndexedDB richiedono HTTPS o un’origine locale. Dalla cartella del progetto si può avviare un server statico, per esempio:

```sh
python -m http.server 8000
```

Aprire `http://localhost:8000` nel browser. Su browser desktop che supportano le PWA, usare il comando **Installa app** del browser, se disponibile.

### Uso su smartphone o tablet

Pubblicare l’app su HTTPS, aprirla nel browser compatibile e usare il comando del browser per installarla o aggiungerla alla schermata Home. Le voci dei menu e la disponibilità dell’installazione dipendono dal browser e dal sistema operativo.

### GitHub Pages

Pubblicare i file statici dalla radice del progetto o dalla cartella scelta per Pages, mantenendo i percorsi relativi. GitHub Pages fornisce HTTPS, necessario alla registrazione del service worker. Dopo un aggiornamento dell’app, incrementare `CACHE` in `service-worker.js` e pubblicare i file aggiornati; il nuovo service worker precarica le risorse e sostituisce la cache precedente. La versione GitHub Pages usa un database locale separato da quello di `localhost` e dagli altri browser/dispositivi.

## Aspetti non presenti

L’app non offre account, ruoli amministrativi separati, backend, sincronizzazione, notifiche programmate o archiviazione cloud. Le categorie degli eventi sono un elenco statico nel codice, non configurabile dall’interfaccia.
