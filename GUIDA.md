# Guida Fogli di viaggio

## Uso quotidiano

1. Carica il PDF della ditta se lo hai. I dati riconosciuti vengono proposti. Se l’impaginazione è diversa o è una scansione, l’originale viene conservato e i dati operativi vanno inseriti a mano.
2. Compila i dati disponibili e scegli **Inizia tour**, anche se lavori un solo giorno.
3. Segna Da, A, KM partenza e KM arrivo. Per una sosta usa lo stesso valore per entrambi. Dentro un tour usa **Cambia mezzo** quando cambi autobus.
4. Aggiungi spese e ricevute. **Scatta foto** apre la fotocamera e salva lo scatto nella data corrente prima di mostrare l’anteprima. Se l’accesso diretto manca, puoi aprire la fotocamera del telefono dalla finestra di acquisizione. Spunta **Rimborsabile** solo quando serve. L’acconto e la sua descrizione si trovano in una scheda separata.
5. **Genera PDF giornaliero** salva e scarica un promemoria anche a giornata in corso. **Giorno successivo** archivia la giornata e prepara la nuova. **Fine tour** salva il PDF aziendale e quello dei rimborsi personali. Puoi scaricarli o condividerli dall’archivio.
6. Nelle impostazioni puoi generare i PDF dell’intero tour in corso e scegliere se nascondere le voci a zero nel giornaliero. Se riapri l’app dopo la mezzanotte, per una giornata precedente ancora attiva viene predisposto il PDF provvisorio nell’archivio.

## Installazione e aggiornamento

- Android: apri l’app con Chrome. Se compare il pulsante **Installa adesso**, toccalo e conferma. Se non compare: 1) tocca i **tre puntini in alto a destra**; 2) tocca **Installa app** oppure **Aggiungi a schermata Home**; 3) conferma e apri la nuova icona. L’app stessa ti mostra questi passi con il pulsante **Mostrami come fare**.
- iPhone: apri l’app con **Safari** (con altri browser non si installa). 1) Tocca il pulsante **Condividi**, il quadrato con la freccia in su; 2) scorri e tocca **Aggiungi alla schermata Home**; 3) se compare **Apri come app web** attivalo, poi tocca **Aggiungi**; 4) apri la nuova icona una prima volta con internet attivo.
- Desktop. Chrome ed Edge possono mostrare il comando di installazione nel browser. Su Mac puoi usare il browser senza installarla.
- Per il primo passaggio da v11-rc1 a v11-rc2, apri l’app con Internet. Una volta scaricata la nuova versione, chiudi tutte le finestre e le schede di Fogli di viaggio, compresa l’app aperta dal multitasking. Riapri dall’icona esistente.
- Dalla v11-rc2, la PWA cerca aggiornamenti quando la apri, al ricaricamento e al ritorno in primo piano. Puoi anche andare in **Archivio → Impostazioni e altri PDF → Verifica aggiornamenti**. La stessa sezione mostra la versione in uso.
- Quando compare un aggiornamento, puoi scegliere **Aggiorna adesso** o **Aggiorna più tardi**. L’app verifica il salvataggio della giornata prima di aggiornarsi. Se hai altre schede aperte sulla stessa app, chiudile prima di riprovare.


## Correggere, annullare o cancellare una giornata

- **Correggi questa giornata** (in Archivio): la giornata torna nel modulo con il PDF dell’azienda e tutti i dati già compilati. La giornata che stavi compilando viene conservata e la ritrovi dopo. Quando hai finito tocca **Salva giornata corretta**: la giornata salvata prima viene sostituita, senza doppioni, e i PDF vengono rifatti. Se il tour era già finito, vengono rifatti anche il PDF aziendale e quello dei rimborsi.
- **Annulla questa giornata**: usalo quando il servizio salta. Non devi inventare chilometri o destinazioni. La giornata resta in archivio con la scritta **ANNULLATA**, ma chilometri e spese non vengono conteggiati nei totali e nei rimborsi. Puoi annullare la giornata di oggi con il pulsante in fondo al modulo, poi toccare **Giorno successivo** o **Fine tour**. Una giornata annullata si può riattivare dall’archivio con **Riattiva e correggi**.
- **Cancella questa giornata**: cancella per sempre solo quella giornata (dati, spese, foto e il suo PDF). Il resto del tour resta e, se il tour era finito, i suoi PDF vengono rifatti senza la giornata cancellata. L’app chiede sempre conferma prima.
- **Condividi** e **Scarica PDF**: prima l’app salva la giornata e controlla che il documento sia in archivio. Solo dopo lo condivide o lo scarica. Se il salvataggio non riesce, si ferma e ti dice cosa fare: così non rischi di inviare un documento e perdere i dati.

## Archivio e ricerca

In Archivio vedi subito gli **ultimi 10 tour e giornate**, raggruppati **per mese** (per esempio «Novembre 2026»): tocca il nome del mese per aprirlo o chiuderlo; il mese più recente è già aperto. I tour più vecchi non vengono cancellati: apri **ARCHIVIO SPESE** per vedere tutto l’archivio, sempre diviso per mese, oppure scrivi nella casella grande una data (per esempio 03/11/2026), un cliente, una città, un numero di servizio, un autista o una targa. L’app cerca in tutto l’archivio e mostra subito i risultati.

## Google Drive

Se tocchi **Collega Google Drive** e accetti il permesso, l’app crea da sola queste cartelle e salva i documenti da sola, senza altri passaggi:

- **App Spese Viaggio** (cartella principale)
  - **Fogli di Viaggio**: i PDF originali mandati dall’azienda, divisi per anno e mese, per esempio **2026 → 11 - Novembre**. Non vengono mai sovrascritti: se arriva un file con lo stesso nome, viene salvato con un nome leggermente diverso.
  - **Spese**: i fogli compilati, divisi per anno e mese come sopra.
  - **Promemoria rimborsi**: i PDF dei rimborsi, divisi per anno e mese come sopra.
  - **Archivio spese**: la copia completa di tutti i dati. Per non riempire il cloud, in Archivio spese restano solo le **ultime 3 copie complete**: le più vecchie vengono cancellate da sole, senza che tu debba fare niente. I PDF delle giornate, dei tour e dei rimborsi restano tutti, perché sono piccoli. L'app cancella solo le copie complete create da lei: i file che metti tu nelle cartelle non vengono mai toccati.

Le cartelle dell’anno e del mese vengono create da sole quando servono: non devi fare niente. Ogni documento sta in un solo mese, senza doppioni. Esempio: tour dal 28 novembre al 2 dicembre. Il PDF originale dell’azienda va in **Fogli di Viaggio → 2026 → 11 - Novembre**, perché il tour inizia a novembre. I fogli delle singole giornate vanno nel mese della giornata: 28, 29 e 30 novembre in Novembre, 1 e 2 dicembre in Dicembre. Il foglio di tutto il tour e il promemoria rimborsi vanno in **Dicembre**, perché il tour si chiude a dicembre. I file già salvati prima di questa modifica restano dove sono: l’app non li sposta, solo i nuovi salvataggi vanno nelle cartelle per mese.

Senza internet l’app funziona come sempre: i documenti restano in attesa sul telefono e vengono salvati su Drive appena torna la connessione e l’accesso Google è attivo. Il messaggio in Archivio ti dice in parole semplici come stanno le cose, per esempio «Salvato su Google Drive ✓». Con **Salva su Google Drive ora** puoi forzare il salvataggio quando vuoi.

### Solo per Giovanni: attivare Google Drive la prima volta

Questa parte va fatta una sola volta. I colleghi non devono farla: vedranno solo il pulsante **Collega Google Drive**.

1. Vai su [Google Cloud Console](https://console.cloud.google.com/) e crea un progetto, per esempio «Fogli di viaggio».
2. Nel progetto attiva **Google Drive API** (menu API e servizi → Libreria → cerca Google Drive API → Attiva).
3. In **API e servizi → Schermata consenso OAuth** imposta il nome dell’app e la tua email. Se l’app resta in modalità di prova, aggiungi come utenti di prova le email dei colleghi che la proveranno.
4. In **API e servizi → Credenziali** scegli **Crea credenziali → ID client OAuth**, tipo **Applicazione web**.
5. In **Origini JavaScript autorizzate** aggiungi esattamente: `https://giomaglione75-crypto.github.io`
6. Copia il **Client ID** che Google mostra (finisce con `.apps.googleusercontent.com`). Non serve nessun codice segreto: non inserirlo mai nell’app.
7. Nell’app apri **Archivio → Impostazioni e altri PDF → Impostazioni per Giovanni**, incolla il Client ID e tocca **Salva impostazione Drive**. Il Client ID resta salvato solo su quel dispositivo.
8. Tocca **Collega Google Drive**, accedi con il tuo account Google e accetta il permesso. L’app crea le cartelle e salva i documenti.

Nota: con il permesso usato dall’app (`drive.file`) l’app vede solo i file e le cartelle che crea lei stessa. È il permesso più piccolo possibile, ma significa che se sposti o rinomini le cartelle a mano in Drive, l’app potrebbe crearne di nuove.

## Backup, ripristino e migrazione

- **Archivio → Scarica copia completa** scarica un file con tutti i dati. Salvalo in File, su un computer o in un altro archivio a tua scelta. Include la bozza, il tour, gli originali disponibili, fotografie, documenti e impostazioni. Ripeti il backup quando aggiungi dati importanti.
- Per riprendere il lavoro su un altro dispositivo, apri l’app su quel dispositivo, scegli **Recupera una copia**, seleziona il JSON e conferma. Un backup danneggiato viene rifiutato. La bozza aperta viene conservata prima di sostituirla. I documenti già presenti con lo stesso identificativo restano nell’archivio.
- La v11 legge i formati Fogli di viaggio v1, v2, v3 e v4. Il nuovo formato v4 conserva anche originali, stati e documenti introdotti dalla revisione. Per aprirlo serve la v11 o una versione successiva compatibile. La vecchia app `foglio-viaggio` usa un archivio distinto e il suo PDF di stampa non si può ripristinare come backup.
- Il browser può limitare o cancellare lo spazio locale. Gli originali sono salvati in IndexedDB. Se il browser rifiuta gli oggetti Blob, l’app ritenta conservandone gli stessi byte e il tipo di file. Conserva sempre una copia del JSON fuori dall’app.

## Trasferimento alla nuova versione e GitHub Pages

1. Apri la [v10](https://giomaglione75-crypto.github.io/fogli-di-viaggio-app/) nell’installazione che contiene i tuoi dati. Esporta il backup dall’archivio e salvalo in File o Download.
2. Apri il [nuovo indirizzo](https://giomaglione75-crypto.github.io/app-spese-viaggio/) e installa la PWA. Aprila dalla nuova icona, poi ripristina il backup JSON dall’archivio.
3. Controlla tour, bozze, foto e PDF dall’archivio della nuova app. Conserva il backup e la v10 mentre completi il collaudo. Da quel momento lavora su una sola delle due installazioni. Un backup v4 esportato dalla nuova app richiede v11 o successiva.

Per una pubblicazione futura, carica solo i file della cartella **Versione di prova** nel percorso configurato in GitHub Pages. Mantieni l’indirizzo, l’identificativo relativo del manifest e il nome dell’archivio dati. Verifica finché la distribuzione mostra la nuova versione del service worker e apri il sito da un profilo di prova. Per trasferire l’app a un altro dominio, usa hosting statico HTTPS, poi esporta e ripristina il backup. Gli archivi locali di due domini sono distinti.

Per tornare alla versione precedente, esporta il backup dall’app aggiornata prima di qualunque intervento. Conserva v10 come punto di ripristino del codice. In presenza di dati v11, la scelta più sicura è mantenere disponibile una copia compatibile della v11 per leggerli ed esportarli. Un eventuale ripristino del codice deve usare una nuova versione della cache e verificare i dati con una copia del backup, senza cancellare l’archivio del dispositivo.
