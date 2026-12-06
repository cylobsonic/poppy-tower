# POPPY TOWER

PWA statica, in italiano, per registrare localmente le innaffiature delle piante. Non richiede account, backend, librerie o servizi esterni.

## File e struttura

```text
Poppy Tower/
├── index.html             schermata e contenitori dell'app
├── styles.css             interfaccia responsive a tema scuro
├── app.js                 schermate, logica, IndexedDB e backup
├── service-worker.js      cache delle risorse per uso offline
├── manifest.webmanifest   metadati per installazione PWA
├── icon.svg               icona dell'app
└── README.md              istruzioni e formato del backup
```

## Avvio locale

Le PWA e IndexedDB richiedono un'origine `localhost` o HTTPS. Dalla cartella del progetto, avviare manualmente un server statico, per esempio:

```sh
python -m http.server 8000
```

Aprire quindi `http://localhost:8000`. Per interrompere il server, usare `Ctrl+C` nella finestra in cui è stato avviato. L'app non usa il server per conservare i dati: il database resta in IndexedDB nel browser/dispositivo.

Per pubblicare su GitHub Pages, servire i file dalla radice del progetto (o configurare Pages sulla cartella che li contiene). Non è richiesta una fase di build.

## Funzioni

- Elenco ordinabile alfabeticamente o per giorni dall'ultima innaffiatura.
- Stati verde, giallo, rosso e grigio, con soglia rossa configurabile.
- Registrazione odierna con conferma e blocco dei duplicati giornalieri.
- Scheda pianta modificabile, date di acquisto, frequenza in giorni o settimane, note e storico correggibile/eliminabile.
- Esportazione JSON e ripristino con controllo del formato, delle date, dei duplicati e della coerenza prima della sostituzione.
- Cache offline delle risorse dell'app. Il database resta locale al singolo browser e non viene sincronizzato.

## Formato JSON di backup (versione 1)

La data è sempre `AAAA-MM-GG`; `wateringHistory` è ordinato dalla più recente alla più vecchia. La data dell'ultima innaffiatura è derivata dal primo elemento dello storico ordinato e non è duplicata nel file.

```json
{
  "format": "poppy-tower-backup",
  "version": 1,
  "exportedAt": "2026-12-06",
  "settings": { "redDelay": 3, "sort": "name" },
  "plants": [
    {
      "id": "identificativo-stabile",
      "name": "Bulby",
      "purchaseDate": "2026-04-05",
      "frequency": 2,
      "frequencyUnit": "weeks",
      "notes": "Annaffiare per immersione",
      "wateringHistory": ["2026-12-03", "2026-11-19"]
    }
  ]
}
```

`purchaseDate` può essere `""` se non nota. `frequencyUnit` è `days` o `weeks`; `redDelay` è un numero di giorni. Per importare, mantenere la struttura e la versione, non riutilizzare ID e date duplicate o future.

## Persistenza e date

Il database IndexedDB `poppy-tower` contiene gli store `plants` e `settings`. Le date vengono salvate come stringhe di calendario e il conteggio converte le componenti di calendario in giorni UTC, evitando calcoli su timestamp locali e cambi d'ora.
