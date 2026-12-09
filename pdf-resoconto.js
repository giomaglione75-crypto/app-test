"use strict";

window.PdfResoconto = (() => {
  const pdf = window.FoglioPDF;
  const layout = window.PdfLayout;
  const tours = window.GestioneTour;
  const euroField = value => value === "" || value == null ? "" : layout.cash(pdf.cents(value));

  async function create(state, provisional = false) {
    const { fields } = state;
    const date = pdf.date(fields.day);
    const cancelled = state.cancelled === true;
    const writer = await layout.create({ title: "Resoconto giornaliero del " + date +
      (cancelled ? " - ANNULLATA" : ""), source: state.source, left: 55, width: 485 });
    const { cash, km, payment, navy, pale, rose, white } = layout;
    const legs = tours.legsOf(state);
    const vehicle = [...new Set(legs.map(tours.vehicleLabel).filter(Boolean))].join(" · ");
    const full = [485], pair = [243, 242];
    const field = (name, value) => name + (value ? "\n" + value : "");
    const optional = (name, value) => { if (value) writer.form([[name, value, 485]]); };
    const join = (...values) => values.filter(Boolean).join("  ·  ");
    writer.start(() => {
      writer.band("FOGLIO DI VIAGGIO / ORDINE DI SERVIZIO – RESOCONTO DEL " + date +
        (cancelled ? " – GIORNATA ANNULLATA" : ""), navy, white);
      if (cancelled) writer.form([["Situazione", "GIORNATA ANNULLATA - chilometri e spese non conteggiati", 485]]);
      if (provisional) writer.form([["Situazione provvisoria", "", 485]]);
      writer.gap(10);
    });
    writer.table(pair, null, [
      [field("AUTISTA", join(fields.driver, fields.secondDriver)), field("BUS N° / TARGA", vehicle)],
      [field("CLIENTE (AGENZIA)", fields.client), ""],
      [field("DA", legs[0].departure), field("A", legs.at(-1).destination)]
    ], { size: 9 });
    if (!cancelled && (!fields.hideZero || pdf.cents(fields.advance) || fields.advanceDescription)) {
      writer.table(full, null, [[field("ACCONTO RICEVUTO",
        join(euroField(fields.advance), fields.advanceDescription))]], { size: 8.5 });
    }
    writer.gap(8);
    const headings = ["KM Inizio Tratta", "KM Fine Tratta", "Chilometri Percorsi"];
    const travel = cancelled ? 0 : tours.kilometers(state);
    if (state.vehicleChange) {
      const change = state.vehicleChange;
      writer.form([["Cambio prima della partenza", join(tours.vehicleLabel(change), "Km finali: " + km(change.kmEnd),
        change.place), 485]]);
    }
    if (legs.length === 1) {
      const [leg] = legs;
      const places = [leg.departure && "DA: " + leg.departure, leg.destination && "A: " + leg.destination, ""];
      const rows = places.some(Boolean) ? [places] : [];
      rows.push({ cells: cancelled ? ["", "", "ANNULLATA - 0 km"] : [km(leg.kmStart), km(leg.kmEnd), km(travel)], bold: true });
      writer.table([161, 162, 162], headings, rows, { headFill: pale, size: 9, right: [0, 1, 2] });
    } else {
      const reading = (label, place, value) => [place && label + place, km(value)].filter(Boolean).join("\n");
      const rows = cancelled ? [["GIORNATA ANNULLATA", "", "", "0"]] :
        legs.map(leg => [tours.vehicleLabel(leg), reading("DA: ", leg.departure, leg.kmStart),
          reading("A: ", leg.destination, leg.kmEnd), km(tours.legKilometers(leg))]);
      rows.push({ cells: [cancelled ? "TOTALE GIORNATA ANNULLATA" : travel === null ? "KM REGISTRATI" : "TOTALE GIORNATA", "", "",
        km(cancelled ? 0 : travel ?? tours.sumKilometers(legs))], bold: true, fill: pale });
      writer.table([113, 135, 135, 102], ["Mezzo / targa", ...headings], rows,
        { headFill: pale, size: 9, right: [3] });
    }
    writer.gap(11);
    writer.band("RENDICONTO SPESE DI VIAGGIO");
    const allEntries = cancelled ? [] : pdf.expenses(state);
    const entries = fields.hideZero ? allEntries.filter(entry => entry.cents !== 0) : allEntries;
    const totals = pdf.expenseSummary(allEntries);
    const headers = ["Data", "Tipo Spesa", "Descrizione / Dettaglio", "Pagamento", "Importo (€)"];
    if (entries.length) {
      writer.table([64, 106, 181, 69, 65], headers, entries.map(entry => [
        date, entry.label + "\n" + (entry.reimbursable ? "Rimborsabile" : "Non rimborsabile"),
        entry.description, entry.payment === "unknown" ? "" : payment[entry.payment], pdf.money(entry.cents)
      ]), { headFill: pale, size: 8.4, right: [4] });
    } else {
      writer.table([64, 106, 181, 69, 65], headers, [], { headFill: pale, size: 8.4, right: [4] });
      writer.table(full, null, [[cancelled ? "Giornata annullata: nessuna spesa conteggiata" : "Nessuna spesa"]], { size: 9 });
    }
    writer.ensure(55);
    writer.table([420, 65], null, [
      { cells: ["TOTALE SPESE RIMBORSABILI", cash(totals.reimbursable)], fill: pale, bold: true },
      { cells: ["TOTALE SPESE NON RIMBORSABILI", cash(totals.total - totals.reimbursable)], fill: rose, bold: true },
      { cells: ["TOTALE SPESE DEL GIORNO", cash(totals.total)], fill: pale, bold: true }
    ], { size: 8.7, right: [1] });
    optional("Comunicazione autista", fields.communication);
    if (!cancelled) await layout.writeReceipts(writer.pdf, [state]);
    return layout.blob(writer.pdf);
  }

  return { create };
})();
