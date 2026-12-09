"use strict";

window.GestioneTour = (() => {
  function ordered(records) {
    return [...records].sort((a, b) =>
      a.state.fields.day.localeCompare(b.state.fields.day) || a.savedAt - b.savedAt);
  }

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
    const legs = legsOf(state);
    return legs.some(leg => legKilometers(leg) === null) ? null : sumKilometers(legs);
  }

  function totalForDay(state, legacyRounding = false) {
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
      const entries = pdf.expenses(record.state);
      const legs = legsOf(record.state);
      return { ...record, entries, legs, km: kilometers(record.state), total: pdf.expenseSummary(entries) };
    });
    const entries = days.flatMap(day => day.entries);
    const total = pdf.expenseSummary(entries);
    const categories = Object.entries(total.byCategory);
    const identities = key => [...new Set(days.map(day => day.state.fields[key]).filter(Boolean))];
    return {
      days, total, categories,
      km: days.reduce((result, day) => result + sumKilometers(day.legs), 0),
      incompleteKm: days.some(day => day.km === null),
      from: days[0]?.state.fields.day,
      to: days.at(-1)?.state.fields.day,
      services: identities("serviceNo"), codes: identities("serviceCode"), clients: identities("client"),
      drivers: [...new Set([...identities("driver"), ...identities("secondDriver")])],
      vehicles: [...new Set(days.flatMap(day => day.legs.map(vehicleLabel)).filter(Boolean))]
    };
  }

  const vehicleLabel = leg => [leg.bus, leg.plate].filter(Boolean).join(" / ");

  return { daysOf, matchesDay, totalForDay, migrate, report, currentLeg, legsOf, kilometers, legKilometers,
    sumKilometers, vehicleLabel };
})();
