"use strict";

const appVersion = "v11.1.3-test";
const pdf = window.FoglioPDF;
const serviceFields = window.CampiServizio;
const tours = window.GestioneTour;
const tourPdf = window.PdfTour;
const dailyPdf = window.PdfResoconto;
const byId = id => document.getElementById(id);
const form = byId("sheet");
const controls = {};
const today = () => localISO(new Date());
const actionIds = ["start-tour", "preview", "next-day", "end-tour", "source", "receipts",
  "export-backup", "import-backup", "tour-pdf", "change-vehicle", "camera",
  "cancel-day", "delete-current-day", "save-rewrite", "abort-rewrite"];
const placeFields = ["departure", "destination"];

const dataSections = {
  crew: [
    ["driver", "Autista 1"], ["secondDriver", "Autista 2"],
    ["bus", "Mezzo"], ["seats", "Posti", "number"], ["plate", "Targa"]
  ],
  service: [
    ["day", "Data della giornata", "date"], ["serviceNo", "Servizio nr."],
    ["fromDate", "Servizio dal", "date"], ["toDate", "Al", "date"],
    ["serviceCode", "Cod. Servizio"], ["passengers", "Passeggeri nr.", "number"],
    ["telepass", "Telepass", [["", "Come da PDF"], ["yes", "Sì"], ["no", "No"]]],
    ["tie", "Cravatta", [["", "Come da PDF"], ["yes", "Sì"], ["no", "No"]]],
    ["client", "Cliente"], ["clientPhone", "Tel. cliente", "tel"],
    ["reference", "Referente"], ["referencePhone", "Tel. referente", "tel"],
    ["departTime", "Partenza alle ore", "time"], ["returnTime", "Rientro previsto per le ore", "time"],
    ["departure", "Partenza da"], ["meeting", "Punto di ritrovo"],
    ["destination", "Destinazione"], ["trip", "Viaggio (nel dettaglio PDF)"],
    ["departNotes", "Note partenza", "text", true], ["route", "Note percorso", "text", true],
    ["itinerary", "Programma e itinerario della giornata", "textarea", true]
  ],
  distance: [
    ["kmStart", "Km. par. · Partenza", "number"], ["kmEnd", "Km. arr. · Arrivo", "number"]
  ],
  cash: [
    ["advance", "Acconto ricevuto (€)", "money"], ["cashBox", "Cassa (€)", "money"],
    ["toCollect", "Da incassare (€)", "money"], ["cashDate", "In data", "date"],
    ["advanceDescription", "Descrizione acconto"],
    ["communication", "Comunicazione dell’autista alla ditta e viceversa", "textarea", true]
  ]
};

const sections = {
  crew: [["driver", "Nome autista", "text", true], ["bus", "Numero autobus"],
    ["plate", "Targa"], ["day", "Data della giornata", "date", true]],
  service: [["client", "Cliente / agenzia", "text", true]],
  distance: [["departure", "Da"], ["destination", "A"], ["kmStart", "KM partenza", "number"],
    ["kmEnd", "KM arrivo", "number"]],
  cash: [["advance", "Acconto ricevuto (€)", "money"], ["advanceDescription", "Descrizione (facoltativa)"]],
  message: [["communication", "Comunicazione (facoltativa)", "textarea", true]]
};
const roadKinds = ["PARCHEGGIO", "ZTL", "TASSA/FRONTIERA"];
const expenseButtons = {
  PARCHEGGIO: ["Parcheggio", ""], ZTL: ["ZTL / Pass", "purple"], "TASSA/FRONTIERA": ["Tassa / Frontiera", "amber"],
  PASTO: ["Pasto", "green"], HOTEL: ["Hotel", "purple"], VARIE: ["Extra", ""]
};

let db;
let receiptStorageUsesBytes = false;
let draft;
let savedDraft;
let locked = false;
let pending = Promise.resolve();
let installPrompt;
let cameraSession;
let updateRegistration;
let updateCheck;
let dismissedUpdate;
let updateRequested = false;
let storageReady = false;
let unsaved = false;
const receiptUrls = [];
const savedFileBytes = new WeakMap();
const officialScope = location.pathname.startsWith("/app-spese-viaggio/");
const positionKey = officialScope ? "app-spese-viaggio-posizione" : "app-test-posizione";
const resumeSections = [...document.querySelectorAll("[data-resume-section]")];
let positionFrame;
let latestPosition;
let trackPosition = false;

function localISO(date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, "0")).join("-");
}

function nextDate(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  return localISO(new Date(year, month - 1, day + 1));
}

function newDraft(previous = {}, tourId = null) {
  const fields = Object.fromEntries(Object.values(dataSections).flat().map(([key]) => [key, ""]));
  for (const key of ["driver", "secondDriver", "bus", "seats", "plate", "hideZero"]) {
    if (key in previous) fields[key] = previous[key];
  }
  fields.day = today();
  fields.hideZero ??= true;
  return {
    id: crypto.randomUUID(), tourId, revision: 0, fields,
    source: null, sourceName: "", sourceFields: {}, sourceProgram: [],
    dayEdited: false, expenses: [], fuel: [], receipts: [], tour: []
  };
}

function followingDay(current, total) {
  const fields = { ...current.fields, day: nextDate(current.fields.day),
    kmStart: current.fields.kmEnd || current.fields.kmStart,
    departure: tours.currentLeg(current).destination || tours.currentLeg(current).departure };
  for (const key of ["kmEnd", "destination", "departTime", "meeting", "departNotes",
    "itinerary", "cashBox", "cashDate", "advance", "advanceDescription", "toCollect", "communication"]) {
    fields[key] = "";
  }
  fields.itinerary = pdf.itineraryOn(current.sourceProgram, fields.day);
  return { ...newDraft(fields, current.tourId), fields, source: current.source, sourceName: current.sourceName,
    sourceFields: current.sourceFields, sourceProgram: current.sourceProgram,
    tour: [...current.tour, total], sourceUnrecognized: current.sourceUnrecognized,
    ...(current.sourceHistory ? { sourceHistory: current.sourceHistory } : {}),
    recordedPlaces: { departure: Boolean(fields.departure), destination: false },
    prepared: true, dayStarted: false };
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(label, listener) {
  const node = element("button", label);
  node.type = "button";
  node.addEventListener("click", listener);
  return node;
}

function field(labelText, type, value, wide) {
  const label = element("label", labelText, wide ? "wide" : "");
  let input;
  if (Array.isArray(type)) {
    input = element("select");
    input.setAttribute("aria-label", labelText);
    for (const [value, text] of type) input.add(new Option(text, value));
  } else if (type === "textarea") {
    input = element("textarea");
    input.rows = 2;
  } else {
    input = element("input");
    const decimals = { money: 2, liters: 2, price: 3 }[type];
    input.type = decimals ? "text" : type;
    if (decimals) {
      input.inputMode = "decimal";
      input.pattern = "[0-9]{0," + (type === "money" ? 9 : 6) + "}([.,][0-9]{0," + decimals + "})?";
      input.title = "Inserisci un numero con al massimo " + decimals + " cifre decimali.";
    }
    if (input.type === "number") {
      input.min = "0";
      input.step = "1";
    }
  }
  if (["text", "tel", "textarea"].includes(type)) {
    input.dataset.uppercase = "";
    input.autocapitalize = "characters";
  }
  input.value = value;
  label.append(input);
  return { label, input };
}

function upper(value) {
  return value.toLocaleUpperCase("it-IT");
}

function onFieldInput(input, listener) {
  const commit = event => {
    if (event.isComposing) return;
    if (Object.hasOwn(input.dataset, "uppercase")) {
      const value = input.value;
      const uppercase = upper(value);
      if (value !== uppercase) {
        const start = input.selectionStart;
        const end = input.selectionEnd;
        const direction = input.selectionDirection;
        input.value = uppercase;
        if (start !== null && end !== null) {
          input.setSelectionRange(upper(value.slice(0, start)).length,
            upper(value.slice(0, end)).length, direction);
        }
      }
    }
    listener(input.inputMode === "decimal" ? input.value.replace(",", ".") : input.value);
  };
  input.addEventListener("input", commit);
  if (Object.hasOwn(input.dataset, "uppercase")) input.addEventListener("compositionend", commit);
}

function normalizeDraftText(state) {
  let changed = false;
  const normalize = (item, key) => {
    const value = item[key];
    if (typeof value === "string" && upper(value) !== value) {
      item[key] = upper(value);
      changed = true;
    }
  };
  for (const [key, , type = "text"] of Object.values(sections).flat()) {
    if (["text", "tel", "textarea"].includes(type)) normalize(state.fields, key);
  }
  for (const entry of state.expenses) normalize(entry, "description");
  for (const entry of state.fuel) normalize(entry, "cardName");
  return changed;
}

function buildForm() {
  for (const [section, fields] of Object.entries(sections)) {
    for (const [key, text, type = "text", wide] of fields) {
      const { label, input } = field(text, type, "", wide);
      input.name = key;
      controls[key] = input;
      onFieldInput(input, value => {
        if (input.type !== "date" && !input.validity.valid) return;
        const place = placeFields.includes(key) && draft.recordedPlaces?.[key] !== true;
        if (draft.fields[key] === value && !place) return;
        if (place) draft.recordedPlaces = { ...draft.recordedPlaces, [key]: true };
        draft.fields[key] = value;
        if (key === "day") {
          draft.dayEdited = true;
          const known = pdf.itineraryOn(draft.sourceProgram, draft.fields.day);
          if (!draft.fields.itinerary || draft.sourceProgram?.some(row => row.text === draft.fields.itinerary)) {
            draft.fields.itinerary = known;
          }
        }
        updateTotals();
        saveDraft();
      });
      byId(section).append(label);
    }
  }
  controls.day.required = true;
  form.elements.hideZero.addEventListener("change", () => {
    draft.fields.hideZero = form.elements.hideZero.checked;
    saveDraft(false);
  });
  for (const [kind, [label, color]] of Object.entries(expenseButtons)) {
    const control = button("+ " + label, () => addEntry("expenses", kind));
    if (color) control.classList.add(color);
    byId(roadKinds.includes(kind) ? "road-buttons" : "other-buttons").append(control);
  }
  for (const control of document.querySelectorAll("[data-fuel]")) {
    control.addEventListener("click", () => addEntry("fuel", control.dataset.fuel));
  }
}

function openStorage() {
  return new Promise((resolve, reject) => {
    const preview = location.pathname.split("/").includes("fogli-di-viaggio-anteprima");
    const databaseName = officialScope ? "app-spese-viaggio" :
      preview ? "fogli-di-viaggio-anteprima" : "fogli-di-viaggio-pdf-test";
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("draft");
      request.result.createObjectStore("archive", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Chiudi le altre schede della prova e ricarica."));
  });
}

async function checkReceiptStorage() {
  receiptStorageUsesBytes = await new Promise(resolve => {
    const transaction = db.transaction("draft", "readwrite");
    const store = transaction.objectStore("draft");
    const key = "verifica-supporto-file";
    transaction.oncomplete = () => resolve(false);
    transaction.onabort = () => resolve(true);
    transaction.onerror = () => resolve(true);
    try {
      store.put({ receipts: [new Blob([new Uint8Array([255, 216, 255, 217])], { type: "image/jpeg" })] }, key);
      store.delete(key);
    } catch (error) {
      console.info("Salvataggio immagine in byte", error.message);
      transaction.abort();
      resolve(true);
    }
  });
}

function fileBytes(file) {
  if (!file) return null;
  if (!savedFileBytes.has(file)) {
    savedFileBytes.set(file, file.arrayBuffer().catch(error => {
      savedFileBytes.delete(file);
      throw error;
    }));
  }
  return savedFileBytes.get(file);
}

function fileFromStorage(value, type) {
  if (!value || value instanceof Blob) return value;
  const file = new Blob([value], { type });
  savedFileBytes.set(file, Promise.resolve(value));
  return file;
}

async function draftToStorage(state) {
  if (!state) return state;
  const history = state.sourceHistory && await Promise.all(state.sourceHistory.map(async item => ({
    name: item.name, file: await fileBytes(item.file)
  })));
  const stored = { ...state, source: await fileBytes(state.source), ...(history ? { sourceHistory: history } : {}) };
  if (receiptStorageUsesBytes) {
    stored.receipts = await Promise.all(state.receipts.map(fileBytes));
    if (state.receiptOriginals) {
      stored.receiptOriginals = await Promise.all(state.receiptOriginals.map(async file =>
        file && { type: file.type, bytes: await fileBytes(file) }));
    }
  }
  return stored;
}

function draftFromStorage(state) {
  if (!state) return state;
  if (state.receiptOriginals?.some(value => value?.bytes instanceof ArrayBuffer)) receiptStorageUsesBytes = true;
  return {
    ...state,
    source: fileFromStorage(state.source, "application/pdf"),
    ...(state.sourceHistory ? { sourceHistory: state.sourceHistory.map(item => ({
      name: item.name, file: fileFromStorage(item.file, "application/pdf")
    })) } : {}),
    receipts: state.receipts.map(value => fileFromStorage(value, "image/jpeg")),
    ...(state.receiptOriginals ? { receiptOriginals: state.receiptOriginals.map(value =>
      !value || value instanceof Blob ? value : fileFromStorage(value.bytes, value.type)) } : {})
  };
}

async function detachDraftReceipts(state) {
  // A Blob returned by IndexedDB can refer to a browser-owned file. Keep a separate
  // copy for the open day so rewriting that record cannot invalidate its image URLs or bytes.
  const copies = new Map();
  function copy(file) {
    if (!file) return null;
    if (!copies.has(file)) {
      copies.set(file, fileBytes(file).then(bytes => new Blob([bytes], { type: file.type })));
    }
    return copies.get(file);
  }
  return { ...state, receipts: await Promise.all(state.receipts.map(copy)),
    ...(state.receiptOriginals ? { receiptOriginals: await Promise.all(state.receiptOriginals.map(copy)) } : {}) };
}

async function archiveToStorage(record) {
  const [blob, state] = await Promise.all([fileBytes(record.blob), draftToStorage(record.state)]);
  return { ...record, blob, state };
}

function archiveFromStorage(record) {
  return {
    ...record,
    blob: fileFromStorage(record.blob, "application/pdf"),
    state: draftFromStorage(record.state)
  };
}

function read(store, key) {
  return new Promise((resolve, reject) => {
    const objectStore = db.transaction(store, "readonly").objectStore(store);
    const request = key === undefined ? objectStore.getAll() : objectStore.get(key);
    request.onsuccess = () => {
      try {
        resolve(store === "draft" ? draftFromStorage(request.result) :
          request.result.map(archiveFromStorage));
      } catch (error) {
        reject(error);
      }
    };
    request.onerror = () => reject(request.error);
  });
}

async function persist(next, expected, records = [], removeId, replaceRecords = false, durability) {
  try {
    await persistSnapshot(next, expected, records, removeId, replaceRecords, durability);
  } catch (error) {
    if (receiptStorageUsesBytes || !/Blobs?[/ ]|Blob\/File|File data/i.test(error.message)) throw error;
    // Retry the same atomic write when the browser's IndexedDB implementation rejects file objects.
    receiptStorageUsesBytes = true;
    await persistSnapshot(next, expected, records, removeId, replaceRecords, durability);
  }
}

async function persistSnapshot(next, expected, records, removeId, replaceRecords, durability) {
  const [storedDraft, storedRecords] = await Promise.all([
    draftToStorage(next), Promise.all(records.map(archiveToStorage))
  ]);
  return new Promise((resolve, reject) => {
    const removeIds = (Array.isArray(removeId) ? removeId : [removeId]).filter(Boolean);
    const stores = records.length || removeIds.length ? ["draft", "archive"] : ["draft"];
    const transaction = durability
      ? db.transaction(stores, "readwrite", { durability })
      : db.transaction(stores, "readwrite");
    const store = transaction.objectStore("draft");
    const request = store.get("current");
    let conflict, writeFailure;
    request.onsuccess = () => {
      const current = request.result;
      if (current?.id !== expected?.id || current?.revision !== expected?.revision) {
        conflict = new Error("La bozza è cambiata in un’altra scheda. Ricarica prima di continuare.");
        transaction.abort();
        return;
      }
      if (stores.includes("archive")) {
        const archive = transaction.objectStore("archive");
        for (const id of removeIds) archive.delete(id);
        for (const record of storedRecords) {
          if (replaceRecords) {
            archive.put(record);
            continue;
          }
          const lookup = archive.getKey(record.id);
          lookup.onsuccess = () => {
            if (lookup.result === undefined) archive.add(record);
          };
        }
      }
      store.put(storedDraft, "current");
    };
    transaction.oncomplete = resolve;
    transaction.onerror = event => {
      const error = event.target.error;
      if (!error || error.name === "AbortError") return;
      writeFailure ||= error;
      event.preventDefault();
      try {
        transaction.abort();
      } catch (abortError) {
        if (abortError.name !== "InvalidStateError") reject(abortError);
      }
    };
    transaction.onabort = () => {
      const failure = writeFailure || transaction.error;
      reject(conflict || (failure?.name === "QuotaExceededError"
        ? new Error("Spazio del browser esaurito. Esporta un backup per mettere al sicuro i dati.")
        : failure || new Error("Salvataggio interrotto.")));
    };
  });
}

function saveDraft(markDay = true) {
  if (markDay && hasDraftWork(draft)) {
    draft.dayStarted = true;
  }
  rememberPosition();
  unsaved = true;
  byId("draft-status").textContent = "Salvataggio della bozza…";
  draft.revision += 1;
  const { source, receipts, ...fieldsAndLists } = draft;
  const snapshot = { ...structuredClone(fieldsAndLists), source, receipts: [...receipts] };
  pending = pending.catch(error => console.warn("Nuovo tentativo di salvataggio", error.message)).then(async () => {
    await persist(snapshot, savedDraft);
    savedDraft = { id: snapshot.id, revision: snapshot.revision };
  });
  pending.then(() => {
    if (draft.id === snapshot.id && draft.revision === snapshot.revision) {
      unsaved = false;
      draftStatus();
    }
  }, error => {
    byId("draft-status").textContent = "Bozza da salvare";
    show("error", "Bozza non salvata. " + error.message);
  });
  return pending;
}

function show(mode, message) {
  for (const id of ["status", "action-status"]) {
    const node = byId(id);
    node.textContent = message;
    node.classList.toggle("error", mode === "error");
  }
}

function setLocked(value) {
  locked = value;
  for (const id of actionIds) byId(id).disabled = value;
  byId("start-tour").disabled = value || Boolean(draft?.tourId);
  if (!value && draft) {
    const rewriting = Boolean(draft.rewrite);
    for (const id of ["preview", "next-day", "tour-pdf", "end-tour"]) {
      byId(id).disabled = !draft.tourId || rewriting;
      byId(id).hidden = rewriting;
    }
    byId("save-rewrite").hidden = !rewriting;
    byId("abort-rewrite").hidden = !rewriting;
    byId("cancel-day").hidden = rewriting;
    byId("delete-current-day").hidden = rewriting;
    byId("cancel-day").disabled = !draft.tourId;
    byId("cancel-day").textContent = draft.cancelled ? "Riattiva questa giornata" : "Annulla questa giornata";
  }
  form.elements.hideZero.disabled = value;
  form.inert = value;
}

function draftStatus() {
  byId("draft-status").textContent = "Bozza salvata su questo dispositivo";
  byId("change-vehicle").hidden = !draft.tourId;
  byId("start-tour").hidden = Boolean(draft.tourId);
  controls.bus.readOnly = controls.plate.readOnly = Boolean(draft.tour.length || draft.vehicleSegments?.length);
  const days = draft.tour.length;
  byId("tour-status").textContent = draft.rewrite
    ? "Stai correggendo la giornata del " + pdf.date(draft.rewrite.originalDay)
    : draft.tourId
      ? "Tour in corso · " + days + (days === 1 ? " giornata chiusa" : " giornate chiuse") +
        (draft.cancelled ? " · Giornata annullata" : "")
      : draft.lastTourId ? "Tour concluso" : "Nessun tour attivo";
  byId("cancelled-banner").hidden = !draft.cancelled;
  byId("rewrite-banner").hidden = !draft.rewrite;
}

function render() {
  for (const [key, input] of Object.entries(controls)) {
    input.value = placeFields.includes(key) ? tours.currentLeg(draft)[key] : draft.fields[key] ?? "";
    if (!input.value && !input.required && input.matches('input[type="date"]:invalid, input[type="time"]:invalid')) {
      // WebKit can keep stale date/time editor state after clearing an optional value.
      const type = input.type;
      input.type = "text";
      input.type = type;
    }
  }
  form.elements.hideZero.checked = draft.fields.hideZero;
  byId("source-name").textContent = draft.sourceName
    ? draft.sourceName + (draft.sourceUnrecognized ? " · Originale salvato. Compila i dati a mano." : "")
    : "Nessun PDF selezionato.";
  renderEntries("expenses");
  renderEntries("fuel");
  renderReceipts();
  updateTotals();
  draftStatus();
}

function updateTotals() {
  if (draft.cancelled) {
    byId("distance-total").value = "Giornata annullata: chilometri non conteggiati";
    byId("fuel-total").value = "";
    byId("expense-total").value = "Giornata annullata: spese non conteggiate";
    byId("fuel").querySelectorAll("output").forEach(total => { total.value = ""; });
    return;
  }
  const km = tours.kilometers(draft);
  const segments = draft.vehicleSegments || [];
  const entries = pdf.expenses(draft);
  const totals = pdf.expenseSummary(entries);
  byId("distance-total").value = km !== null ? km.toLocaleString("it-IT") + " km totali" :
    segments.length ? tours.sumKilometers(segments).toLocaleString("it-IT") + " km registrati · tratta in corso" : "";
  byId("fuel-total").value = ["Gasolio", "AdBlue"].map(label => {
    const amount = entries.filter(entry => entry.label === label).reduce((sum, entry) => sum + entry.cents, 0);
    return label + " € " + pdf.money(amount);
  }).join(" · ");
  byId("expense-total").value = "Rimborsabili € " + pdf.money(totals.reimbursable) +
    " · Non rimborsabili € " + pdf.money(totals.total - totals.reimbursable) + " · Totale € " + pdf.money(totals.total);
  byId("fuel").querySelectorAll("output").forEach((total, index) => {
    const entry = draft.fuel[index];
    total.value = "Totale € " + pdf.money(pdf.fuelCents(entry.liters, entry.price));
  });
}

const paymentChoices = [["unknown", "Da indicare"], ["cash", "Contanti"], ["card", "Carta"]];

function addEntry(list, kind) {
  const base = { kind, payment: "unknown", reimbursable: false };
  draft[list].push(list === "fuel" ?
    { ...base, liters: "", price: "", card: "", cardName: "" } :
    { ...base, description: "", amount: "" });
  renderEntries(list);
  updateTotals();
  saveDraft();
}

function renderEntries(list) {
  const items = draft[list];
  const containers = list === "fuel" ? [byId("fuel")] : [byId("road-expenses"), byId("other-expenses")];
  for (const container of containers) container.replaceChildren();
  for (const [index, item] of items.entries()) {
    const fuel = list === "fuel";
    const title = fuel ? (item.kind === "GASOLIO" ? "Gasolio" : "AdBlue") : pdf.expenseKinds[item.kind][0];
    const article = element("article", "", "entry");
    const header = element("header");
    const remove = button("Rimuovi", () => {
      items.splice(index, 1);
      renderEntries(list);
      updateTotals();
      saveDraft();
    });
    remove.setAttribute("aria-label", "Rimuovi " + title + " " + (index + 1));
    header.append(element("strong", title), remove);
    const fields = element("div", "", "fields");
    const entryFields = fuel ? [
      ["liters", "Litri", "liters"], ["price", "Prezzo al litro", "price"],
      ["card", "Carta carburante", [["", "Nessuna"], ["ENI", "ENI"], ["DKV", "DKV"], ["SHELL", "Shell"],
        ["ESSO", "Esso"], ["MANUALE", "Altra carta"]]]
    ] : [["description", "Descrizione"], ["amount", "Importo (€)", "money"]];
    if (fuel && item.card === "MANUALE") entryFields.push(["cardName", "Nome della carta"]);
    entryFields.push(["payment", "Pagamento", paymentChoices]);
    for (const [key, labelText, type = "text"] of entryFields) {
      const { label, input } = field(labelText, type, item[key]);
      onFieldInput(input, value => {
        if (!input.validity.valid || item[key] === value) return;
        item[key] = value;
        if (key === "card") {
          if (item.card) item.payment = "card";
          renderEntries(list);
        }
        updateTotals();
        saveDraft();
      });
      fields.append(label);
    }
    const label = element("label", "", "check");
    const check = element("input");
    check.type = "checkbox";
    check.checked = item.reimbursable;
    check.addEventListener("change", () => {
      item.reimbursable = check.checked;
      updateTotals();
      saveDraft();
    });
    label.append(check, "Rimborsabile");
    article.append(header, fields, label);
    if (fuel) {
      const amount = element("output", "", "total");
      amount.value = "Totale € " + pdf.money(pdf.fuelCents(item.liters, item.price));
      article.append(amount);
    }
    containers[list === "expenses" && !roadKinds.includes(item.kind) ? 1 : 0].append(article);
  }
}

function renderReceipts() {
  for (const url of receiptUrls.splice(0)) URL.revokeObjectURL(url);
  const list = byId("receipt-list");
  list.replaceChildren();
  for (const [index, blob] of draft.receipts.entries()) {
    const figure = element("figure");
    const img = element("img");
    img.alt = "Scontrino " + (index + 1);
    img.src = URL.createObjectURL(blob);
    receiptUrls.push(img.src);
    figure.append(img, button("Rimuovi", () => {
      void removeReceipt(index);
    }));
    list.append(figure);
  }
}

async function removeReceipt(index) {
  if (locked) return;
  setLocked(true);
  try {
    await pending;
    const originals = draft.receiptOriginals?.filter((_, i) => i !== index);
    const next = { ...draft, receipts: draft.receipts.filter((_, i) => i !== index),
      ...(originals ? { receiptOriginals: originals } : {}), revision: draft.revision + 1 };
    await persist(next, savedDraft);
    adopt(next);
  } catch (error) {
    show("error", "Ricevuta conservata. " + error.message);
  } finally {
    setLocked(false);
  }
}

async function compressImage(file) {
  const image = new Image();
  const url = URL.createObjectURL(file);
  try {
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 2400 / Math.max(image.width, image.height));
    const canvas = element("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Immagine non leggibile.")), "image/jpeg", 0.88);
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function cameraStatus(message, error = false) {
  const status = byId("camera-status");
  status.textContent = message;
  status.classList.toggle("error", error);
}

function cameraFeedback(message, error = false) {
  const status = byId("camera-feedback");
  status.textContent = message;
  status.classList.toggle("error", error);
}

function stopReceiptCamera() {
  const video = byId("camera-video");
  video.srcObject?.getTracks().forEach(track => track.stop());
  video.srcObject = null;
  video.hidden = true;
}

async function openReceiptCamera() {
  if (locked) return;
  const { id, tourId, fields: { day } } = draft;
  if (!tourId || !isValidDate(day)) {
    cameraFeedback("Avvia il tour e indica la data della giornata prima di scattare.", true);
    return;
  }
  const session = { id, tourId, day, saving: false, needsReload: false };
  cameraSession = session;
  setLocked(true);
  cameraFeedback("");
  byId("camera-shot").disabled = true;
  byId("camera-native").hidden = true;
  byId("camera-native").disabled = false;
  byId("camera-close").disabled = false;
  byId("camera-dialog").showModal();
  cameraStatus("Apertura della fotocamera…");
  const video = byId("camera-video");
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Accesso diretto alla fotocamera non disponibile.");
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 2560 }, height: { ideal: 1920 } }
    });
    if (cameraSession !== session) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    video.srcObject = stream;
    video.hidden = false;
    await video.play();
    if (cameraSession !== session) return;
    const track = stream.getVideoTracks()[0];
    track.addEventListener("ended", () => {
      if (cameraSession !== session || session.saving || session.needsReload) return;
      byId("camera-shot").disabled = true;
      byId("camera-native").hidden = false;
      cameraStatus("La fotocamera si è interrotta. Riaprila o usa quella del telefono.", true);
    });
    byId("camera-shot").disabled = false;
    cameraStatus("");
  } catch (error) {
    if (cameraSession !== session) return;
    stopReceiptCamera();
    byId("camera-native").hidden = false;
    cameraStatus(error.name === "NotAllowedError"
      ? "Accesso alla fotocamera negato. Consenti l’accesso nelle impostazioni o usa la fotocamera del telefono."
      : "Fotocamera integrata non disponibile. Puoi aprire quella del telefono.", true);
  }
}

function captureCameraFrame() {
  const video = byId("camera-video");
  if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
    throw new Error("L’immagine della fotocamera non è ancora pronta. Riprova.");
  }
  const canvas = element("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("Non è stato possibile acquisire l’immagine.");
  context.drawImage(video, 0, 0);
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (blob?.size && blob.type === "image/jpeg") resolve({ original: blob, receipt: blob });
    else reject(new Error("Non è stato possibile ottenere il file JPEG dello scatto."));
  }, "image/jpeg", 0.94));
}

async function captureNativeFile(file) {
  if (!file?.size) throw new Error("La fotocamera non ha restituito una fotografia. Riprova.");
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength !== file.size) throw new Error("Il file dello scatto è incompleto. Riprova.");
  const original = new Blob([bytes], { type: file.type || "application/octet-stream" });
  return { original, receipt: await compressImage(original) };
}

async function matchingPhoto(saved, image) {
  if (!saved || saved.type !== image.type || saved.size !== image.size) return false;
  const [actual, expected] = await Promise.all([saved.arrayBuffer(), fileBytes(image)]);
  const bytes = new Uint8Array(expected);
  return new Uint8Array(actual).every((value, index) => value === bytes[index]);
}

async function saveCameraReceipt(acquire) {
  const session = cameraSession;
  if (!session || session.saving || session.needsReload) return;
  session.saving = true;
  byId("camera-shot").disabled = true;
  byId("camera-native").disabled = true;
  byId("camera-close").disabled = true;
  cameraStatus("Salvataggio della fotografia…");
  let committed = false;
  try {
    // Acquire the frame or read the temporary native camera file before any unrelated await.
    const { original, receipt } = await acquire();
    await pending;
    if (draft.id !== session.id || draft.tourId !== session.tourId || draft.fields.day !== session.day) {
      throw new Error("La giornata è cambiata. Riapri la fotocamera dalla giornata corretta.");
    }
    const index = draft.receipts.length;
    const next = { ...draft, receipts: [...draft.receipts, receipt],
      receiptOriginals: [...(draft.receiptOriginals || draft.receipts.map(() => null)), original],
      dayStarted: true, revision: draft.revision + 1 };
    await persist(next, savedDraft, [], undefined, false, "strict");
    committed = true;
    const saved = await read("draft", "current");
    if (!saved || saved.id !== next.id || saved.revision !== next.revision || saved.tourId !== session.tourId ||
        saved.fields.day !== session.day || !await matchingPhoto(saved.receipts[index], receipt) ||
        !await matchingPhoto(saved.receiptOriginals?.[index], original)) {
      throw new Error("La verifica dello scatto in archivio non è riuscita.");
    }
    adopt(next);
    cameraFeedback("Foto salvata nella giornata del " + pdf.date(session.day) + ".");
    byId("camera-dialog").close();
    void checkStorage();
  } catch (error) {
    session.needsReload = committed;
    const message = committed
      ? "Lo scatto potrebbe essere già salvato. Riapri l’app per controllare prima di scattare di nuovo."
      : "Foto non salvata. " + error.message;
    cameraStatus(message, true);
    cameraFeedback(message, true);
  } finally {
    session.saving = false;
    byId("camera-shot").disabled = session.needsReload || !byId("camera-video").srcObject?.active;
    byId("camera-native").disabled = session.needsReload;
    byId("camera-close").disabled = false;
  }
}

function confirmAction(title, message, confirmLabel = "Conferma", cancelLabel = "Annulla") {
  const dialog = byId("confirm");
  byId("confirm-title").textContent = title;
  byId("confirm-message").textContent = message;
  dialog.querySelector('[value="confirm"]').textContent = confirmLabel;
  dialog.querySelector('[value="cancel"]').textContent = cancelLabel;
  dialog.returnValue = "cancel";
  return new Promise(resolve => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "confirm"), { once: true });
    dialog.showModal();
  });
}


function longDate(iso) {
  if (!isValidDate(iso)) return iso || "";
  return new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(iso + "T00:00:00Z"));
}

const driveClientIdKey = officialScope ? "app-spese-viaggio-drive-client-id" : "app-test-drive-client-id";
const driveStoragePrefix = officialScope ? "app-spese-viaggio-drive-" : "app-test-drive-";

function queueDrive(item) {
  try { window.DriveSync?.enqueue(item); } catch (error) { console.warn("Coda Drive non aggiornata", error.message); }
}

// Data che decide la cartella Drive per mese: giornata per i fogli
// giornalieri, fine tour per tour intero e rimborsi, prima giornata per
// il PDF originale dell'azienda. Senza data valida si usa il salvataggio.
function driveValidDate(value) {
  return typeof value === "string" && isValidDate(value) ? value : null;
}
function driveSavedDate(savedAt) {
  const date = new Date(Number(savedAt) || Date.now());
  return Number.isFinite(date.valueOf()) ? localISO(date) : today();
}
function driveTourEndDate(record, context = []) {
  const summaryTo = driveValidDate(record.summary?.to) ||
    driveValidDate(context.find(entry => entry.kind === "tour" &&
      entry.tourId === record.tourId)?.summary?.to);
  if (summaryTo) return summaryTo;
  const days = context.filter(entry => entry.tourId === record.tourId)
    .map(entry => driveValidDate(entry.state?.fields?.day)).filter(Boolean).sort();
  return days.at(-1) || driveValidDate(record.state?.fields?.day) ||
    driveSavedDate(record.savedAt);
}
function recordDriveReferenceDate(record, context = []) {
  if (["tour", "personal", "refunds"].includes(record.kind)) {
    return driveTourEndDate(record, context);
  }
  return driveValidDate(record.state?.fields?.day) ||
    driveValidDate(record.summary?.from) || driveSavedDate(record.savedAt);
}
function sourceDriveReferenceDate(state, context = []) {
  const name = state?.sourceName || "";
  const candidates = [
    driveValidDate(state?.sourceFields?.day),
    driveValidDate(state?.fields?.day),
    ...context.filter(entry => entry.state?.source &&
      (entry.state.sourceName || "") === name)
      .map(entry => driveValidDate(entry.state.fields?.day))
  ].filter(Boolean).sort();
  return candidates[0] || today();
}

function queueDriveRecord(record, context = []) {
  if (!record) return;
  if (record.blob && record.kind && record.kind !== "preview") {
    queueDrive({ kind: record.kind, recordId: record.id, name: record.name || pdfName(record.kind, record),
      referenceDate: recordDriveReferenceDate(record, context),
      dedupKey: record.kind + ":" + record.id + ":" + record.savedAt + ":" + record.blob.size });
  }
  const source = record.state?.source;
  if (source) {
    const name = record.state.sourceName || "Foglio-di-viaggio-azienda.pdf";
    queueDrive({ kind: "source", recordId: record.id, name,
      referenceDate: sourceDriveReferenceDate(record.state, context),
      dedupKey: "source:" + name + ":" + source.size });
  }
}

function queueDriveBackup() {
  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  queueDrive({ kind: "backup", recordId: "backup", name: "Archivio-completo-" + stamp + ".json",
    dedupKey: "backup:" + stamp });
}

async function buildBackup() {
  const records = await read("archive");
  const archive = await Promise.all(records.map(async record => ({
    ...record, blob: await encodeBlob(record.blob), state: await encodeState(record.state)
  })));
  const payload = { draft: await encodeState(draft), archive,
    position: latestPosition?.id === draft.id ? latestPosition : null };
  const data = { format: fullArchiveFormat, checksum: await backupChecksum(payload), payload };
  return { blob: new Blob([JSON.stringify(data)], { type: "application/json" }),
    name: pdfName("backup", { state: draft }).replace(/\.pdf$/, ".json") };
}

async function driveDocument(item) {
  if (item.kind === "backup") return buildBackup();
  const archive = await read("archive");
  const record = archive.find(entry => entry.id === item.recordId);
  if (item.kind === "source") {
    const state = record?.state || (draft.id === item.recordId ? draft : null);
    if (state?.source) return { blob: state.source, name: state.sourceName || item.name };
    const byName = archive.find(entry => entry.state?.source &&
      (entry.state.sourceName || "") === item.name);
    if (byName) return { blob: byName.state.source, name: item.name };
    return null;
  }
  if (record?.blob) return { blob: record.blob, name: record.name || item.name };
  return null;
}

function simpleDriveStatus(status) {
  if (!status.configured) return "Google Drive non è ancora attivo su questo telefono. L’app salva tutto qui e funziona lo stesso.";
  if (status.connected && !status.pending) return "Salvato su Google Drive ✓";
  if (status.connected) return "Sto salvando su Google Drive…";
  if (status.pending) return "Si salverà su Google Drive appena possibile. Intanto è tutto salvato sul telefono ✓";
  return "Tocca il pulsante qui sotto per salvare anche su Google Drive.";
}

function renderDriveStatus(status = window.DriveSync?.status()) {
  if (!status) return;
  byId("drive-status").textContent = simpleDriveStatus(status);
  byId("drive-detail").textContent = [status.message, status.lastResult].filter(Boolean).join(" ");
  byId("drive-connect").textContent = status.connected ? "Google Drive è collegato ✓" : "Collega Google Drive";
  byId("drive-connect").disabled = status.connected;
  byId("drive-disconnect").hidden = !status.connected && !status.pending;
}

function setupDrive() {
  const input = byId("drive-client-id");
  try { input.value = localStorage.getItem(driveClientIdKey) || ""; } catch { input.value = ""; }
  window.DriveSync.init({
    storagePrefix: driveStoragePrefix,
    getClientId: () => { try { return localStorage.getItem(driveClientIdKey) || ""; } catch { return ""; } },
    getDocument: driveDocument,
    onStatus: renderDriveStatus
  });
  byId("drive-save-client-id").addEventListener("click", () => {
    const value = input.value.trim();
    try {
      if (value) localStorage.setItem(driveClientIdKey, value);
      else localStorage.removeItem(driveClientIdKey);
    } catch { /* il campo resta compilato per questa apertura */ }
    renderDriveStatus();
    show("ok", value ? "Impostazione Drive salvata su questo dispositivo." : "Impostazione Drive rimossa.");
  });
  byId("drive-connect").addEventListener("click", async () => {
    try {
      show("ok", "Apro l’accesso a Google…");
      await window.DriveSync.connect();
      await queueAllDriveDocuments();
      show("ok", "Google Drive collegato. Salvo i documenti da solo, non devi fare altro ✓");
    } catch (error) {
      show("error", error.code === "missing-client-id"
        ? "Google Drive non è ancora attivo: manca un’impostazione che deve fare Giovanni una sola volta. La trovi in fondo, in «Impostazioni per Giovanni»."
        : "Non sono riuscito a collegare Google Drive. Controlla la connessione e riprova. " + error.message);
      renderDriveStatus();
    }
  });
  byId("drive-sync-now").addEventListener("click", async () => {
    try {
      await queueAllDriveDocuments();
      const status = await window.DriveSync.syncNow();
      show(status.pending ? "error" : "ok", status.pending
        ? "Alcuni documenti si salveranno appena torna internet. Intanto sono salvati sul telefono ✓"
        : "Salvato su Google Drive ✓");
    } catch (error) {
      show("error", error.code === "missing-client-id"
        ? "Google Drive non è ancora attivo: manca un’impostazione che deve fare Giovanni una sola volta, in fondo alla pagina."
        : "Non sono riuscito a salvare su Google Drive. Controlla la connessione e riprova.");
      renderDriveStatus();
    }
  });
  byId("drive-disconnect").addEventListener("click", async () => {
    if (!await confirmAction("Scollega Google Drive",
      "L’app smetterà di salvare su Google Drive. I documenti già su Drive e quelli sul telefono restano dove sono.",
      "Sì, scollega", "No, lascia collegato")) return;
    window.DriveSync.disconnect();
    show("ok", "Google Drive scollegato.");
  });
}

async function queueAllDriveDocuments() {
  const archive = await read("archive");
  for (const record of archive) queueDriveRecord(record, archive);
  if (draft.source) {
    queueDrive({ kind: "source", recordId: draft.id, name: draft.sourceName || "Foglio-di-viaggio-azienda.pdf",
      referenceDate: sourceDriveReferenceDate(draft, archive),
      dedupKey: "source:" + (draft.sourceName || "") + ":" + draft.source.size });
  }
  queueDriveBackup();
}

async function ensureSavedBeforeUse(record) {
  await pending;
  if (unsaved || savedDraft.id !== draft.id || savedDraft.revision !== draft.revision) {
    throw new Error("Non sono riuscito a salvare la giornata. Controlla lo spazio sul telefono e riprova.");
  }
  const saved = await read("draft", "current");
  if (!saved || saved.id !== draft.id || saved.revision !== draft.revision) {
    throw new Error("Non sono riuscito a salvare la giornata. Riprova tra un momento.");
  }
  const archive = await read("archive");
  if (record?.id) {
    const stored = archive.find(entry => entry.id === record.id);
    if (stored?.blob) {
      if (record.blob && stored.blob.size !== record.blob.size) {
        throw new Error("Il documento salvato non è aggiornato. Riprova tra un momento.");
      }
      return stored;
    }
  }
  // Documento appena creato (per esempio anteprima del tour): prima salvo
  // la giornata corrente in archivio, poi consento condivisione o scaricamento.
  if (draft.tourId && !draft.rewrite) await archivePreview(draft, archive);
  else if (record?.state && record.state.id !== draft.id) {
    throw new Error("Non trovo questo documento nell’archivio salvato. Riprova dall’archivio.");
  }
  return record;
}

function tourDocuments(archive, tourId) {
  return archive.filter(record => record.tourId === tourId &&
    ["tour", "personal", "refunds"].includes(record.kind));
}

async function regeneratedTourDocuments(archive, tourId, days) {
  const existing = tourDocuments(archive, tourId);
  if (!existing.length) return { records: [], removeIds: [] };
  if (!days.length) return { records: [], removeIds: existing.map(record => record.id) };
  const report = tours.report(days);
  const summary = tourSummary(tourId, report);
  const company = existing.find(record => record.kind === "tour");
  const personal = existing.find(record => record.kind === "personal") ||
    existing.find(record => record.kind === "refunds");
  const records = [
    { id: company?.id || "tour-" + tourId, kind: "tour", tourId, summary,
      name: pdfName("tour", { summary }), blob: await tourPdf.generate(report), savedAt: Date.now() },
    { id: personal?.id || "personale-" + tourId, kind: "personal", tourId, summary,
      name: pdfName("personal", { summary }),
      blob: await tourPdf.personalRefunds(report, false, report.days), savedAt: Date.now() }
  ];
  const keep = new Set(records.map(record => record.id));
  return { records, removeIds: existing.filter(record => !keep.has(record.id)).map(record => record.id) };
}

function draftWithUpdatedTourTotals(days) {
  if (!draft.tourId) return draft;
  const closed = days.filter(day => day.state.fields.day < draft.fields.day);
  return { ...draft, tour: closed.map(day => tours.totalForDay(day.state)),
    revision: draft.revision + 1 };
}

function dayChangeDescription(record) {
  const state = record.state;
  const parts = ["i dati della giornata"];
  if (state.expenses.length || state.fuel.length) parts.push("le spese");
  if (state.receipts.length) parts.push(state.receipts.length === 1 ? "la foto della ricevuta" : "le foto delle ricevute");
  if (record.blob) parts.push("il PDF di questa giornata");
  if (state.source) parts.push("la copia del PDF dell’azienda salvata con questa giornata");
  return parts.join(", ");
}

async function deleteArchivedDay(record) {
  if (locked) return;
  if (draft.rewrite) { show("error", "Prima finisci o annulla la correzione in corso."); return; }
  setLocked(true);
  try {
    const archive = await read("archive");
    const current = archive.find(entry => entry.id === record.id);
    if (!current?.state) throw new Error("Questa giornata non è più nell’archivio.");
    const tourId = current.state.tourId;
    const days = tours.daysOf(archive, tourId).filter(day => day.id !== current.id);
    const concluded = tourDocuments(archive, tourId).length > 0;
    const lastDay = concluded && !days.length;
    const message = "La giornata del " + longDate(current.state.fields.day) +
      " verrà cancellata per sempre: " + dayChangeDescription(current) + ". " +
      (lastDay ? "È l’unica giornata del tour, quindi verrà cancellato anche il tour con i suoi PDF. "
        : concluded ? "Il resto del tour resta e i PDF del tour verranno rifatti senza questa giornata. "
        : "Il resto del tour resta. ") + "Vuoi continuare?";
    if (!await confirmAction("Cancella questa giornata", message, "Sì, cancella per sempre", "No, non cancellare")) return;
    await pending;
    const tourDocs = await regeneratedTourDocuments(archive, tourId, days);
    const nextDraft = draft.tourId === tourId && !draft.rewrite
      ? draftWithUpdatedTourTotals(days) : draft;
    await persist(nextDraft, savedDraft, tourDocs.records, [current.id, ...tourDocs.removeIds], true);
    if (nextDraft !== draft) adopt(nextDraft);
    for (const doc of tourDocs.records) queueDriveRecord(doc, tourDocs.records);
    queueDriveBackup();
    await renderArchive();
    show("ok", "Giornata del " + longDate(current.state.fields.day) + " cancellata.");
  } catch (error) {
    show("error", "Non sono riuscito a cancellare la giornata. " + error.message);
  } finally { setLocked(false); }
}

async function deleteArchivedDraft(record) {
  if (locked) return;
  setLocked(true);
  try {
    if (!await confirmAction("Cancella questa bozza",
      "La bozza del " + longDate(record.state.fields.day) + " verrà cancellata per sempre. Il resto resta. Vuoi continuare?",
      "Sì, cancella per sempre", "No, non cancellare")) return;
    await pending;
    await persist(draft, savedDraft, [], record.id, true);
    await renderArchive();
    show("ok", "Bozza cancellata.");
  } catch (error) {
    show("error", "Non sono riuscito a cancellare la bozza. " + error.message);
  } finally { setLocked(false); }
}

async function cancelArchivedDay(record) {
  if (locked) return;
  if (draft.rewrite) { show("error", "Prima finisci o annulla la correzione in corso."); return; }
  setLocked(true);
  try {
    if (!await confirmAction("Annulla questa giornata",
      "La giornata del " + longDate(record.state.fields.day) + " resterà nell’archivio con la scritta ANNULLATA, " +
      "ma chilometri e spese non verranno conteggiati. Non serve inventare chilometri o destinazioni. Vuoi continuare?",
      "Sì, annulla la giornata", "No, lascia com’è")) return;
    await pending;
    const archive = await read("archive");
    const current = archive.find(entry => entry.id === record.id);
    if (!current?.state) throw new Error("Questa giornata non è più nell’archivio.");
    const state = { ...current.state, cancelled: true };
    const updated = { ...current, state, blob: await dailyPdf.create(state), savedAt: Date.now() };
    const days = tours.daysOf(archive, state.tourId).map(day => day.id === current.id ? updated : day);
    const tourDocs = await regeneratedTourDocuments(archive, state.tourId, days);
    const nextDraft = draft.tourId === state.tourId ? draftWithUpdatedTourTotals(days) : draft;
    await persist(nextDraft, savedDraft, [updated, ...tourDocs.records], tourDocs.removeIds, true);
    if (nextDraft !== draft) adopt(nextDraft);
    queueDriveRecord(updated);
    for (const doc of tourDocs.records) queueDriveRecord(doc, tourDocs.records);
    await renderArchive();
    show("ok", "Giornata del " + longDate(state.fields.day) + " annullata. Resta nell’archivio, senza conteggi.");
  } catch (error) {
    show("error", "Non sono riuscito ad annullare la giornata. " + error.message);
  } finally { setLocked(false); }
}

async function rewriteArchivedDay(record, reactivate = false) {
  if (locked) return;
  if (draft.rewrite) { show("error", "Stai già correggendo una giornata. Prima salvala o annulla la correzione."); return; }
  setLocked(true);
  try {
    const message = reactivate
      ? "La giornata annullata del " + longDate(record.state.fields.day) + " tornerà nel modulo: " +
        "completa chilometri e destinazione, poi tocca «Salva giornata corretta». Il PDF dell’azienda e i dati già compilati restano."
      : "La giornata del " + longDate(record.state.fields.day) + " tornerà nel modulo per correggerla. " +
        "Il PDF dell’azienda e i dati già compilati restano. La giornata che stai compilando ora verrà conservata e la ritroverai dopo.";
    if (!await confirmAction(reactivate ? "Riattiva e correggi" : "Correggi questa giornata", message,
      "Sì, apri la giornata", "No, lascia com’è")) return;
    await pending;
    const archive = await read("archive");
    const current = archive.find(entry => entry.id === record.id);
    if (!current?.state) throw new Error("Questa giornata non è più nell’archivio.");
    const recovery = recoveryRecord(draft);
    const state = await detachDraftReceipts(current.state);
    const next = { ...state, id: crypto.randomUUID(), revision: 0,
      ...(reactivate ? { cancelled: false } : {}),
      rewrite: { recordId: current.id, tourId: current.state.tourId,
        originalDay: current.state.fields.day, returnRecordId: recovery[0]?.id || null } };
    delete next.open;
    await persist(next, savedDraft, recovery);
    adopt(next);
    await renderArchive();
    show("ok", "Correggi pure la giornata. Quando hai finito tocca «Salva giornata corretta» in fondo.");
    window.scrollTo(0, 0);
  } catch (error) {
    show("error", "Non sono riuscito ad aprire la giornata. " + error.message);
  } finally { setLocked(false); }
}

async function finishRewrite() {
  if (locked || !draft.rewrite) return;
  setLocked(true);
  try {
    validate(true);
    if (!await confirmAction("Salva giornata corretta",
      "La giornata del " + longDate(draft.fields.day) + " sostituirà quella salvata prima, con il PDF rifatto. " +
      "Il PDF dell’azienda resta conservato. Vuoi continuare?",
      "Sì, salva la correzione", "No, continua a correggere")) return;
    await pending;
    const archive = await read("archive");
    const rewrite = draft.rewrite;
    const original = archive.find(entry => entry.id === rewrite.recordId);
    if (!original?.state) throw new Error("La giornata da correggere non è più nell’archivio.");
    const days = tours.daysOf(archive, rewrite.tourId);
    if (days.some(day => day.id !== rewrite.recordId && day.state.fields.day === draft.fields.day)) {
      throw new Error("Nel tour c’è già una giornata con la data " + longDate(draft.fields.day) +
        ". Controlla la data: così non creiamo doppioni.");
    }
    const { rewrite: _ignored, ...cleanState } = draft;
    const state = { ...cleanState, id: original.state.id, tourId: rewrite.tourId };
    const updated = { ...original, kind: "day", state, name: pdfName("day", { state }),
      blob: await dailyPdf.create(state), savedAt: Date.now() };
    delete updated.open;
    delete updated.previewRevision;
    const nextDays = days.map(day => day.id === rewrite.recordId ? updated : day);
    const tourDocs = await regeneratedTourDocuments(archive, rewrite.tourId, nextDays);
    const returnRecord = rewrite.returnRecordId
      ? archive.find(entry => entry.id === rewrite.returnRecordId) : null;
    let nextDraft;
    const removeIds = [...tourDocs.removeIds];
    if (returnRecord?.state) {
      nextDraft = { ...await detachDraftReceipts(returnRecord.state),
        revision: (returnRecord.state.revision || 0) + 1 };
      if (nextDraft.tourId === rewrite.tourId) {
        const closed = nextDays.filter(day => day.state.fields.day < nextDraft.fields.day);
        nextDraft = { ...nextDraft, tour: closed.map(day => tours.totalForDay(day.state)) };
      }
      removeIds.push(returnRecord.id);
    } else {
      nextDraft = { ...newDraft(state.fields), lastTourId: rewrite.tourId };
    }
    await persist(nextDraft, savedDraft, [updated, ...tourDocs.records], removeIds, true);
    adopt(nextDraft);
    queueDriveRecord(updated);
    for (const doc of tourDocs.records) queueDriveRecord(doc, tourDocs.records);
    queueDriveBackup();
    await renderArchive();
    show("ok", "Giornata corretta e salvata ✓ Il PDF dell’azienda è rimasto conservato.");
  } catch (error) {
    show("error", "Non sono riuscito a salvare la correzione. " + error.message);
  } finally { setLocked(false); }
}

async function abortRewrite() {
  if (locked || !draft.rewrite) return;
  setLocked(true);
  try {
    if (!await confirmAction("Annulla la correzione",
      "Le correzioni fatte ora verranno buttate via e la giornata salvata prima resterà com’era. Vuoi continuare?",
      "Sì, butta le correzioni", "No, continua a correggere")) return;
    await pending;
    const archive = await read("archive");
    const returnRecord = draft.rewrite.returnRecordId
      ? archive.find(entry => entry.id === draft.rewrite.returnRecordId) : null;
    let nextDraft;
    const removeIds = [];
    if (returnRecord?.state) {
      nextDraft = { ...await detachDraftReceipts(returnRecord.state),
        revision: (returnRecord.state.revision || 0) + 1 };
      removeIds.push(returnRecord.id);
    } else {
      nextDraft = { ...newDraft(draft.fields), lastTourId: draft.rewrite.tourId };
    }
    await persist(nextDraft, savedDraft, [], removeIds, true);
    adopt(nextDraft);
    await renderArchive();
    show("ok", "Correzione annullata. La giornata salvata prima è rimasta com’era.");
  } catch (error) {
    show("error", "Non sono riuscito ad annullare la correzione. " + error.message);
  } finally { setLocked(false); }
}

async function toggleCurrentDayCancelled() {
  if (locked || !draft.tourId || draft.rewrite) return;
  setLocked(true);
  try {
    if (!draft.cancelled && !await confirmAction("Annulla questa giornata",
      "La giornata del " + longDate(draft.fields.day) + " verrà segnata ANNULLATA. " +
      "Non serve inserire chilometri o destinazioni e non verrà conteggiata. " +
      "Poi tocca «Giorno successivo» oppure «Fine tour» per chiuderla. Vuoi continuare?",
      "Sì, annulla la giornata", "No, lascia com’è")) return;
    await pending;
    const next = { ...draft, cancelled: !draft.cancelled, dayStarted: true, revision: draft.revision + 1 };
    await persist(next, savedDraft);
    adopt(next);
    show("ok", next.cancelled
      ? "Giornata annullata. Ora tocca «Giorno successivo» o «Fine tour»: non servono chilometri."
      : "Giornata riattivata. Completa chilometri e destinazione prima di chiuderla.");
  } catch (error) {
    show("error", "Non sono riuscito a salvare. " + error.message);
  } finally { setLocked(false); }
}

async function deleteCurrentDay() {
  if (locked || draft.rewrite) return;
  setLocked(true);
  try {
    if (!await confirmAction("Cancella questa giornata",
      "I dati inseriti per la giornata del " + longDate(draft.fields.day) +
      " verranno cancellati per sempre: spese, foto e chilometri di oggi. " +
      "Il PDF dell’azienda e le giornate già chiuse del tour restano. Vuoi continuare?",
      "Sì, cancella per sempre", "No, non cancellare")) return;
    await pending;
    const next = { ...newDraft(draft.fields, draft.tourId),
      fields: { ...newDraft(draft.fields, draft.tourId).fields, day: draft.fields.day },
      source: draft.source, sourceName: draft.sourceName, sourceFields: draft.sourceFields,
      sourceProgram: draft.sourceProgram, sourceUnrecognized: draft.sourceUnrecognized,
      ...(draft.sourceHistory ? { sourceHistory: draft.sourceHistory } : {}),
      tour: draft.tour, lastTourId: draft.lastTourId };
    next.fields.itinerary = pdf.itineraryOn(next.sourceProgram, next.fields.day);
    await persist(next, savedDraft, [], previewId(draft), true);
    adopt(next);
    await renderArchive();
    show("ok", "Giornata cancellata. Puoi ricominciare a compilarla da capo.");
  } catch (error) {
    show("error", "Non sono riuscito a cancellare la giornata. " + error.message);
  } finally { setLocked(false); }
}

const pdfTypes = { day: "resoconto", tour: "foglio-aziendale", refunds: "riepilogo-amministrativo",
  personal: "rimborsi-personali" };
let pdfSequence = 0;
const pdfSession = [...crypto.getRandomValues(new Uint8Array(4))]
  .map(value => value.toString(16).padStart(2, "0")).join("");

function pdfName(kind, record) {
  const fields = record?.state?.fields;
  const trip = record?.summary;
  const clean = value => String(value || "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").slice(0, 44).replace(/^-+|-+$/g, "");
  const shortDate = date => date && pdf.date(date).replaceAll("/", "-").replace(/-(\d{2})(\d{2})$/, "-$2");
  const from = fields?.day || trip?.from;
  const to = trip?.to !== from ? trip?.to : "";
  const parties = [clean(fields?.client || trip?.clients?.join(" ")),
    clean(fields?.driver || fields?.secondDriver || trip?.drivers?.join(" "))].filter(Boolean);
  const period = [shortDate(from), shortDate(to)].filter(Boolean).join("_");
  const travel = clean(fields?.trip || trip?.references?.join(" "));
  const title = kind === "day" || kind === "preview" ? [period, ...parties, travel] : [...parties, period, travel];
  const now = new Date();
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(v => String(v).padStart(2, "0")).join("");
  const stamp = localISO(now).replaceAll("-", "") + "-" + time + "-" + String(now.getMilliseconds()).padStart(3, "0");
  return [pdfTypes[kind] || "backup-fogli-di-viaggio", ...title.filter(Boolean)].join("-") +
    "_" + stamp + "-" + pdfSession + (pdfSequence++).toString(36) + ".pdf";
}

function download(blob, name) {
  const link = element("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

function downloadPdf(record, relatedSummary) {
  const kind = record.kind === "preview" ? "day" : record.kind || (record.state ? "day" : "tour");
  download(record.blob, pdfName(kind, relatedSummary ? { ...record, summary: relatedSummary } : record));
}

function showDetails(title, content) {
  byId("details-title").textContent = title;
  byId("details-content").replaceChildren(content);
  if (!byId("details").open) byId("details").showModal();
}

function dayDetails(record) {
  const content = element("div");
  if (record.state.cancelled) {
    content.append(element("p", "GIORNATA ANNULLATA · Chilometri e spese non conteggiati."));
  }
  const list = element("dl");
  for (const [key, label, type] of Object.values(dataSections).flat()) {
    const value = record.state.fields[key];
    if (value === "" || value === undefined) continue;
    const text = type === "date" ? pdf.date(value) :
      Array.isArray(type) ? type.find(([id]) => id === value)?.[1] || value : value;
    list.append(element("dt", label), element("dd", text));
  }
  content.append(list);
  if (record.state.vehicleSegments?.length) {
    const segments = element("ul");
    for (const leg of tours.legsOf(record.state)) {
      const reads = [leg.kmStart, leg.kmEnd].map(value => value === "" ? "—" : Number(value).toLocaleString("it-IT"));
      const place = [leg.departure, leg.destination].join(" – ");
      segments.append(element("li", [tours.vehicleLabel(leg), place.trim() === "–" ? "" : place,
        reads.join(" → "), (tours.legKilometers(leg) ?? "—") + " km"].filter(Boolean).join(" · ")));
    }
    const total = tours.kilometers(record.state);
    content.append(element("h3", "Tratte della giornata"), segments,
      element("p", record.state.cancelled ? "Chilometri non conteggiati perché la giornata è annullata."
        : total === null ? "Chilometri da completare" : "Totale giornata " + total.toLocaleString("it-IT") + " km"));
  }
  if (record.state.vehicleChange) {
    const change = record.state.vehicleChange;
    content.append(element("p", "Cambio prima della partenza · " + tours.vehicleLabel(change) +
      " · km finali " + change.kmEnd + (change.place ? " · " + change.place : "")));
  }
  for (const entry of pdf.expenses(record.state)) {
    content.append(element("p", entry.label + " · € " + pdf.money(entry.cents) +
      " · " + (paymentChoices.find(([key]) => key === entry.payment)?.[1] || "Da indicare") +
      " · " + (entry.reimbursable ? "Rimborsabile" : "Non rimborsabile") +
      (entry.description ? " · " + entry.description : "")));
  }
  for (const [index, original] of [{ file: record.state.source, name: record.state.sourceName },
    ...(record.state.sourceHistory || [])].filter(item => item.file).entries()) {
    content.append(button(index ? "Scarica PDF originale precedente " + index : "Scarica PDF originale",
      () => download(original.file, original.name || "Servizio-originale.pdf")));
  }
  for (const [index, receipt] of record.state.receipts.entries()) {
    const file = record.state.receiptOriginals?.[index] || receipt;
    const extension = ({ "image/jpeg": "jpg", "image/png": "png", "image/heic": "heic",
      "image/heif": "heif", "image/webp": "webp" })[file.type] || "img";
    content.append(button("Scarica ricevuta " + (index + 1), () => download(file,
      "Ricevuta-" + record.state.fields.day + "-" + (index + 1) + "." + extension)));
  }
  showDetails("Dati del " + pdf.date(record.state.fields.day), content);
}

function hasDraftWork(current) {
  const remainingFields = Object.values(dataSections).flat().map(([key]) => key)
    .filter(key => !["day", "driver", "secondDriver", "bus", "seats", "plate"].includes(key));
  return Boolean(current.cancelled || current.source || current.tour.length || current.vehicleSegments?.length || current.receipts.length || current.expenses.length ||
    current.fuel.length || remainingFields.some(key => current.fields[key]));
}

function recoveryRecord(current) {
  if (!hasDraftWork(current) && !current.tourId && !current.dayEdited && !current.fields.driver && !current.fields.bus && !current.fields.plate) return [];
  return [{ id: "bozza-" + current.id + "-" + current.revision, kind: "draft",
    name: "Bozza · " + pdf.date(current.fields.day), savedAt: Date.now(), state: current }];
}

function adopt(next) {
  const switchedDraft = draft.id !== next.id;
  normalizeDraftText(next);
  draft = next;
  savedDraft = { id: next.id, revision: next.revision };
  unsaved = false;
  render();
  if (switchedDraft) {
    window.scrollTo(0, 0);
    rememberPosition();
    savePosition();
  }
}

async function resumeDraft(record) {
  if (locked) return;
  if (draft.rewrite) { show("error", "Prima finisci o annulla la correzione in corso."); return; }
  setLocked(true);
  try {
    if (!await confirmAction("Riprendi bozza", "La bozza selezionata tornerà nel modulo. La bozza attuale sarà conservata nell’archivio.")) return;
    await pending;
    const archived = await read("archive");
    if (archived.some(entry => entry.kind === "tour" && entry.tourId === record.state.tourId)) {
      throw new Error("Questa bozza appartiene a un tour già concluso. I dati restano nell’archivio.");
    }
    const next = { ...await detachDraftReceipts(record.state), id: crypto.randomUUID(), revision: 0 };
    await persist(next, savedDraft, recoveryRecord(draft), record.id);
    adopt(next);
    await renderArchive();
    show("ok", "Bozza ripristinata.");
  } catch (error) {
    show("error", "Ripristino non riuscito. " + error.message);
  } finally {
    setLocked(false);
  }
}

function pdfActions(record, summary = null) {
  const name = () => pdfName(record.kind === "preview" ? "day" : record.kind || "day",
    summary ? { ...record, summary } : record);
  const downloadButton = button("Scarica PDF", async () => {
    downloadButton.disabled = true;
    try {
      const stored = await ensureSavedBeforeUse(record);
      queueDriveRecord(stored?.blob ? stored : record,
        summary ? [{ kind: "tour", tourId: record.tourId, summary }] : []);
      download(record.blob, name());
      show("ok", "Documento salvato nell’archivio e scaricamento avviato ✓");
    } catch (error) {
      show("error", error.message + " Lo scaricamento è stato fermato per non perdere i dati.");
    } finally { downloadButton.disabled = false; }
  });
  downloadButton.setAttribute("aria-label", "Scarica " + record.name);
  const controls = [downloadButton];
  if (navigator.share && navigator.canShare?.({ files: [new File([record.blob], "Foglio.pdf", { type: "application/pdf" })] })) {
    const shareButton = button("Condividi", async () => {
      shareButton.disabled = true;
      try {
        const stored = await ensureSavedBeforeUse(record);
        queueDriveRecord(stored?.blob ? stored : record,
        summary ? [{ kind: "tour", tourId: record.tourId, summary }] : []);
        await navigator.share({ files: [new File([record.blob], name(), { type: "application/pdf" })] });
        show("ok", "Documento salvato nell’archivio e condiviso ✓");
      } catch (error) {
        if (error.name !== "AbortError") {
          show("error", "Non ho condiviso il documento: " + error.message +
            " Controlla la connessione e riprova, oppure scarica il PDF.");
        }
      } finally { shareButton.disabled = false; }
    });
    controls.push(shareButton);
  }
  return controls;
}

function archiveGroupTitle(group, entries) {
  const tourId = group.tourId;
  const company = entries.find(item => item.kind === "tour" && item.tourId === tourId);
  const state = entries.find(item => item.state?.tourId === tourId)?.state;
  const period = company?.summary?.from && pdf.date(company.summary.from) +
    (company.summary.from === company.summary.to ? "" : " – " + pdf.date(company.summary.to));
  const title = [company?.summary?.clients?.join(" / ") || state?.fields.client,
    period || (state?.fields.day && pdf.date(state.fields.day))].filter(Boolean).join(" · ");
  return (company ? "Tour finito" : tourId === draft.tourId ? "Tour in corso" : "Bozza o giornate") +
    (title ? " · " + title : "");
}

function archiveTourGroupNode(group, entries, openGroup) {
  const summaryFor = record => entries.find(item => item.kind === "tour" && item.tourId === record.tourId)?.summary;
  const groupNode = element("li", "", "archive-group");
  const details = element("details");
  details.open = openGroup;
  details.append(element("summary", archiveGroupTitle(group, entries)));
  const list = element("ul");
  for (const record of group.records) {
    const row = element("li");
    const actions = element("div", "", "archive-actions");
    if (record.blob) {
      actions.append(...pdfActions(record, summaryFor(record)));
      if (record.state) actions.append(button("Vedi dati", () => dayDetails(record)));
      if (tours.matchesDay(record)) {
        actions.append(button("Correggi questa giornata", () => rewriteArchivedDay(record)));
        if (record.state.cancelled) {
          actions.append(button("Riattiva e correggi", () => rewriteArchivedDay(record, true)));
        } else {
          actions.append(button("Annulla questa giornata", () => cancelArchivedDay(record)));
        }
        const deleteButton = button("Cancella questa giornata", () => deleteArchivedDay(record));
        deleteButton.className = "danger";
        actions.append(deleteButton);
      }
      if (record.kind === "tour" && record.summary) {
        actions.append(button("Vedi riepilogo", () => showTourSummary(record.summary,
          entries.filter(document => document.tourId === record.tourId && document.blob), false,
          tours.daysOf(entries, record.tourId))));
      }
    } else {
      actions.append(button("Riprendi bozza", () => resumeDraft(record)));
      const deleteButton = button("Cancella questa bozza", () => deleteArchivedDraft(record));
      deleteButton.className = "danger";
      actions.append(deleteButton);
    }
    row.append(element("span", documentLabel(record)), actions);
    list.append(row);
  }
  details.append(list);
  groupNode.append(details);
  return groupNode;
}

// Tour e giornate raggruppati per mese in sezioni espandibili: il mese più
// recente è aperto, i più vecchi chiusi. In ricerca (openGroups) tutti i mesi
// con risultati sono aperti, così i risultati si vedono subito.
function renderArchiveGroups(container, groups, entries, emptyText, openGroups = false) {
  container.replaceChildren();
  if (!groups.length) {
    container.append(element("li", emptyText, "hint"));
    return;
  }
  tours.groupArchiveByMonth(groups).forEach((month, index) => {
    const monthNode = element("li", "", "archive-month");
    const details = element("details");
    details.open = openGroups || index === 0;
    details.append(element("summary", month.label + " · " + month.count +
      (month.count === 1 ? " tour o giornata" : " tour o giornate")));
    const list = element("ul", "", "archive-month-groups");
    for (const group of month.groups) list.append(archiveTourGroupNode(group, entries, openGroups));
    details.append(list);
    monthNode.append(details);
    container.append(monthNode);
  });
}

async function renderArchive() {
  const entries = (await read("archive")).sort((a, b) => b.savedAt - a.savedAt);
  const latest = byId("latest-document");
  latest.replaceChildren();
  const pdfEntry = entries.find(record => record.blob);
  const summaryFor = record => entries.find(item => item.kind === "tour" && item.tourId === record.tourId)?.summary;
  if (pdfEntry) latest.append(element("span", "Ultimo PDF · " + documentLabel(pdfEntry)), ...pdfActions(pdfEntry, summaryFor(pdfEntry)));
  const groups = tours.archiveGroups(entries);
  renderArchiveGroups(byId("archive"), groups.slice(0, 10), entries,
    "Non c’è ancora niente in archivio. Le giornate chiuse compariranno qui.");
  byId("archive-count").textContent = groups.length > 10
    ? "Qui vedi gli ultimi 10. Gli altri " + (groups.length - 10) +
      " sono salvati: cercali qui sotto in ARCHIVIO SPESE."
    : groups.length ? "Qui vedi tutto: " + groups.length + (groups.length === 1 ? " tour o giornata." : " tour o giornate.")
    : "";
  const query = byId("archive-search").value;
  const searching = Boolean(query.trim());
  // Senza ricerca, ARCHIVIO SPESE mostra tutto l'archivio raggruppato per
  // mese; con la ricerca mostra solo i risultati, già aperti.
  const results = searching ? tours.searchArchiveGroups(entries, query) : groups;
  renderArchiveGroups(byId("archive-search-results"), results, entries,
    searching ? "Non ho trovato niente con queste parole. Prova con la data, il cliente o la città."
      : "Non c’è ancora niente in archivio. Le giornate chiuse compariranno qui.",
    searching);
}

function documentLabel(record) {
  if (record.kind === "tour") return "PDF aziendale";
  if (record.kind === "refunds" || record.kind === "personal") return "PDF rimborsi personali";
  if (record.state && record.blob) return (record.state.cancelled ? "Giornata ANNULLATA · "
    : record.kind === "preview" ? "Giornaliero provvisorio · " : "Giornaliero · ") +
    pdf.date(record.state.fields.day);
  return record.name;
}

function validate(requireKm) {
  if (!draft.tourId) throw new Error("Premi Inizia tour per avviare il servizio.");
  if (draft.cancelled) {
    if (!isValidDate(draft.fields.day)) throw new Error("Indica la data della giornata annullata.");
    return;
  }
  if (!form.reportValidity()) throw new Error("Controlla i campi evidenziati.");
  const { kmStart, kmEnd } = draft.fields;
  if (requireKm && (kmStart === "" || kmEnd === "")) throw new Error("Inserisci KM partenza e KM arrivo. Per una sosta, usa lo stesso valore.");
  if (kmStart !== "" && kmEnd !== "" && Number(kmEnd) < Number(kmStart)) {
    throw new Error("I chilometri di arrivo devono essere almeno quelli di partenza.");
  }
  if (!isValidDate(draft.fields.day)) throw new Error("Indica la data della giornata.");
}

function tourSummary(tourId, report) {
  const { days, total, categories, km, from, to, services, codes, clients, drivers, vehicles } = report;
  return {
    tourId, from, to, km, categories, total, services, codes, clients, drivers, vehicles,
    references: [...new Set(days.map(({ state }) => state.fields.trip).filter(Boolean))],
    days: days.map(({ state, km, total, cancelled }) => ({ day: state.fields.day,
      km: cancelled ? 0 : km, cents: cancelled ? 0 : total.total,
      ...(cancelled ? { cancelled: true } : {}) }))
  };
}

function showTourSummary(summary, documents, provisional = false, dayRecords = []) {
  const content = element("div");
  const { from, to, days, km, total, categories, services, codes, clients, drivers, vehicles } = summary;
  const identity = clients.join(" / ");
  if (identity) content.append(element("p", identity));
  content.append(
    element("p", pdf.date(from) + " - " + pdf.date(to) + " · " + km.toLocaleString("it-IT") + " km"));
  if (services.length || codes.length) content.append(element("p", "Servizio " + [...services, ...codes].join(" · ")));
  if (clients.length) content.append(element("p", "Cliente " + clients.join(" · ")));
  if (drivers.length) content.append(element("p", "Autisti " + drivers.join(" · ")));
  if (vehicles.length) content.append(element("p", "Mezzi " + vehicles.join(" · ")));
  const rows = element("ul");
  for (const { day, km, cents, cancelled } of days) {
    const row = element("li", pdf.date(day) + (cancelled ? " · ANNULLATA · non conteggiata"
      : " · " + (km === null ? "Km da completare" : km.toLocaleString("it-IT") + " km") +
        " · € " + pdf.money(cents)));
    const record = dayRecords.find(item => item.state.fields.day === day);
    if (record) {
      const detail = element("div", "", "button-row");
      detail.append(button("Vedi dati", () => dayDetails(record)),
        button("Scarica giornata", () => {
          if (provisional && !record.open) return regenerateDay(record);
          return downloadPdf(record);
        }));
      row.append(detail);
    }
    rows.append(row);
  }
  content.append(rows, element("h3", "Rimborsi per categoria"));
  for (const [label, cents] of categories) content.append(element("p", label + " · € " + pdf.money(cents)));
  content.append(element("p", "Totale rimborsabile · € " + pdf.money(total.reimbursable)),
    element("p", "Totale non rimborsabile · € " + pdf.money(total.total - total.reimbursable)),
    element("p", "Totale spese · € " + pdf.money(total.total)));
  const actions = element("div", "", "button-row");
  for (const doc of documents) {
    const label = { tour: "Scarica PDF aziendale", refunds: "Scarica PDF rimborsi", personal: "Scarica PDF rimborsi personali",
      day: "Scarica ultima giornata", preview: "Scarica PDF giornaliero provvisorio" }[doc.kind];
    if (!label) continue;
    const choices = pdfActions(doc, doc.state ? null : summary);
    choices[0].textContent = label;
    actions.append(...choices);
  }
  if (!documents.some(doc => ["personal", "refunds"].includes(doc.kind))) {
    const personal = button("Scarica PDF rimborsi personali", async () => {
      personal.disabled = true;
      try {
        const report = dayRecords.length && dayRecords.length === days.length ? tours.report(dayRecords) : null;
        const document = await tourPdf.personalRefunds(report || summary, provisional, report?.days);
        await ensureSavedBeforeUse({ kind: "personal", summary, blob: document });
        downloadPdf({ blob: document, kind: "personal", summary });
      } catch (error) {
        show("error", error.message || "Impossibile creare il PDF dei rimborsi personali.");
      } finally {
        personal.disabled = false;
      }
    });
    actions.append(personal);
  }
  content.append(actions);
  showDetails(provisional ? "Riepilogo del tour in corso" : "Tour concluso", content);
}

async function regenerateDay(record) {
  if (locked) return;
  setLocked(true);
  try {
    await pending;
    const updated = { ...record, blob: await dailyPdf.create(record.state), savedAt: Date.now() };
    if (record.open || record.id === draft.id) {
      // Giornata ancora aperta: salvo l'anteprima in archivio, senza chiuderla.
      await ensureSavedBeforeUse(updated);
    } else {
      await persist(draft, savedDraft, [updated], null, true);
      await ensureSavedBeforeUse(updated);
      queueDriveRecord(updated);
    }
    downloadPdf(updated);
    await renderArchive();
    show("ok", "PDF della giornata rifatto, salvato in archivio e scaricamento avviato ✓");
  } catch (error) {
    show("error", "Non sono riuscito a rifare il PDF. " + error.message);
  } finally {
    setLocked(false);
  }
}

const draftVersion = state => state.id + ":" + state.revision;
const previewId = state => "anteprima-" + state.id;

async function archivePreview(state, archived) {
  const id = previewId(state);
  const existing = archived.find(record => record.id === id);
  if (existing?.previewRevision === draftVersion(state)) return existing;
  const preview = {
    id, kind: "preview", state, previewRevision: draftVersion(state), name: pdfName("day", { state }),
    blob: await dailyPdf.create(state, true), savedAt: Date.now()
  };
  await persist(state, savedDraft, [preview], null, true);
  queueDriveRecord(preview);
  return preview;
}

async function prepareRolloverReport() {
  if (locked || !draft.tourId || !draft.dayStarted || !isValidDate(draft.fields.day) || draft.fields.day >= today()) return;
  setLocked(true);
  try {
    await pending;
    await archivePreview(draft, await read("archive"));
    await renderArchive();
  } catch (error) {
    show("error", "PDF automatico non archiviato. " + error.message);
  } finally {
    setLocked(false);
  }
}

async function closeOrPreview(mode) {
  if (locked) return;
  if (draft.rewrite) { show("error", "Stai correggendo una giornata: tocca «Salva giornata corretta» in fondo."); return; }
  const end = mode === "end";
  const nextDay = mode === "next";
  const provisional = mode === "tour";
  const closing = end || nextDay;
  try {
    const untouched = (end || provisional) && draft.prepared && !draft.dayStarted && !draft.cancelled;
    if (!draft.tourId) throw new Error("Premi Inizia tour per avviare il servizio.");
    if (!untouched) validate(closing);
    setLocked(true);
    if (closing) {
      const agree = await confirmAction(end ? "Fine tour" : "Giorno successivo",
        draft.cancelled
          ? "La giornata annullata del " + longDate(draft.fields.day) + " verrà salvata in archivio con la scritta ANNULLATA, senza conteggi. Vuoi continuare?"
          : end ? "Vuoi concludere il tour e salvare i PDF nell’archivio?"
          : "La giornata e il PDF saranno archiviati. Tratta e chilometri di arrivo verranno proposti per domani.");
      if (!agree) return;
    }
    await pending;
    const state = draft;
    const archive = await read("archive");
    const days = tours.daysOf(archive, state.tourId);
    if ((end || provisional) && days.length < state.tour.length) {
      throw new Error("Mancano alcune giornate del tour. Ripristina il backup che contiene tutti i dati.");
    }
    if (archive.some(entry => entry.kind === "tour" && entry.tourId === state.tourId)) {
      throw new Error("Questo tour risulta già concluso.");
    }
    if (closing && !untouched && days.some(day => day.state.fields.day === state.fields.day)) {
      throw new Error("Questa data è già archiviata nel tour. Controlla la data della giornata corrente.");
    }
    if (mode === "preview") {
      const document = await archivePreview(state, archive);
      await renderArchive();
      downloadPdf({ ...document, kind: "day" });
      show("ok", "PDF giornaliero salvato nell’archivio.");
      return;
    }
    if (closing && !untouched && days.at(-1)?.state.fields.day > state.fields.day) {
      throw new Error("La giornata è precedente all’ultima archiviata. Controlla la data.");
    }
    if (closing) show("ok", "Salvataggio della giornata e preparazione dei PDF…");
    const day = untouched ? null : {
      id: state.id, kind: "day", state, name: pdfName("day", { state }), savedAt: Date.now(),
      blob: await dailyPdf.create(state, provisional), open: provisional
    };
    if (nextDay) {
      const next = followingDay(state, tours.totalForDay(state));
      await persist(next, savedDraft, [day], previewId(state));
      adopt(next);
      queueDriveRecord(day);
      await renderArchive();
      show("ok", state.cancelled
        ? "Giornata annullata salvata in archivio ✓ Puoi compilare quella successiva."
        : "Giornata salvata in archivio ✓ Puoi compilare quella successiva.");
      return;
    }
    const report = tours.report(day
      ? [...days.filter(record => record.state.fields.day !== state.fields.day), day] : days);
    if (!report.days.length) throw new Error("Compila la prima giornata.");
    const summary = tourSummary(state.tourId, report);
    const company = {
      id: "tour-" + state.tourId, kind: "tour", tourId: state.tourId, summary,
      name: pdfName("tour", { summary }), blob: await tourPdf.generate(report), savedAt: Date.now()
    };
    const personal = {
      id: "personale-" + state.tourId, kind: "personal", tourId: state.tourId, summary,
      name: pdfName("personal", { summary }), blob: await tourPdf.personalRefunds(report, provisional, report.days),
      savedAt: Date.now()
    };
    const documents = [company, personal, ...(day ? [day] : [])];
    if (provisional) {
      showTourSummary(summary, documents, true, report.days);
      return;
    }
    const next = { ...newDraft(state.fields), lastTourId: state.tourId };
    await persist(next, savedDraft, documents, previewId(state));
    adopt(next);
    for (const doc of documents) queueDriveRecord(doc, documents);
    queueDriveBackup();
    await renderArchive();
    show("ok", "Tour finito ✓ I documenti sono salvati nell’archivio.");
    showTourSummary(summary, documents, false, report.days);
    void checkStorage();
  } catch (error) {
    show("error", error.message || "Operazione interrotta. Verifica la bozza e riprova.");
  } finally {
    setLocked(false);
  }
}

async function startTour() {
  if (locked || draft.tourId) return;
  setLocked(true);
  try {
    if (!await confirmAction("Inizia tour", "Vuoi aprire il servizio con i dati già inseriti?")) return;
    await pending;
    const next = { ...draft, tourId: crypto.randomUUID(), revision: draft.revision + 1 };
    await persist(next, savedDraft);
    adopt(next);
    show("ok", "Tour iniziato.");
    void checkStorage(true);
  } catch (error) {
    show("error", "Tour non avviato. " + error.message);
  } finally {
    setLocked(false);
  }
}

function vehicleChangeDialog(leg, betweenDays) {
  const dialog = byId("vehicle-dialog");
  const inputs = {};
  const fields = byId("vehicle-dialog-fields");
  fields.replaceChildren();
  for (const [key, label, type, value] of [
    ["end", "Km finali del mezzo sostituito", "number", betweenDays ? leg.kmStart : leg.kmEnd],
    ["bus", "Numero del nuovo mezzo", "text", ""],
    ["plate", "Targa del nuovo mezzo", "text", ""],
    ["start", "Km iniziali del nuovo mezzo", "number", ""],
    ["place", "Luogo del cambio (facoltativo)", "text", ""]
  ]) {
    const entry = field(label, type, value, key === "place");
    entry.input.required = key !== "place";
    inputs[key] = entry.input;
    onFieldInput(entry.input, () => inputs.plate.setCustomValidity(""));
    fields.append(entry.label);
  }
  inputs.end.min = leg.kmStart;
  inputs.end.readOnly = betweenDays;
  const label = tours.vehicleLabel(leg);
  byId("vehicle-dialog-context").textContent = betweenDays
    ? "Mezzo " + label + " · I km finali sono quelli già registrati nella giornata precedente."
    : "Mezzo " + label + " · Tratta iniziata a " + Number(leg.kmStart).toLocaleString("it-IT") + " km.";
  dialog.returnValue = "cancel";
  return new Promise(resolve => {
    const dialogForm = dialog.querySelector("form");
    const validateChange = event => {
      if (event.submitter?.value !== "confirm") return;
      const bus = upper(inputs.bus.value.trim());
      const plate = upper(inputs.plate.value.trim());
      if (!bus || !plate || bus === leg.bus && plate === leg.plate) {
        event.preventDefault();
        inputs.plate.setCustomValidity("Inserisci un numero e una targa di un mezzo diverso da quello in uso.");
        inputs.plate.reportValidity();
      }
    };
    dialogForm.addEventListener("submit", validateChange);
    dialog.addEventListener("close", () => {
      dialogForm.removeEventListener("submit", validateChange);
      resolve(dialog.returnValue === "confirm" ? Object.fromEntries(
        Object.entries(inputs).map(([key, input]) => [key, input.value.trim()])) : null);
    }, { once: true });
    dialog.showModal();
  });
}

async function changeVehicle() {
  if (locked || !draft.tourId) return;
  setLocked(true);
  try {
    await pending;
    const leg = tours.currentLeg(draft);
    if (!tours.vehicleLabel(leg) || leg.kmStart === "") {
      throw new Error("Completa mezzo e chilometraggio iniziale della tratta prima di registrare il cambio.");
    }
    const betweenDays = draft.prepared && !draft.dayStarted && !draft.vehicleChange;
    const change = await vehicleChangeDialog(leg, betweenDays);
    if (!change) return;
    if (![leg.kmStart, change.end, change.start].every(validOdometer) || Number(change.end) < Number(leg.kmStart)) {
      throw new Error("Controlla i contachilometri. Il finale del mezzo sostituito deve essere almeno pari al suo iniziale.");
    }
    const next = { ...draft, revision: draft.revision + 1,
      fields: { ...draft.fields, bus: upper(change.bus), plate: upper(change.plate), kmStart: change.start, kmEnd: "" }
    };
    if (!betweenDays) {
      next.vehicleSegments = [...(draft.vehicleSegments || []), { ...leg, kmEnd: change.end, destination: upper(change.place) }];
      next.fields.departure = upper(change.place);
      next.recordedPlaces = { ...draft.recordedPlaces, departure: Boolean(change.place) };
      next.dayStarted = true;
    } else {
      next.vehicleChange = { bus: leg.bus, plate: leg.plate, kmEnd: change.end, place: upper(change.place) };
      if (change.place) {
        next.fields.departure = upper(change.place);
        next.recordedPlaces = { ...draft.recordedPlaces, departure: true };
      }
    }
    await persist(next, savedDraft);
    adopt(next);
    show("ok", "Cambio mezzo registrato. Il tour continua con il nuovo autobus.");
  } catch (error) {
    show("error", error.message);
  } finally {
    setLocked(false);
  }
}

function suggestedFields(extracted) {
  const { fields, program } = extracted;
  const { day } = draft.fields;
  const keepDay = program.some(row => row.day === day) ||
    (fields.fromDate && fields.toDate && day >= fields.fromDate && day <= fields.toDate);
  const suggestedDay = keepDay ? day : fields.fromDate || program[0]?.day;
  return {
    ...fields, ...(suggestedDay ? { day: suggestedDay } : {}),
    ...(pdf.itineraryOn(program, suggestedDay) ? { itinerary: pdf.itineraryOn(program, suggestedDay) } : {})
  };
}

async function importSource(event) {
  const input = event.currentTarget;
  const file = input.files[0];
  if (!file || locked) return;
  setLocked(true);
  try {
    await pending;
    const bytes = await file.arrayBuffer();
    const document = await window.PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
    if (!document.getPageCount()) throw new Error("Il PDF non contiene pagine.");
    const source = new Blob([bytes], { type: "application/pdf" });
    savedFileBytes.set(source, Promise.resolve(bytes));
    let extracted, sourceUnrecognized = false;
    try {
      extracted = serviceFields.read(await pdf.openModel(bytes));
    } catch (error) {
      console.info("Importazione senza compilazione automatica", error.message);
      extracted = { fields: {}, program: [] };
      sourceUnrecognized = true;
    }
    const suggested = suggestedFields(extracted);
    for (const key of [...placeFields, "communication"]) delete suggested[key];
    const previous = { ...draft.sourceFields, itinerary: pdf.itineraryOn(draft.sourceProgram, draft.fields.day) };
    for (const key of [...placeFields, "communication"]) delete previous[key];
    if (draft.vehicleSegments?.length || draft.tour.length) {
      for (const key of ["day", "bus", "plate", "kmStart", "kmEnd", ...placeFields]) {
        delete suggested[key];
        delete previous[key];
      }
    }
    const conflicts = Object.keys(suggested).filter(key => draft.fields[key] &&
      draft.fields[key] !== suggested[key] && draft.fields[key] !== previous[key] &&
      (key !== "day" || draft.dayEdited || draft.tour.length));
    const replace = !conflicts.length || await confirmAction(
      "Dati già compilati",
      "Il PDF contiene valori diversi da quelli della bozza. Scegli quali usare per questi campi. Gli altri campi del PDF saranno compilati automaticamente.",
      "Usa i dati del PDF", "Mantieni i miei dati"
    );
    const fields = { ...draft.fields };
    if (!sourceUnrecognized) for (const [key, value] of Object.entries(previous)) {
      if (value && fields[key] === value && !Object.hasOwn(suggested, key)) fields[key] = "";
    }
    for (const [key, value] of Object.entries(suggested)) {
      if (replace || !conflicts.includes(key)) fields[key] = value;
    }
    if (!sourceUnrecognized && (!suggested.itinerary || fields.day !== suggested.day)) {
      const currentItinerary = pdf.itineraryOn(extracted.program, fields.day);
      if (fields.itinerary === suggested.itinerary || !fields.itinerary) fields.itinerary = currentItinerary;
    }
    const recordedPlaces = { ...draft.recordedPlaces };
    for (const key of placeFields) {
      if (fields[key] !== draft.fields[key]) recordedPlaces[key] = false;
    }
    const next = {
      ...draft, fields, source, sourceName: file.name,
      sourceFields: sourceUnrecognized ? draft.sourceFields : extracted.fields,
      sourceProgram: sourceUnrecognized ? draft.sourceProgram : extracted.program, recordedPlaces, sourceUnrecognized,
      ...(draft.source ? { sourceHistory: [...(draft.sourceHistory || []), { name: draft.sourceName, file: draft.source }] } : {}),
      dayStarted: !draft.prepared || draft.dayStarted, revision: draft.revision + 1
    };
    normalizeDraftText(next);
    await persist(next, savedDraft);
    adopt(next);
    queueDrive({ kind: "source", recordId: next.id, name: next.sourceName,
      referenceDate: sourceDriveReferenceDate(next),
      dedupKey: "source:" + next.sourceName + ":" + next.source.size });
    const count = Object.keys(suggested).length - (replace ? 0 : conflicts.length);
    show(sourceUnrecognized ? "error" : "ok", sourceUnrecognized
      ? "Originale conservato. Compilazione automatica non disponibile per questo PDF."
      : count ? "PDF caricato. " + count + " campi compilati automaticamente." :
        "PDF caricato. Compila i campi necessari.");
  } catch (error) {
    show("error", "PDF non caricato. " + error.message);
  } finally {
    input.value = "";
    setLocked(false);
  }
}

async function checkStorage(requestPersistence = false) {
  try {
    if (requestPersistence && navigator.storage?.persist) await navigator.storage.persist();
    const estimate = await navigator.storage?.estimate?.();
    if (estimate?.quota && estimate.usage >= estimate.quota * 0.8) {
      byId("storage-status").textContent = "Spazio del browser quasi esaurito. Esporta un backup.";
    }
    return estimate;
  } catch (error) {
    console.info("Stima dello spazio non disponibile", error.message);
  }
}

async function importReceipts(event) {
  const input = event.currentTarget;
  const files = [...input.files];
  if (locked || !files.length) return;
  setLocked(true);
  try {
    await pending;
    const estimate = await checkStorage(true);
    if (estimate?.quota && files.reduce((size, file) => size + file.size, 0) > estimate.quota - estimate.usage) {
      throw new Error("Spazio insufficiente per gli originali. Esporta un backup.");
    }
    const receipts = [...draft.receipts];
    const originals = [...(draft.receiptOriginals || receipts.map(() => null))];
    let failures = 0;
    for (const file of files) {
      try {
        receipts.push(await compressImage(file));
        originals.push(file.slice(0, file.size, file.type || "application/octet-stream"));
      } catch (error) {
        console.warn("Ricevuta illeggibile", error.message);
        failures += 1;
      }
    }
    if (failures === files.length) throw new Error("Le immagini non si aprono. Riprova con JPEG o PNG.");
    const next = { ...draft, receipts, receiptOriginals: originals, dayStarted: true, revision: draft.revision + 1 };
    await persist(next, savedDraft);
    adopt(next);
    show(failures ? "error" : "ok", failures ? "Salvate le immagini leggibili. Riprova le altre come JPEG o PNG." :
      "Ricevute e originali salvati su questo dispositivo.");
    void checkStorage();
  } catch (error) {
    show("error", "Ricevute non aggiunte. " + error.message);
  } finally {
    input.value = "";
    setLocked(false);
  }
}

function encodeBlob(blob) {
  if (!blob) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function decodeBlob(value, type) {
  const prefix = "data:" + type + ";base64,";
  if (typeof value !== "string" || !value.startsWith(prefix)) throw new Error("Allegato del backup non valido.");
  const bytes = Uint8Array.from(atob(value.slice(prefix.length)), char => char.charCodeAt(0));
  if (!bytes.length) throw new Error("Allegato del backup vuoto.");
  return new Blob([bytes], { type });
}

async function encodeState(state) {
  if (!state) return null;
  return {
    ...state, source: await encodeBlob(state.source?.slice(0, state.source.size, "application/pdf")),
    receipts: await Promise.all(state.receipts.map(encodeBlob)),
    ...(state.sourceHistory ? { sourceHistory: await Promise.all(state.sourceHistory.map(async item => ({
      name: item.name, file: await encodeBlob(item.file)
    }))) } : {}),
    ...(state.receiptOriginals ? { receiptOriginals: await Promise.all(state.receiptOriginals.map(encodeBlob)) } : {})
  };
}

const previousArchiveFormat = "fogli-viaggio-pdf-backup-1";
const archiveFormat = "fogli-viaggio-pdf-backup-2";
const segmentArchiveFormat = "fogli-viaggio-pdf-backup-3";
const fullArchiveFormat = "fogli-viaggio-pdf-backup-4";

async function backupChecksum(payload) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

const validNumber = value => typeof value === "string" && (value === "" || Number.isFinite(Number(value)));
const validOdometer = value => typeof value === "string" && value.trim() !== "" &&
  Number.isSafeInteger(Number(value)) && Number(value) >= 0;
const validId = value => typeof value === "string" && /^[a-zA-Z0-9-]{1,150}$/.test(value);
const optionalId = value => value === undefined || value === null || validId(value);

function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().startsWith(value);
}

function validateBackupSummary(summary, tourId) {
  if (!summary || summary.tourId !== tourId || !isValidDate(summary.from) || !isValidDate(summary.to) ||
    summary.from > summary.to ||
    ![summary.total?.total, summary.total?.reimbursable, summary.km].every(Number.isFinite) ||
    !Array.isArray(summary.categories) || summary.categories.some(row => !Array.isArray(row) ||
      typeof row[0] !== "string" || !Number.isSafeInteger(row[1])) ||
    !Array.isArray(summary.days) || summary.days.some(day => !isValidDate(day?.day) ||
      (day.km !== null && !Number.isFinite(day.km)) || !Number.isSafeInteger(day.cents) ||
      (day.cancelled !== undefined && typeof day.cancelled !== "boolean")) ||
    (summary.references !== undefined && (!Array.isArray(summary.references) ||
      summary.references.some(value => typeof value !== "string"))) ||
    !["services", "codes", "clients", "drivers", "vehicles"].every(key => Array.isArray(summary[key]) &&
      summary[key].every(value => typeof value === "string"))) {
    throw new Error("Uno dei riepiloghi del tour non è valido.");
  }
  return summary;
}

async function verifyStoredFiles(state) {
  if (!state) return;
  for (const source of [state.source, ...(state.sourceHistory || []).map(item => item.file)].filter(Boolean)) {
    const original = await window.PDFLib.PDFDocument.load(await fileBytes(source), { updateMetadata: false });
    if (!original.getPageCount()) throw new Error("Un originale nel backup è vuoto.");
  }
  for (const receipt of state.receipts) {
    const bytes = new Uint8Array(await fileBytes(receipt));
    if (bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) {
      throw new Error("Una foto nel backup risulta danneggiata.");
    }
  }
}

function decodeState(state) {
  if (!state || !validId(state.id) || !optionalId(state.tourId) || !optionalId(state.lastTourId) ||
      typeof state.fields !== "object" || state.fields === null ||
      !["expenses", "fuel", "receipts", "tour"].every(key => Array.isArray(state[key]))) {
    throw new Error("Dati della bozza non validi.");
  }
  const fields = newDraft().fields;
  for (const key of Object.keys(fields)) {
    if (key === "advanceDescription" && state.fields[key] === undefined) continue;
    if (typeof state.fields[key] !== typeof fields[key]) throw new Error("Campo mancante o non valido nel backup.");
    fields[key] = state.fields[key];
  }
  if (!isValidDate(fields.day)) {
    throw new Error("Data della giornata non valida nel backup.");
  }
  const segments = state.vehicleSegments;
  if (segments !== undefined && (!Array.isArray(segments) || segments.some(leg =>
    !leg || !["bus", "plate", ...placeFields].every(key => typeof leg[key] === "string") ||
    !tours.vehicleLabel(leg).trim() || !validOdometer(leg.kmStart) || !validOdometer(leg.kmEnd) ||
    Number(leg.kmEnd) < Number(leg.kmStart)))) {
    throw new Error("Una tratta con cambio mezzo non è valida nel backup.");
  }
  const change = state.vehicleChange;
  if (change !== undefined && (!change || !["bus", "plate", "place"].every(key => typeof change[key] === "string") ||
      !validOdometer(change.kmEnd))) throw new Error("Cambio tra giornate non valido nel backup.");
  const places = state.recordedPlaces;
  if (places !== undefined && (!places || typeof places !== "object" || Array.isArray(places) ||
    Object.entries(places).some(([key, value]) => !placeFields.includes(key) || typeof value !== "boolean"))) {
    throw new Error("I dati di partenza e arrivo del backup non sono validi.");
  }
  const validPayment = entry => entry && paymentChoices.some(([key]) => entry.payment === key) &&
    typeof entry.reimbursable === "boolean";
  if (state.expenses.some(entry => !validPayment(entry) || !Object.hasOwn(pdf.expenseKinds, entry.kind) ||
      !validNumber(entry.amount) || typeof entry.description !== "string") ||
      state.fuel.some(entry => !validPayment(entry) || !["GASOLIO", "ADBLUE"].includes(entry.kind) ||
        !validNumber(entry.liters) || !validNumber(entry.price) ||
        !["card", "cardName"].every(key => typeof entry[key] === "string")) ||
      state.tour.some(day => !day || !Number.isFinite(day.km) || !Number.isSafeInteger(day.cents))) {
    throw new Error("Spese, rifornimenti o tappe non validi nel backup.");
  }
  if (state.cancelled !== undefined && typeof state.cancelled !== "boolean") {
    throw new Error("Stato della giornata non valido nel backup.");
  }
  const rewrite = state.rewrite;
  if (rewrite !== undefined && rewrite !== null &&
      (!rewrite || typeof rewrite !== "object" || !validId(rewrite.recordId) ||
       !optionalId(rewrite.tourId) || !isValidDate(rewrite.originalDay) ||
       !optionalId(rewrite.returnRecordId))) {
    throw new Error("Correzione in corso non valida nel backup.");
  }
  if (state.receiptOriginals !== undefined && (!Array.isArray(state.receiptOriginals) ||
      state.receiptOriginals.length !== state.receipts.length)) throw new Error("Originali delle ricevute non validi.");
  const originals = state.receiptOriginals?.map(value => {
    if (value === null) return null;
    const type = typeof value === "string" && value.match(/^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,/i)?.[1];
    if (!type) throw new Error("Originale della ricevuta non valido.");
    return decodeBlob(value, type);
  });
  const history = state.sourceHistory;
  if (history !== undefined && (!Array.isArray(history) || history.some(item => typeof item?.name !== "string"))) {
    throw new Error("Elenco dei PDF originali non valido nel backup.");
  }
  const decoded = {
    ...state, fields,
    ...(history ? { sourceHistory: history.map(item => ({ name: item.name, file: decodeBlob(item.file, "application/pdf") })) } : {}),
    source: state.source ? decodeBlob(state.source, "application/pdf") : null,
    sourceName: typeof state.sourceName === "string" ? state.sourceName : "",
    sourceFields: Object.fromEntries(Object.entries(state.sourceFields || {})
      .filter(([key, value]) => Object.hasOwn(fields, key) && typeof value === "string")),
    sourceProgram: Array.isArray(state.sourceProgram) ? state.sourceProgram.filter(row =>
      typeof row?.day === "string" && typeof row.text === "string") : [],
    dayEdited: state.dayEdited === true,
    prepared: state.prepared === true,
    dayStarted: state.dayStarted === true,
    cancelled: state.cancelled === true,
    ...(rewrite ? { rewrite: { recordId: rewrite.recordId, tourId: rewrite.tourId || null,
      originalDay: rewrite.originalDay, returnRecordId: rewrite.returnRecordId || null } } : {}),
    receipts: state.receipts.map(receipt => decodeBlob(receipt, "image/jpeg")),
    ...(originals ? { receiptOriginals: originals } : {})
  };
  normalizeDraftText(decoded);
  return decoded;
}

async function exportBackup() {
  if (locked) return;
  setLocked(true);
  try {
    // Include the live form even if a draft write failed for lack of browser storage.
    await pending.catch(error => console.warn("Backup della bozza presente nel modulo", error.message));
    const backup = await buildBackup();
    download(backup.blob, backup.name);
    queueDriveBackup();
    show("ok", "Copia completa scaricata. Conservala in un posto sicuro.");
  } catch (error) {
    show("error", "Backup non creato. " + error.message);
  } finally {
    setLocked(false);
  }
}

async function importBackup(event) {
  const input = event.currentTarget;
  const file = input.files[0];
  if (!file || locked) return;
  setLocked(true);
  try {
    const data = JSON.parse(await file.text());
    let payload;
    if ([archiveFormat, segmentArchiveFormat, fullArchiveFormat].includes(data?.format) && data.payload) {
      payload = data.payload;
      if (await backupChecksum(payload) !== data.checksum) throw new Error("Il backup risulta modificato o danneggiato.");
    } else if (data?.format === previousArchiveFormat) {
      payload = data;
    }
    if (!Array.isArray(payload?.archive)) throw new Error("Scegli un backup creato da Fogli di viaggio.");
    const backupDraft = decodeState(payload.draft);
    await verifyStoredFiles(backupDraft);
    const archive = [];
    const ids = new Set();
    for (const record of payload.archive) {
      if (!validId(record?.id) || ids.has(record.id) || typeof record.name !== "string" ||
          !Number.isFinite(record.savedAt) || (!record.blob && !record.state) ||
          (record.kind && !["day", "draft", "tour", "refunds", "personal", "preview"].includes(record.kind)) || !optionalId(record.tourId)) {
        throw new Error("L’archivio nel backup non è valido.");
      }
      if ((record.kind === "tour" || record.kind === "refunds" || record.kind === "personal") && (!record.blob || !record.tourId)) {
        throw new Error("Mancano i documenti associati a un tour.");
      }
      ids.add(record.id);
      const blob = record.blob ? decodeBlob(record.blob, "application/pdf") : null;
      const state = record.state ? decodeState(record.state) : null;
      await verifyStoredFiles(state);
      if (blob) {
        const document = await window.PDFLib.PDFDocument.load(await fileBytes(blob));
        if (!document.getPageCount()) throw new Error("Uno dei PDF nel backup è vuoto.");
      }
      archive.push({
        id: record.id, kind: record.kind, tourId: record.tourId,
        ...(typeof record.previewRevision === "string" ? { previewRevision: record.previewRevision } : {}),
        name: record.name, savedAt: record.savedAt, blob, state,
        summary: record.kind === "tour" ? validateBackupSummary(record.summary, record.tourId) : undefined
      });
    }
    const migrated = tours.migrate(backupDraft, archive, hasDraftWork);
    let next = { ...migrated.draft };
    const proceed = await confirmAction("Ripristina backup",
      "La bozza del backup sarà aperta nel modulo. L’archivio esistente e la bozza attuale verranno conservati.");
    if (!proceed) return;
    await pending;
    const existing = await read("archive");
    const identity = encoded => {
      const { revision, ...rest } = encoded;
      return JSON.stringify(rest);
    };
    const identical = identity(await encodeState(next)) === identity(await encodeState(draft));
    const documents = [...migrated.archive, ...(identical ? [] : recoveryRecord(draft))];
    if (next.id === draft.id) next.revision = draft.revision + 1;
    else next.revision = (Number.isSafeInteger(next.revision) && next.revision >= 0 ? next.revision : 0) + 1;
    const closed = [...existing, ...documents].some(record => record.kind === "tour" && record.tourId === next.tourId);
    if (closed) {
      documents.push(...recoveryRecord(next));
      next = { ...newDraft(next.fields), lastTourId: next.tourId };
    }
    await persist(next, savedDraft, documents);
    adopt(next);
    const position = payload.position;
    if (!closed && position?.id === backupDraft.id && Number.isFinite(position.y) && Number.isFinite(position.offset)) {
      latestPosition = { ...position, id: next.id };
      savePosition();
      restorePosition();
    }
    await renderArchive();
    show("ok", "Backup ripristinato.");
  } catch (error) {
    show("error", "Backup non ripristinato. " + error.message);
  } finally {
    input.value = "";
    setLocked(false);
  }
}

function rememberPosition() {
  if (!trackPosition || document.visibilityState === "hidden") return;
  const y = Math.max(0, window.scrollY);
  const section = resumeSections.findLast(node => node.getBoundingClientRect().top <= 0);
  latestPosition = {
    id: draft.id, y, section: section?.dataset.resumeSection,
    offset: section ? -section.getBoundingClientRect().top : 0
  };
}

function savePosition() {
  if (latestPosition?.id !== draft?.id) return;
  try {
    localStorage.setItem(positionKey, JSON.stringify(latestPosition));
  } catch {
    // Scroll restoration is optional when the browser blocks local preferences.
  }
}

function restorePosition() {
  try {
    const position = JSON.parse(localStorage.getItem(positionKey));
    if (position?.id !== draft.id || !Number.isFinite(position.y)) return;
    const section = resumeSections.find(node => node.dataset.resumeSection === position.section);
    const top = section && Number.isFinite(position.offset)
      ? window.scrollY + section.getBoundingClientRect().top + position.offset : position.y;
    window.scrollTo(0, Math.max(0, top));
  } catch {
    // A missing or invalid preference should never prevent opening the draft.
  }
}

function followPosition() {
  restorePosition();
  trackPosition = true;
  rememberPosition();
  window.addEventListener("scroll", () => {
    rememberPosition();
    if (positionFrame !== undefined) return;
    positionFrame = requestAnimationFrame(() => {
      positionFrame = undefined;
      savePosition();
    });
  }, { passive: true });
  window.addEventListener("pagehide", savePosition);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") savePosition();
  });
}

function installInfo() {
  return window.InstallazioneApp.detectPlatform({
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
    standalone: window.matchMedia("(display-mode: standalone)").matches || navigator.standalone,
    hasInstallPrompt: Boolean(installPrompt)
  });
}

function showInstallSteps() {
  const info = installInfo();
  const content = element("div");
  const steps = element("ol", "", "install-steps");
  for (const step of info.steps) steps.append(element("li", step));
  content.append(steps);
  if (info.canPrompt) {
    const install = button("Installa adesso", async () => { await installApp(); });
    install.className = "primary big-button";
    content.append(install);
  }
  showDetails(info.title, content);
}

async function installApp() {
  if (installPrompt) {
    const prompt = installPrompt;
    installPrompt = null;
    await prompt.prompt();
    if ((await prompt.userChoice).outcome !== "accepted") { setupInstallBanner(); return; }
    try { await navigator.storage?.persist?.(); }
    catch (error) { console.warn("Protezione archivio non disponibile", error); }
    byId("install-banner").hidden = true;
    return;
  }
  showInstallSteps();
}

const installDismissedKey = officialScope ? "app-spese-viaggio-install-chiuso" : "app-test-install-chiuso";

function setupInstallBanner() {
  const banner = byId("install-banner");
  const info = installInfo();
  let dismissedAt = 0;
  try { dismissedAt = Number(localStorage.getItem(installDismissedKey)) || 0; } catch { dismissedAt = 0; }
  const recentlyDismissed = Date.now() - dismissedAt < 14 * 24 * 60 * 60 * 1000;
  banner.hidden = info.platform === "installata" || recentlyDismissed;
  if (banner.hidden) return;
  byId("install-banner-title").textContent = info.title;
  byId("install-banner-text").textContent = info.canPrompt
    ? "Tocca Installa: avrai l’icona sulla schermata Home e l’app funzionerà anche senza internet."
    : "Metti l’icona sulla schermata Home: aprirai l’app con un tocco, anche senza internet. Ti guido io, passo passo.";
  byId("install-banner-button").textContent = info.canPrompt ? "Installa adesso" : "Mostrami come fare";
}

function updateStatus(message, error = false) {
  const status = byId("update-status");
  status.textContent = message;
  status.classList.toggle("error", error);
}

function showWaitingUpdate(worker) {
  const notice = byId("update-notice");
  if (!notice.hidden || !worker || worker === dismissedUpdate || !navigator.serviceWorker.controller) return;
  notice.hidden = false;
  byId("update-notice-text").textContent = "È disponibile un aggiornamento.";
}

function watchAppUpdate(worker) {
  if (!worker) return;
  function reportState() {
    if (worker.state === "installed") showWaitingUpdate(worker);
    if (worker.state === "redundant" && !updateRegistration.waiting && navigator.serviceWorker.controller) {
      updateStatus("Aggiornamento non scaricato. La versione in uso resta disponibile.", true);
    }
  }
  worker.addEventListener("statechange", reportState);
  reportState();
}

async function checkAppUpdate(manual = false) {
  const button = byId("update-check");
  if (!updateRegistration) {
    if (manual) updateStatus("Verifica aggiornamenti non disponibile. Riapri l’app quando sei online.", true);
    return;
  }
  if (manual) {
    dismissedUpdate = undefined;
    button.disabled = true;
    updateStatus("Verifica degli aggiornamenti…");
  }
  try {
    if (!updateRegistration.waiting) {
      if (!navigator.onLine) throw new Error("Sei offline. Riprova quando torna Internet.");
      updateCheck ||= updateRegistration.update().finally(() => { updateCheck = undefined; });
      await updateCheck;
    }
    const waiting = updateRegistration.waiting;
    if (waiting) {
      showWaitingUpdate(waiting);
      if (manual) updateStatus("È disponibile un aggiornamento.");
    } else if (manual) {
      updateStatus(updateRegistration.installing ? "Download dell’aggiornamento in corso…" :
        "La versione in uso è aggiornata.");
    }
  } catch (error) {
    if (manual) updateStatus(error.message === "Sei offline. Riprova quando torna Internet." ? error.message :
      "Verifica non riuscita. La versione in uso resta disponibile.", true);
    else console.info("Controllo aggiornamenti non riuscito", error.message);
  } finally {
    if (manual) button.disabled = false;
  }
}

async function applyAppUpdate() {
  const text = byId("update-notice-text");
  if (locked || !storageReady || updateRequested) {
    text.textContent = "Completa l’operazione in corso, poi riprova.";
    return;
  }
  const waiting = updateRegistration?.waiting;
  if (!waiting) {
    text.textContent = "L’aggiornamento non è più in attesa. Verifica di nuovo dalle impostazioni.";
    return;
  }
  const now = byId("update-now");
  const later = byId("update-later");
  setLocked(true);
  now.disabled = later.disabled = true;
  text.textContent = "Verifica del salvataggio della giornata…";
  const release = message => {
    updateRequested = false;
    text.textContent = message;
    now.disabled = later.disabled = false;
    setLocked(false);
  };
  try {
    await pending;
    const saved = await read("draft", "current");
    if (unsaved || !saved || saved.id !== draft.id || saved.revision !== draft.revision) {
      throw new Error("Salvataggio della giornata non verificato. Conserva un backup e riprova.");
    }
    rememberPosition();
    savePosition();
    const channel = new MessageChannel();
    updateRequested = true;
    text.textContent = "Dati salvati. Attivazione dell’aggiornamento…";
    const timeout = setTimeout(() => {
      text.textContent = "Dati salvati. Se l’app non riparte, chiudi questa finestra e riaprila.";
      channel.port1.close();
    }, 12000);
    channel.port1.onmessage = event => {
      if (event.data?.ok) return;
      clearTimeout(timeout);
      channel.port1.close();
      release(event.data?.reason === "other-tabs"
        ? "I dati sono salvati. Chiudi le altre schede di questa app, poi riprova."
        : "L’aggiornamento non è partito. Riprova.");
    };
    try {
      waiting.postMessage({ type: "ACTIVATE_APP_UPDATE" }, [channel.port2]);
    } catch (error) {
      clearTimeout(timeout);
      channel.port1.close();
      throw error;
    }
  } catch (error) {
    release("Aggiornamento rinviato. " + error.message);
  }
}

async function registerAppUpdates() {
  if (!("serviceWorker" in navigator) || !["http:", "https:"].includes(location.protocol) || !window.isSecureContext) return;
  byId("update-check").addEventListener("click", () => void checkAppUpdate(true));
  byId("update-now").addEventListener("click", applyAppUpdate);
  byId("update-later").addEventListener("click", () => {
    dismissedUpdate = updateRegistration?.waiting;
    byId("update-notice").hidden = true;
    updateStatus("Aggiornamento rimandato. Puoi controllarlo di nuovo qui.");
  });
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (updateRequested) location.reload();
  });
  try {
    updateRegistration = await navigator.serviceWorker.register("service-worker.js", { updateViaCache: "none" });
    updateRegistration.addEventListener("updatefound", () => watchAppUpdate(updateRegistration.installing));
    watchAppUpdate(updateRegistration.installing);
    showWaitingUpdate(updateRegistration.waiting);
    window.addEventListener("pageshow", () => void checkAppUpdate());
    window.addEventListener("online", () => void checkAppUpdate());
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") void checkAppUpdate();
    });
    void checkAppUpdate();
  } catch (error) {
    console.warn("Modalità offline non attivata", error);
    updateStatus("Impossibile preparare l’uso offline. Riapri l’app quando sei online.", true);
  }
}

async function initialize() {
  setLocked(true);
  if (!officialScope) {
    byId("preview-label").hidden = false;
  }
  try {
    db = await openStorage();
    await checkReceiptStorage();
    draft = await read("draft", "current");
    if (draft) draft = await detachDraftReceipts(draft);
    else {
      draft = newDraft();
      await persist(draft);
    }
    savedDraft = { id: draft.id, revision: draft.revision };
    const archived = await read("archive");
    const migrated = tours.migrate(draft, archived, hasDraftWork);
    const changed = migrated.archive.filter((record, index) => record !== archived[index]);
    if (migrated.draft !== draft || changed.length) {
      const next = { ...migrated.draft, revision: draft.revision + 1 };
      await persist(next, savedDraft, changed, null, true);
      draft = next;
      savedDraft = { id: draft.id, revision: draft.revision };
    }
    buildForm();
    const normalized = normalizeDraftText(draft);
    render();
    if (normalized) saveDraft(false);
    await renderArchive();
    void checkStorage();
    form.addEventListener("submit", event => event.preventDefault());
    byId("source").addEventListener("change", importSource);
    byId("receipts").addEventListener("change", importReceipts);
    byId("camera").addEventListener("click", openReceiptCamera);
    byId("camera-shot").addEventListener("click", () => void saveCameraReceipt(captureCameraFrame));
    byId("camera-native").addEventListener("click", () => byId("camera-file").click());
    byId("camera-file").addEventListener("change", event => {
      const input = event.currentTarget;
      const file = input.files[0];
      void saveCameraReceipt(() => captureNativeFile(file)).finally(() => { input.value = ""; });
    });
    byId("camera-file").addEventListener("cancel", () => cameraStatus("Nessuno scatto ricevuto. Puoi riprovare."));
    byId("camera-close").addEventListener("click", () => byId("camera-dialog").close());
    byId("camera-dialog").addEventListener("cancel", event => {
      if (cameraSession?.saving) event.preventDefault();
    });
    byId("camera-dialog").addEventListener("close", () => {
      cameraSession = undefined;
      stopReceiptCamera();
      setLocked(false);
    });
    window.addEventListener("pagehide", () => {
      stopReceiptCamera();
      if (cameraSession && !cameraSession.saving) byId("camera-dialog").close();
    });
    byId("start-tour").addEventListener("click", startTour);
    byId("change-vehicle").addEventListener("click", changeVehicle);
    byId("next-day").addEventListener("click", () => closeOrPreview("next"));
    byId("end-tour").addEventListener("click", () => closeOrPreview("end"));
    byId("preview").addEventListener("click", () => closeOrPreview("preview"));
    byId("tour-pdf").addEventListener("click", () => closeOrPreview("tour"));
    byId("export-backup").addEventListener("click", exportBackup);
    byId("import-backup").addEventListener("change", importBackup);
    byId("cancel-day").addEventListener("click", toggleCurrentDayCancelled);
    byId("delete-current-day").addEventListener("click", deleteCurrentDay);
    byId("save-rewrite").addEventListener("click", finishRewrite);
    byId("abort-rewrite").addEventListener("click", abortRewrite);
    byId("archive-search").addEventListener("input", () => { void renderArchive(); });
    byId("install-banner-button").addEventListener("click", installApp);
    byId("install-banner-close").addEventListener("click", () => {
      try { localStorage.setItem(installDismissedKey, String(Date.now())); } catch { /* si richiude comunque */ }
      byId("install-banner").hidden = true;
    });
    setupInstallBanner();
    setupDrive();
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") void prepareRolloverReport();
    });
    storageReady = true;
    setLocked(false);
    followPosition();
    void prepareRolloverReport();
  } catch (error) {
    show("error", "Impossibile aprire l’archivio locale. " + error.message);
  }
}

if ("scrollRestoration" in history) history.scrollRestoration = "manual";

window.addEventListener("beforeunload", event => {
  if (!unsaved) return;
  event.preventDefault();
  event.returnValue = "";
});

window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  installPrompt = event;
  if (byId("install-banner")) setupInstallBanner();
});
window.addEventListener("appinstalled", () => {
  installPrompt = null;
  byId("install-app").hidden = true;
  show("ok", "App installata.");
});
const installed = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
byId("install-app").hidden = Boolean(installed);
if (installed) byId("install-banner").hidden = true;
byId("install-app").addEventListener("click", installApp);

byId("app-version").textContent = appVersion;
void registerAppUpdates();
initialize();
