# Fogli di viaggio · v11.0 TEST

> Repository di test `app-test`: copia separata per prove. I dati salvati da questa versione sono separati dall’app ufficiale. Icone e logo vengono caricati dall’app ufficiale finché dura la fase di test. Non usare questa versione per il lavoro quotidiano finché le modifiche non sono approvate e riportate nell’app ufficiale.

Versione stabile dell’app per servizi giornalieri e tour. Richiede un hosting statico HTTPS o un server locale sul dispositivo. Il primo caricamento prepara la copia offline. PDF, fotografie e tour vengono elaborati e salvati sul dispositivo.

- `index.html`, `style.css` e `app.js` gestiscono interfaccia, dati, archivio e backup.
- `gestione-tour.js` calcola i chilometri e riordina le giornate.
- `pdf-servizio.js` e `pdf-fields.js` interpretano il modello aziendale testuale supportato.
- `pdf-resoconto.js`, `pdf-tour.js` e `pdf-impaginazione.js` generano i PDF sul dispositivo.
- `logo-modello.png` contiene la sola parte grafica del modello senza PDF di servizio, recapiti o registrazioni. Quando la lettura del PDF di servizio lo consente, l’app può riprendere l’intestazione originale.
- `manifest.webmanifest`, `service-worker.js` e le immagini delle icone abilitano l’installazione e l’uso offline.

L’unica libreria inclusa è pdf-lib 1.17.1, distribuita con licenza MIT in `LICENSE-pdf-lib.md`. L’app usa anche le funzioni del browser per archiviazione IndexedDB, PDF, foto, condivisione e installazione.

L’indirizzo ufficiale è [Fogli di viaggio su GitHub Pages](https://giomaglione75-crypto.github.io/app-spese-viaggio/). La [v10](https://giomaglione75-crypto.github.io/fogli-di-viaggio-app/) rimane disponibile per il trasferimento tramite backup. Le istruzioni operative e di migrazione sono in `GUIDA.md`.

Per preparare un futuro aggiornamento, allineare la versione in `index.html`, in `app.js` e nel service worker. La PWA verifica l’allineamento prima di usare i nuovi file. L’archivio dati mantiene nome e formato fra aggiornamenti sullo stesso indirizzo.
