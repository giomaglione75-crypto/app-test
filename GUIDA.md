# Guida Fogli di viaggio

## Uso quotidiano

1. Carica il PDF della ditta se lo hai. I dati riconosciuti vengono proposti. Se l’impaginazione è diversa o è una scansione, l’originale viene conservato e i dati operativi vanno inseriti a mano.
2. Compila i dati disponibili e scegli **Inizia tour**, anche se lavori un solo giorno.
3. Segna Da, A, KM partenza e KM arrivo. Per una sosta usa lo stesso valore per entrambi. Dentro un tour usa **Cambia mezzo** quando cambi autobus.
4. Aggiungi spese e ricevute. **Scatta foto** apre la fotocamera e salva lo scatto nella data corrente prima di mostrare l’anteprima. Se l’accesso diretto manca, puoi aprire la fotocamera del telefono dalla finestra di acquisizione. Spunta **Rimborsabile** solo quando serve. L’acconto e la sua descrizione si trovano in una scheda separata.
5. **Genera PDF giornaliero** salva e scarica un promemoria anche a giornata in corso. **Giorno successivo** archivia la giornata e prepara la nuova. **Fine tour** salva il PDF aziendale e quello dei rimborsi personali. Puoi scaricarli o condividerli dall’archivio.
6. Nelle impostazioni puoi generare i PDF dell’intero tour in corso e scegliere se nascondere le voci a zero nel giornaliero. Se riapri l’app dopo la mezzanotte, per una giornata precedente ancora attiva viene predisposto il PDF provvisorio nell’archivio.

## Installazione e aggiornamento

- Android con Chrome. Apri l’app, poi **Archivio e backup → Impostazioni e altri PDF → Installa app**. In alternativa, apri il menu di Chrome e scegli **Installa e crea scorciatoia → Installa** quando disponibile. [Guida di Chrome](https://support.google.com/chrome/answer/9658361?hl=it&co=GENIE.Platform%3DAndroid)
- iPhone con Safari. Apri **Condividi → Aggiungi alla schermata Home**. Se Safari mostra l’opzione **Apri come app web**, attivala. Alla prima apertura dall’icona carica l’app una volta con connessione disponibile. [Guida di Safari](https://support.apple.com/it-it/guide/iphone/iphea86e5236/ios)
- Desktop. Chrome ed Edge possono mostrare il comando di installazione nel browser. Su Mac puoi usare il browser senza installarla.
- Per il primo passaggio da v11-rc1 a v11-rc2, apri l’app con Internet. Una volta scaricata la nuova versione, chiudi tutte le finestre e le schede di Fogli di viaggio, compresa l’app aperta dal multitasking. Riapri dall’icona esistente.
- Dalla v11-rc2, la PWA cerca aggiornamenti quando la apri, al ricaricamento e al ritorno in primo piano. Puoi anche andare in **Archivio e backup → Impostazioni e altri PDF → Verifica aggiornamenti**. La stessa sezione mostra la versione in uso.
- Quando compare un aggiornamento, puoi scegliere **Aggiorna adesso** o **Aggiorna più tardi**. L’app verifica il salvataggio della giornata prima di aggiornarsi. Se hai altre schede aperte sulla stessa app, chiudile prima di riprovare.

## Backup, ripristino e migrazione

- **Archivio e backup → Esporta backup** scarica un file JSON. Salvalo in File, su un computer o in un altro archivio a tua scelta. Include la bozza, il tour, gli originali disponibili, fotografie, documenti e impostazioni. Ripeti il backup quando aggiungi dati importanti.
- Per riprendere il lavoro su un altro dispositivo, apri l’app su quel dispositivo, scegli **Ripristina backup**, seleziona il JSON e conferma. Un backup danneggiato viene rifiutato. La bozza aperta viene conservata prima di sostituirla. I documenti già presenti con lo stesso identificativo restano nell’archivio.
- La v11 legge i formati Fogli di viaggio v1, v2, v3 e v4. Il nuovo formato v4 conserva anche originali, stati e documenti introdotti dalla revisione. Per aprirlo serve la v11 o una versione successiva compatibile. La vecchia app `foglio-viaggio` usa un archivio distinto e il suo PDF di stampa non si può ripristinare come backup.
- Il browser può limitare o cancellare lo spazio locale. Gli originali sono salvati in IndexedDB. Se il browser rifiuta gli oggetti Blob, l’app ritenta conservandone gli stessi byte e il tipo di file. Conserva sempre una copia del JSON fuori dall’app.

## Trasferimento alla nuova versione e GitHub Pages

1. Apri la [v10](https://giomaglione75-crypto.github.io/fogli-di-viaggio-app/) nell’installazione che contiene i tuoi dati. Esporta il backup dall’archivio e salvalo in File o Download.
2. Apri il [nuovo indirizzo](https://giomaglione75-crypto.github.io/app-spese-viaggio/) e installa la PWA. Aprila dalla nuova icona, poi ripristina il backup JSON dall’archivio.
3. Controlla tour, bozze, foto e PDF dall’archivio della nuova app. Conserva il backup e la v10 mentre completi il collaudo. Da quel momento lavora su una sola delle due installazioni. Un backup v4 esportato dalla nuova app richiede v11 o successiva.

Per una pubblicazione futura, carica solo i file della cartella **Versione di prova** nel percorso configurato in GitHub Pages. Mantieni l’indirizzo, l’identificativo relativo del manifest e il nome dell’archivio dati. Verifica finché la distribuzione mostra la nuova versione del service worker e apri il sito da un profilo di prova. Per trasferire l’app a un altro dominio, usa hosting statico HTTPS, poi esporta e ripristina il backup. Gli archivi locali di due domini sono distinti.

Per tornare alla versione precedente, esporta il backup dall’app aggiornata prima di qualunque intervento. Conserva v10 come punto di ripristino del codice. In presenza di dati v11, la scelta più sicura è mantenere disponibile una copia compatibile della v11 per leggerli ed esportarli. Un eventuale ripristino del codice deve usare una nuova versione della cache e verificare i dati con una copia del backup, senza cancellare l’archivio del dispositivo.
