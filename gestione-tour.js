"use strict";

window.GestioneTour = (() => {
  function ordered(records) {
    return [...records].sort((a, b) =>
      a.state.fields.day.localeCompare(b.state.fields.day) || a.savedAt - b.savedAt);
  }

  const isCancelled = state => state?.cancelled === true;

  function matchesDay(record) {
    return Boolean(record.blob && record.state && (!record.kind || record.kind === "day"));
  }

  function daysOf(records, tourId) {
    return ordered(records.filter(record => matchesDay(record) && record.state.tourId === tourId));
  }

  function recordedPlace(state, key) {
    const value = state.fields[key] || "";
    const recorded = state.recordedPlaces?.[key];
    if (recorded !== undefined) return recorded ? value : "";
    const inheritedDestination = key === "departure" && state.prepared && value === state.sourceFields?.destination;
    return value === state.sourceFields?.[key] || inheritedDestination ? "" : value;
  }

  function currentLeg(state) {
    const { bus, plate, kmStart, kmEnd } = state.fields;
    return { bus, plate, kmStart, kmEnd,
      departure: recordedPlace(state, "departure"), destination: recordedPlace(state, "destination") };
  }

  function legsOf(state) {
    return [...(state.vehicleSegments || []), currentLeg(state)];
  }

  function legKilometers({ kmStart, kmEnd }) {
    if (kmStart === "" || kmEnd === "") return null;
    const from = Number(kmStart);
    const to = Number(kmEnd);
    return Number.isFinite(from) && Number.isFinite(to) && to >= from ? to - from : null;
  }

  const sumKilometers = legs => legs.reduce((sum, leg) => sum + (legKilometers(leg) ?? 0), 0);

  function kilometers(state) {
    if (isCancelled(state)) return 0;
    const legs = legsOf(state);
    return legs.some(leg => legKilometers(leg) === null) ? null : sumKilometers(legs);
  }

  function totalForDay(state, legacyRounding = false) {
    if (isCancelled(state)) return { km: 0, cents: 0 };
    return {
      km: kilometers(state),
      cents: window.FoglioPDF.expenseSummary(window.FoglioPDF.expenses(state, legacyRounding)).total
    };
  }

  function previousDate(iso) {
    const date = new Date(iso + "T00:00:00Z");
    if (!Number.isFinite(date.valueOf())) return "";
    date.setUTCDate(date.getUTCDate() - 1);
    return date.toISOString().slice(0, 10);
  }

  function extendsLegacyTour(earlier, later) {
    const prefix = earlier.state.tour || [];
    const history = later.state.tour || [];
    if (prefix.length + 1 !== history.length || earlier.state.fields.day !== previousDate(later.state.fields.day)) {
      return false;
    }
    const earlierService = earlier.state.fields.serviceNo;
    const laterService = later.state.fields.serviceNo;
    if (earlierService && laterService && earlierService !== laterService) return false;
    return [...prefix, totalForDay(earlier.state, true)].every((day, index) =>
      day.km === history[index].km && day.cents === history[index].cents);
  }

  function migrate(current, archive, hasWork) {
    // Old releases kept cumulative totals. Reattach only a uniquely matching predecessor.
    const legacy = ordered(archive.filter(record => matchesDay(record) && !record.state.tourId));
    const migrated = new Map();
    for (const original of legacy) {
      const candidates = legacy.filter(earlier => earlier.savedAt <= original.savedAt &&
        extendsLegacyTour(earlier, original));
      const previous = candidates.length === 1 ? migrated.get(candidates[0].id) : null;
      const tourId = previous?.state.tourId || "precedente-" + original.id;
      migrated.set(original.id, { ...original, kind: "day", state: { ...original.state, tourId } });
    }
    // A v1 backup can be imported again into an archive already migrated by this release.
    const days = archive.filter(matchesDay).map(record => migrated.get(record.id) || record);
    function migrateDraft(state, savedAt = Infinity) {
      if (!state || state.tourId !== undefined) return state;
      if (!hasWork(state)) return { ...state, tourId: null };
      const candidates = days.filter(earlier => earlier.savedAt <= savedAt &&
        extendsLegacyTour(earlier, { state }));
      return {
        ...state,
        tourId: candidates.length === 1 ? candidates[0].state.tourId : "precedente-" + state.id
      };
    }
    const records = archive.map(record => {
      if (migrated.has(record.id)) return migrated.get(record.id);
      if (!record.blob && record.state) {
        const state = migrateDraft(record.state, record.savedAt);
        if (state !== record.state) return { ...record, kind: "draft", state };
      }
      return record;
    });
    return { draft: migrateDraft(current), archive: records };
  }

  function report(records) {
    const pdf = window.FoglioPDF;
    const days = ordered(records).map(record => {
      const cancelled = isCancelled(record.state);
      const entries = cancelled ? [] : pdf.expenses(record.state);
      const legs = legsOf(record.state);
      return { ...record, cancelled, entries, legs, km: cancelled ? 0 : kilometers(record.state),
        total: pdf.expenseSummary(entries) };
    });
    const active = days.filter(day => !day.cancelled);
    const entries = active.flatMap(day => day.entries);
    const total = pdf.expenseSummary(entries);
    const categories = Object.entries(total.byCategory);
    const identityDays = active.length ? active : days;
    const identities = key => [...new Set(identityDays.map(day => day.state.fields[key]).filter(Boolean))];
    return {
      days, total, categories,
      km: active.reduce((result, day) => result + sumKilometers(day.legs), 0),
      incompleteKm: active.some(day => day.km === null),
      from: days[0]?.state.fields.day,
      to: days.at(-1)?.state.fields.day,
      services: identities("serviceNo"), codes: identities("serviceCode"), clients: identities("client"),
      drivers: [...new Set([...identities("driver"), ...identities("secondDriver")])],
      vehicles: [...new Set(identityDays.flatMap(day => day.legs.map(vehicleLabel)).filter(Boolean))]
    };
  }

  const vehicleLabel = leg => [leg.bus, leg.plate].filter(Boolean).join(" / ");

  const normalizeText = value => String(value || "").normalize("NFKD").replace(/\p{M}/gu, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

  function recordSearchText(record) {
    const state = record.state;
    const fields = state?.fields || {};
    const summary = record.summary || {};
    const legs = state ? legsOf(state) : [];
    return normalizeText([
      record.name, record.kind, fields.day, fields.day?.split("-").reverse().join("/"),
      fields.client, fields.serviceNo, fields.serviceCode, fields.trip, fields.departure,
      fields.destination, fields.driver, fields.secondDriver, fields.bus, fields.plate,
      state?.sourceName, isCancelled(state) ? "annullata annullato" : "",
      summary.from, summary.to, ...(summary.clients || []), ...(summary.services || []),
      ...(summary.codes || []), ...(summary.drivers || []), ...(summary.vehicles || []),
      ...(summary.references || []), ...legs.flatMap(leg => [leg.departure, leg.destination, leg.bus, leg.plate])
    ].filter(Boolean).join(" "));
  }

  function archiveGroups(records) {
    const groups = new Map();
    for (const record of records) {
      const tourId = record.tourId || record.state?.tourId || record.id;
      if (!groups.has(tourId)) groups.set(tourId, { tourId, records: [], savedAt: 0 });
      const group = groups.get(tourId);
      group.records.push(record);
      group.savedAt = Math.max(group.savedAt, record.savedAt || 0);
    }
    for (const group of groups.values()) group.records.sort((a, b) => b.savedAt - a.savedAt);
    return [...groups.values()].sort((a, b) => b.savedAt - a.savedAt);
  }

  const recentArchiveGroups = (records, limit = 10) => archiveGroups(records).slice(0, limit);

  const monthNames = ["Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno",
    "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre"];

  function validIsoDate(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
    if (!match) return null;
    const [, year, month, day] = match.map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day ? match[0] : null;
  }

  // Mese di riferimento di un tour/giornata: inizio tour o prima giornata
  // quando disponibili, altrimenti data di salvataggio. Null se manca tutto.
  function archiveGroupMonth(group) {
    const records = group?.records || [];
    const summaryFrom = records.map(record => validIsoDate(record.summary?.from))
      .filter(Boolean).sort()[0];
    const firstDay = records.map(record => validIsoDate(record.state?.fields?.day))
      .filter(Boolean).sort()[0];
    const reference = summaryFrom || firstDay;
    if (reference) return reference.slice(0, 7);
    const savedAt = Math.max(group?.savedAt || 0,
      ...records.map(record => Number(record.savedAt) || 0));
    if (!Number.isFinite(savedAt) || savedAt <= 0) return null;
    const saved = new Date(savedAt);
    if (!Number.isFinite(saved.valueOf())) return null;
    return saved.getFullYear() + "-" + String(saved.getMonth() + 1).padStart(2, "0");
  }

  // Raggruppa i gruppi tour/giornata per mese, dal più recente al più
  // vecchio, conservando l'ordine ricevuto dentro ogni mese. I gruppi senza
  // data valida vanno in fondo, in "Senza data". Non modifica i dati.
  function groupArchiveByMonth(groups) {
    const months = new Map();
    for (const group of groups || []) {
      const key = archiveGroupMonth(group);
      if (!months.has(key)) {
        const label = key
          ? monthNames[Number(key.slice(5, 7)) - 1] + " " + key.slice(0, 4)
          : "Senza data";
        months.set(key, { key, label, groups: [], count: 0 });
      }
      const month = months.get(key);
      month.groups.push(group);
      month.count = month.groups.length;
    }
    return [...months.values()].sort((a, b) => {
      if (!a.key) return 1;
      if (!b.key) return -1;
      return b.key.localeCompare(a.key);
    });
  }

  function searchArchiveGroups(records, query) {
    const terms = normalizeText(query).split(" ").filter(Boolean);
    if (!terms.length) return [];
    return archiveGroups(records).filter(group => {
      const text = group.records.map(recordSearchText).join(" ");
      return terms.every(term => text.includes(term));
    });
  }

  return { daysOf, matchesDay, totalForDay, migrate, report, currentLeg, legsOf, kilometers, legKilometers,
    sumKilometers, vehicleLabel, isCancelled, archiveGroups, recentArchiveGroups, searchArchiveGroups,
    archiveGroupMonth, groupArchiveByMonth, recordSearchText, normalizeText };
})();
