
"use strict";

// Incrementare la versione a ogni aggiornamento dell'app.
const CACHE = "poppy-tower-v26.12.21.2";

// Risorse fondamentali da conservare per il funzionamento offline.
const CORE = [
  "./",
  "./index.html",
  "./styles.css?v=26.12.20",
  "./app.js?v=26.12.21.2",
  "./manifest.webmanifest",
  "./icon.svg"
];

// Installazione: precarica le risorse e attiva subito il nuovo SW.
self.addEventListener("install", event => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(CORE);
      await self.skipWaiting();
    })()
  );
});

// Attivazione: elimina soltanto le vecchie cache di POPPY TOWER.
self.addEventListener("activate", event => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();

      await Promise.all(
        keys
          .filter(key =>
            key.startsWith("poppy-tower-") && key !== CACHE
          )
          .map(key => caches.delete(key))
      );

      await self.clients.claim();
    })()
  );
});

// Network-first: online utilizza e memorizza la versione aggiornata.
// Offline recupera le risorse dalla cache.
self.addEventListener("fetch", event => {
  const request = event.request;

  if (request.method !== "GET") return;

  const url = new URL(request.url);

  if (url.origin !== self.location.origin) return;

  event.respondWith(
    (async () => {
      try {
        const response = await fetch(request);

        if (response.status === 200) {
          try {
            const cache = await caches.open(CACHE);
            await cache.put(request, response.clone());
          } catch (error) {
            // Un errore di cache non deve impedire
            // la restituzione della risposta di rete.
          }
        }

        return response;

      } catch (error) {
        const cache = await caches.open(CACHE);
        const cached = await cache.match(request);

        if (cached) return cached;

        if (request.mode === "navigate") {
          return (await cache.match("./index.html")) || Response.error();
        }

        return Response.error();
      }
    })()
  );
});
