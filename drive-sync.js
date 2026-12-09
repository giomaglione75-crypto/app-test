"use strict";

/*
 * Sincronizzazione Google Drive di Fogli di viaggio.
 *
 * CONFIGURAZIONE: incolla qui sotto il Client ID OAuth "Applicazione web"
 * creato in Google Cloud Console, oppure inseriscilo una volta nelle
 * impostazioni dell'app (viene salvato solo sul dispositivo).
 * Non inserire mai un client secret in questa app: non serve e non sarebbe
 * al sicuro in una pagina web.
 */
window.DriveSync = (() => {
  const GOOGLE_CLIENT_ID = "1044073760104-m12soactof4ij2i9d4eb01dc2khgvkmn.apps.googleusercontent.com";
  const SCOPE = "https://www.googleapis.com/auth/drive.file";
  const GIS_SRC = "https://accounts.google.com/gsi/client";
  const FOLDERS = {
    root: "App Spese Viaggio",
    source: "Fogli di Viaggio",
    compiled: "Spese",
    refunds: "Promemoria rimborsi",
    archive: "Archivio spese"
  };
  const KIND_FOLDER = {
    source: "source",
    day: "compiled",
    preview: "compiled",
    tour: "compiled",
    personal: "refunds",
    refunds: "refunds",
    backup: "archive"
  };

  const folderForKind = kind => KIND_FOLDER[kind] || null;
  const MONTH_NAMES = ["Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno",
    "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre"];

  // Data di riferimento del documento: "2026-11-28", timestamp o Date.
  // Restituisce {year, month, day} oppure null se non è una data valida.
  function parseReferenceDate(value) {
    if (typeof value === "string") {
      const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (match) {
        const [year, month, day] = match.slice(1).map(Number);
        const date = new Date(Date.UTC(year, month - 1, day));
        if (date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 &&
            date.getUTCDate() === day) return { year, month, day };
        return null;
      }
    }
    const date = value instanceof Date ? value
      : typeof value === "number" && value > 0 ? new Date(value) : null;
    if (!date || !Number.isFinite(date.valueOf())) return null;
    return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() };
  }

  function normalizeReferenceDate(value) {
    const parts = parseReferenceDate(value);
    if (!parts) return null;
    return parts.year + "-" + String(parts.month).padStart(2, "0") + "-" +
      String(parts.day).padStart(2, "0");
  }

  // "2026" e "11 - Novembre": il numero davanti tiene i mesi in ordine.
  function monthParts(value) {
    const parts = parseReferenceDate(value) || parseReferenceDate(Date.now());
    return { year: String(parts.year),
      month: String(parts.month).padStart(2, "0") + " - " + MONTH_NAMES[parts.month - 1],
      key: parts.year + "-" + String(parts.month).padStart(2, "0") };
  }

  // Percorso Drive del documento. Le copie complete restano piatte in
  // "Archivio spese" (regola ultime 3); gli altri documenti vanno in
  // cartella / anno / mese secondo la data di riferimento. I documenti
  // già in coda senza data usano la data di accodamento.
  function folderPathForItem(item, now = Date.now()) {
    const folderKey = item?.folder || folderForKind(item?.kind);
    const base = FOLDERS[folderKey];
    if (!base) return [];
    if (folderKey === "archive") return [base];
    const parts = monthParts(parseReferenceDate(item.referenceDate)
      ? item.referenceDate : item.createdAt ?? now);
    return [base, parts.year, parts.month];
  }
  // Anti-intasamento: in "Archivio spese" restano solo le ultime 3 copie
  // complete create dall'app. Le più vecchie vengono cancellate da sole.
  const MAX_COMPLETE_COPIES = 3;

  // Sceglie le copie complete da cancellare: solo file creati dall'app
  // (appProperties app/kind), mai file dell'utente o PDF. Tiene le più recenti.
  function backupsToDelete(files, keep = MAX_COMPLETE_COPIES) {
    return (files || [])
      .filter(file => file.appProperties?.app === "fogli-viaggio" &&
        file.appProperties?.kind === "backup")
      .sort((a, b) => String(b.createdTime || "").localeCompare(String(a.createdTime || "")))
      .slice(Math.max(0, keep));
  }
  const retryDelay = attempts => Math.min(30 * 60_000, 30_000 * 2 ** Math.max(0, attempts - 1));

  function enqueueItem(queue, item) {
    const rest = queue.filter(entry => entry.dedupKey !== item.dedupKey);
    return [...rest, { attempts: 0, nextAttempt: 0, createdAt: Date.now(), ...item }];
  }

  function uniqueFileName(name, existingNames, stamp = new Date()) {
    if (!existingNames.includes(name)) return name;
    const dot = name.lastIndexOf(".");
    const base = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : "";
    const suffix = stamp.toISOString().slice(0, 19).replace(/[-:T]/g, "").replace(/(\d{8})(\d{6})/, "$1-$2");
    let candidate = base + " (" + suffix + ")" + ext;
    let counter = 2;
    while (existingNames.includes(candidate)) candidate = base + " (" + suffix + "-" + counter++ + ")" + ext;
    return candidate;
  }

  let config = null;
  let token = null;
  let tokenExpiresAt = 0;
  let folders = {};
  let processing = false;
  let processingPromise = null;
  let foldersPromise = null;
  let lastResult = "";

  const storage = {
    get(key, fallback) {
      try {
        const value = localStorage.getItem(config.storagePrefix + key);
        return value === null ? fallback : JSON.parse(value);
      } catch { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(config.storagePrefix + key, JSON.stringify(value)); } catch { /* coda non salvata: l'app continua offline */ }
    }
  };

  const clientId = () => (config?.getClientId?.() || GOOGLE_CLIENT_ID || "").trim();
  const queue = () => storage.get("queue", []);
  const saveQueue = items => storage.set("queue", items);
  const connected = () => Boolean(token && Date.now() < tokenExpiresAt);
  const everConnected = () => storage.get("connected", false) === true;

  function status() {
    const pending = queue().length;
    let message;
    if (!clientId()) {
      message = "Drive non è ancora configurato: manca il Client ID Google. " +
        "Crealo una volta in Google Cloud Console (istruzioni nella Guida) e incollalo qui sotto. " +
        "Intanto l’app funziona normalmente e i documenti restano in coda sul dispositivo.";
    } else if (connected()) {
      message = pending ? "Drive collegato. Documenti in attesa di sincronizzazione: " + pending + "."
        : "Drive collegato e sincronizzato.";
    } else if (everConnected()) {
      message = "Drive era collegato, ma l’accesso è scaduto. Tocca Collega Drive per riattivarlo" +
        (pending ? ": " + pending + " documenti sono in coda." : ".");
    } else {
      message = "Drive non collegato." + (pending ? " Documenti in coda: " + pending + "." : "");
    }
    return { message, pending, connected: connected(), configured: Boolean(clientId()), lastResult };
  }

  function notify() { config?.onStatus?.(status()); }

  function init(options) {
    config = { storagePrefix: "fogli-viaggio-drive-", ...options };
    folders = storage.get("folders", {});
    window.addEventListener("online", () => { void processQueue(); });
    notify();
    return status();
  }

  function enqueue(item) {
    if (!config || !folderForKind(item.kind) || !item.dedupKey) return false;
    const referenceDate = normalizeReferenceDate(item.referenceDate);
    saveQueue(enqueueItem(queue(), { ...item,
      ...(referenceDate ? { referenceDate } : {}), folder: folderForKind(item.kind) }));
    notify();
    void processQueue();
    return true;
  }

  function loadGis() {
    if (window.google?.accounts?.oauth2) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = GIS_SRC;
      script.async = true;
      script.onload = () => window.google?.accounts?.oauth2
        ? resolve() : reject(new Error("Il servizio di accesso Google non si è caricato."));
      script.onerror = () => reject(new Error("Impossibile caricare l’accesso Google: controlla la connessione."));
      document.head.append(script);
    });
  }

  async function connect() {
    if (!clientId()) {
      const error = new Error("Manca il Client ID Google: crealo in Google Cloud Console e incollalo nelle impostazioni Drive qui sotto (istruzioni nella Guida).");
      error.code = "missing-client-id";
      throw error;
    }
    await loadGis();
    await new Promise((resolve, reject) => {
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: clientId(),
        scope: SCOPE,
        callback: response => {
          if (response?.access_token) {
            token = response.access_token;
            tokenExpiresAt = Date.now() + Math.max(60, (response.expires_in || 3600) - 60) * 1000;
            storage.set("connected", true);
            resolve();
          } else {
            reject(new Error("Accesso a Google non completato" +
              (response?.error ? " (" + response.error + ")" : "") + ". Riprova e accetta il permesso Drive."));
          }
        },
        error_callback: error => reject(new Error("Accesso a Google interrotto" +
          (error?.type ? " (" + error.type + ")" : "") + ". Riprova."))
      });
      client.requestAccessToken({ prompt: everConnected() ? "" : "consent" });
    });
    await ensureFolders();
    notify();
    await processQueue(true);
    return status();
  }

  function disconnect() {
    if (token && window.google?.accounts?.oauth2?.revoke) {
      try { window.google.accounts.oauth2.revoke(token, () => {}); } catch { /* revoca best effort */ }
    }
    token = null;
    tokenExpiresAt = 0;
    storage.set("connected", false);
    lastResult = "Drive scollegato. I documenti in coda restano sul dispositivo.";
    notify();
    return status();
  }

  async function api(path, options = {}) {
    const response = await fetch("https://www.googleapis.com/drive/v3/" + path, {
      ...options,
      headers: { Authorization: "Bearer " + token, ...(options.headers || {}) }
    });
    if (response.status === 401) {
      token = null;
      tokenExpiresAt = 0;
      throw new Error("Accesso a Google scaduto: tocca Collega Drive per riattivarlo.");
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error("Google Drive ha rifiutato l’operazione (" + response.status + ")" +
        (detail ? ": " + detail.slice(0, 160) : "") + ".");
    }
    return response.status === 204 ? null : response.json();
  }

  const escapeQuery = value => String(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'");

  async function findFolder(name, parentId) {
    const query = ["mimeType = 'application/vnd.google-apps.folder'", "trashed = false",
      "name = '" + escapeQuery(name) + "'",
      parentId ? "'" + parentId + "' in parents" : "'root' in parents"].join(" and ");
    const data = await api("files?q=" + encodeURIComponent(query) + "&fields=files(id,name)&pageSize=10");
    return data.files?.[0]?.id || null;
  }

  async function createFolder(name, parentId) {
    const data = await api("files", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder",
        appProperties: { app: "fogli-viaggio", folder: name },
        ...(parentId ? { parents: [parentId] } : {}) })
    });
    return data.id;
  }

  async function ensureFoldersOnce() {
    if (!connected()) throw new Error("Collega prima Google Drive.");
    const root = folders.root && await folderExists(folders.root)
      ? folders.root : await findFolder(FOLDERS.root, null) || await createFolder(FOLDERS.root, null);
    folders = { root };
    for (const key of ["source", "compiled", "refunds", "archive"]) {
      folders[key] = await findFolder(FOLDERS[key], root) || await createFolder(FOLDERS[key], root);
    }
    storage.set("folders", folders);
    return { ...folders };
  }

  function ensureFolders() {
    foldersPromise ||= ensureFoldersOnce().finally(() => { foldersPromise = null; });
    return foldersPromise;
  }

  // Cartelle anno/mese create solo quando servono e riusate se esistono
  // già (ricerca per nome dentro la cartella madre, niente doppioni).
  async function ensureSubfolder(parentId, name) {
    return await findFolder(name, parentId) || await createFolder(name, parentId);
  }

  async function ensureFolderForItem(item) {
    await ensureFolders();
    const folderKey = item.folder || folderForKind(item.kind);
    let parentId = folders[folderKey];
    if (!parentId) throw new Error("Cartella Drive non pronta: tocca Sincronizza ora.");
    for (const part of folderPathForItem(item).slice(1)) {
      parentId = await ensureSubfolder(parentId, part);
    }
    return parentId;
  }

  async function folderExists(id) {
    try {
      const data = await api("files/" + encodeURIComponent(id) + "?fields=id,trashed");
      return Boolean(data.id && !data.trashed);
    } catch { return false; }
  }

  async function alreadyUploaded(dedupKey) {
    const query = "appProperties has { key='dedupKey' and value='" + escapeQuery(dedupKey) + "' } and trashed = false";
    const data = await api("files?q=" + encodeURIComponent(query) + "&fields=files(id,name)&pageSize=1");
    return data.files?.[0] || null;
  }

  async function namesInFolder(folderId) {
    const query = "'" + folderId + "' in parents and trashed = false";
    const data = await api("files?q=" + encodeURIComponent(query) + "&fields=files(name)&pageSize=1000");
    return (data.files || []).map(file => file.name);
  }

  async function pruneOldBackups() {
    const folderId = folders.archive;
    if (!folderId) return 0;
    const query = "'" + folderId + "' in parents and trashed = false" +
      " and appProperties has { key='app' and value='fogli-viaggio' }" +
      " and appProperties has { key='kind' and value='backup' }";
    const data = await api("files?q=" + encodeURIComponent(query) +
      "&fields=files(id,name,createdTime,appProperties)&orderBy=createdTime desc&pageSize=1000");
    const old = backupsToDelete(data.files || []);
    let deleted = 0;
    let failure = null;
    for (const file of old) {
      try {
        await api("files/" + encodeURIComponent(file.id), { method: "DELETE" });
        deleted++;
      } catch (error) { failure ||= error; }
    }
    if (failure) throw failure;
    return deleted;
  }

  async function upload(item, document) {
    const existing = await alreadyUploaded(item.dedupKey);
    if (existing) return existing;
    const folderId = await ensureFolderForItem(item);
    // Mai sovrascrivere: se il nome esiste già, carica con un nome univoco.
    const name = uniqueFileName(document.name || item.name || "documento.pdf", await namesInFolder(folderId));
    const metadata = { name, parents: [folderId],
      appProperties: { app: "fogli-viaggio", dedupKey: item.dedupKey, kind: item.kind } };
    const boundary = "fogli-viaggio-" + Math.random().toString(36).slice(2);
    const body = new Blob([
      "--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" +
        JSON.stringify(metadata) + "\r\n--" + boundary + "\r\nContent-Type: " +
        (document.blob.type || "application/octet-stream") + "\r\n\r\n",
      document.blob,
      "\r\n--" + boundary + "--"
    ]);
    const response = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name", {
      method: "POST",
      headers: { Authorization: "Bearer " + token,
        "Content-Type": "multipart/related; boundary=" + boundary },
      body
    });
    if (response.status === 401) {
      token = null;
      tokenExpiresAt = 0;
      throw new Error("Accesso a Google scaduto: tocca Collega Drive per riattivarlo.");
    }
    if (!response.ok) throw new Error("Caricamento su Drive non riuscito (" + response.status + "). Riproverò automaticamente.");
    return response.json();
  }

  async function processQueueOnce(manual = false) {
    if (!config || processing || !connected() || !navigator.onLine) { notify(); return status(); }
    processing = true;
    const pruneWasPending = storage.get("prunePending", false) === true;
    try {
      await ensureFolders();
      let items = queue();
      const now = Date.now();
      for (const item of [...items]) {
        if (!manual && item.nextAttempt && item.nextAttempt > now) continue;
        try {
          const document = await config.getDocument(item);
          if (!document?.blob) {
            // Cancellato dall'utente prima del caricamento: esce dalla coda.
            items = items.filter(entry => entry.dedupKey !== item.dedupKey);
            saveQueue(items);
            continue;
          }
          await upload(item, document);
          items = items.filter(entry => entry.dedupKey !== item.dedupKey);
          saveQueue(items);
          lastResult = "Ultimo caricamento riuscito: " + (document.name || item.name) +
            " in «" + folderPathForItem(item).join(" / ") + "».";
          if (item.kind === "backup") {
            // Pulizia anti-intasamento: se fallisce non blocca la coda,
            // viene riprovata alla prossima sincronizzazione.
            try {
              const removed = await pruneOldBackups();
              storage.set("prunePending", false);
              if (removed) lastResult += " Copie complete vecchie cancellate da sole: " + removed + ".";
            } catch {
              storage.set("prunePending", true);
              lastResult = "Copia completa salvata su Google Drive ✓ " +
                "La pulizia delle copie vecchie non è riuscita: riproverò da solo, non devi fare niente.";
            }
          }
        } catch (error) {
          const attempts = (item.attempts || 0) + 1;
          items = items.map(entry => entry.dedupKey === item.dedupKey
            ? { ...entry, attempts, nextAttempt: Date.now() + retryDelay(attempts), lastError: error.message }
            : entry);
          saveQueue(items);
          lastResult = "Sincronizzazione in attesa: " + error.message;
          if (!connected()) break;
        }
        notify();
      }
      if (pruneWasPending && storage.get("prunePending", false) === true && connected()) {
        try {
          const removed = await pruneOldBackups();
          storage.set("prunePending", false);
          if (removed) lastResult = "Pulizia fatta: copie complete vecchie cancellate da sole: " + removed + ".";
        } catch {
          lastResult = "La pulizia delle copie complete vecchie non è riuscita: riproverò da solo, non devi fare niente.";
        }
      }
      if (!queue().length && lastResult.startsWith("Ultimo")) {
        lastResult += " Coda vuota.";
      }
    } catch (error) {
      lastResult = "Sincronizzazione non riuscita: " + error.message;
    } finally {
      processing = false;
      notify();
    }
    return status();
  }

  async function processQueue(manual = false) {
    if (processingPromise) {
      await processingPromise.catch(() => {});
      if (queue().length && connected()) return processQueue(manual);
      return status();
    }
    processingPromise = processQueueOnce(manual);
    try { return await processingPromise; }
    finally { processingPromise = null; }
  }

  async function syncNow() {
    if (!clientId()) {
      const error = new Error("Manca il Client ID Google: incollalo nelle impostazioni Drive qui sotto (istruzioni nella Guida).");
      error.code = "missing-client-id";
      throw error;
    }
    if (!connected()) await connect();
    return processQueue(true);
  }

  return { GOOGLE_CLIENT_ID, FOLDERS, KIND_FOLDER, MONTH_NAMES, folderForKind,
    parseReferenceDate, normalizeReferenceDate, monthParts, folderPathForItem,
    enqueueItem, retryDelay,
    MAX_COMPLETE_COPIES, backupsToDelete,
    uniqueFileName, init, enqueue, connect, disconnect, syncNow, processQueue, status,
    queueLength: () => queue().length };
})();
