"use strict";

window.PdfTour = (() => {
  const service = window.FoglioPDF;
  const layout = window.PdfLayout;
  const tours = window.GestioneTour;
  const { cash, dates, km } = layout;
  const expenseLabels = ["Parcheggi", "Pass", "Frontiera", "Carburante", "Pasti", "Altro"];
  const number = service.cents;
  const present = value => value !== "" && value != null;
  const join = values => [...new Set(values.filter(present))].join(" / ");

  async function personalRefunds(summary, provisional, days = []) {
    const writer = await layout.create({ title: "Rimborsi personali", branded: false, left: 44, width: 507 });
    writer.start();
    writer.band("RIMBORSI PERSONALI");
    if (summary.drivers.length) writer.form([["Autista", summary.drivers.join(" / "), 507]]);
    if (summary.clients.length) writer.form([["Cliente", summary.clients.join(" / "), 507]]);
    writer.form([["Periodo", dates(summary.from, summary.to) + (provisional ? "  ·  Situazione provvisoria" : ""), 507]]);
    writer.gap(12);
    for (const [category, subtotal] of summary.categories) {
      const entries = days.filter(day => !day.cancelled && !day.state?.cancelled)
        .flatMap(day => day.entries.filter(entry => entry.reimbursable && entry.label === category)
        .map(entry => [service.date(day.state.fields.day), entry.description, cash(entry.cents)]));
      if (!entries.length) continue;
      writer.ensure(49);
      writer.band(category, layout.pale);
      writer.table([77, 323, 107], ["Data", "Descrizione", "Importo"], [
        ...entries, { cells: ["", "Subtotale " + category, cash(subtotal)], bold: true }
      ], { right: [2] });
      writer.gap(8);
    }
    writer.table([376, 131], ["Categoria", "Rimborsi"], [
      ...summary.categories.map(([label, value]) => [label, cash(value)]),
      ...(!summary.categories.length ? [["Nessuna spesa rimborsabile", ""]] : []),
      { cells: ["Totale rimborsabile", cash(summary.total.reimbursable)], bold: true, fill: layout.pale }
    ], { right: [1], headFill: layout.pale, size: 10 });
    return layout.blob(writer.pdf);
  }

  function tripHeader(writer, days, report) {
    const states = days.map(day => day.state);
    const first = states[0].fields;
    const last = states.at(-1).fields;
    const activeDays = days.filter(day => !day.cancelled);
    const legs = (activeDays.length ? activeDays : days).flatMap(day => day.legs);
    const firstLeg = legs[0] || { kmStart: "", kmEnd: "" };
    const lastLeg = legs.at(-1) || firstLeg;
    const showVehicle = report.vehicles.length > 1;
    const reading = (leg, key) => {
      const value = km(leg[key]);
      const vehicle = tours.vehicleLabel(leg);
      return value && showVehicle && vehicle ? value + " (" + vehicle + ")" : value;
    };
    const sourceField = key => join(states.map(state => state.sourceFields?.[key]));
    const field = key => join(states.map(state => state.fields[key]));
    const yesNo = key => join(states.map(state => ({ yes: "Sì", no: "No" })[state.fields[key]]));
    const form = (...row) => writer.form(row);
    form(["Autista 1:", field("driver"), 233], ["Servizio dal", service.date(report.from), 169], ["Al", service.date(report.to), 151]);
    form(["Autista 2:", field("secondDriver"), 233], ["Rientro previsto per le ore", last.returnTime || field("returnTime"), 320]);
    form(["Mezzo:", join(legs.map(leg => leg.bus)), 106], ["Posti:", field("seats"), 127],
      ["Targa:", join(legs.map(leg => leg.plate)), 169], ["Servizio nr.", field("serviceNo"), 151]);
    form(["Cod. Servizio:", field("serviceCode"), 111], ["Passeggeri nr.:", field("passengers"), 122],
      ["Telepass:", yesNo("telepass"), 90], ["Cravatta:", yesNo("tie"), 79], ["Km. arr.", reading(lastLeg, "kmEnd"), 151]);
    form(["Cliente:", field("client"), 233], ["tel:", field("clientPhone"), 169], ["Km. par.", reading(firstLeg, "kmStart"), 151]);
    form(["Referente:", field("reference"), 233], ["tel:", field("referencePhone"), 169],
      ["Km. tot:", report.days.some(day => day.km != null) ? km(report.km) : "", 151]);
    const scheduled = dates(first.fromDate, last.toDate);
    if (scheduled && scheduled !== dates(report.from, report.to)) form(["Periodo previsto", scheduled, 553]);
    form(["Partenza alle ore", [first.departTime, sourceField("departure") && "da " + sourceField("departure")].filter(Boolean).join("  "), 383],
      ["Punto di ritrovo", first.meeting, 170]);
    form(["Destinazione", sourceField("destination"), 553]);
    form(["Note partenza:", field("departNotes"), 553]);
    form(["Note percorso:", field("route"), 553]);
    if (field("trip")) form(["Viaggio", field("trip"), 553]);
  }

  function itinerary(writer, days, showVehicle) {
    const widths = showVehicle ? [68, 211, 60, 60, 60, 94] : [68, 299, 62, 62, 62];
    const headings = ["Data", "PROGRAMMA E ITINERARIO", "Km. par.", "Km. arr.", "Km. tot."];
    if (showVehicle) headings.push("Mezzo / targa");
    const rows = [];
    let previousVehicle = "";
    for (const day of days) {
      if (day.cancelled) {
        const row = [service.date(day.state.fields.day), "GIORNATA ANNULLATA", "", "", "0"];
        if (showVehicle) row.push("");
        rows.push({ cells: row, bold: true });
        continue;
      }
      for (const [index, leg] of day.legs.entries()) {
        const vehicle = tours.vehicleLabel(leg);
        const route = leg.departure || leg.destination ? leg.departure + "-" + leg.destination : "";
        const row = [index === 0 ? service.date(day.state.fields.day) : "", route, km(leg.kmStart), km(leg.kmEnd),
          km(tours.legKilometers(leg))];
        if (showVehicle) {
          const change = index === 0 ? day.state.vehicleChange : null;
          const previous = change ? "Da " + tours.vehicleLabel(change) + " · " + km(change.kmEnd) + " km\n" : "";
          row.push(change || vehicle && vehicle !== previousVehicle
            ? previous + (previousVehicle || change ? "Cambio\n" : "") + vehicle : "");
        }
        previousVehicle = vehicle;
        rows.push(row);
      }
      if (day.legs.length > 1) {
        const cells = ["Totale giornata", "", "", "", km(day.km)];
        if (showVehicle) cells.push("");
        rows.push({ cells, bold: true });
      }
    }
    writer.table(widths, headings, rows, { right: [2, 3, 4] });
  }

  function expenses(writer, days, total) {
    const categories = expenseLabels.map(label => ({ label, total: 0, reimbursable: 0 }));
    const daily = days.map(day => {
      const subtotals = expenseLabels.map(() => 0);
      for (const entry of day.entries) {
        const index = entry.row - 1;
        subtotals[index] += entry.cents;
        categories[index].total += entry.cents;
        if (entry.reimbursable) categories[index].reimbursable += entry.cents;
      }
      return { date: service.date(day.state.fields.day), subtotals, total: day.total };
    });
    const formatted = value => value === 0 ? "" : service.money(value);
    for (let first = 0; first < daily.length; first += 6) {
      const block = daily.slice(first, first + 6);
      const width = 68;
      writer.ensure(129);
      writer.table([553 - width * block.length, ...block.map(() => width)],
        ["Spese/data", ...block.map(day => day.date)], [
          ...expenseLabels.map((label, i) => [label, ...block.map(day => formatted(day.subtotals[i]))]),
          { cells: ["Totale giorno", ...block.map(day => service.money(day.total.total))], bold: true }
        ], { right: block.map((_, i) => i + 1), size: 8.5 });
      writer.gap(9);
    }
    writer.ensure(148);
    writer.table([211, 114, 114, 114], ["Totali per categoria", "Rimborsabili", "Non rimborsabili", "Totale"], [
      ...categories.map(row => [row.label, service.money(row.reimbursable),
        service.money(row.total - row.reimbursable), service.money(row.total)]),
      { cells: ["TOTALE SPESE", service.money(total.reimbursable), service.money(total.total - total.reimbursable),
        service.money(total.total)], bold: true }
    ], { right: [1, 2, 3], size: 8.5 });
    writer.form([["in Contanti", cash(total.cash), 183], ["con Carte di credito", cash(total.card), 186],
      ["Metodo non indicato", cash(total.unknown), 184]]);
  }

  function tripFooter(writer, days) {
    days = days.filter(day => !day.cancelled);
    const amounts = key => days.filter(day => present(day.state.fields[key])).map(day => {
      const { fields } = day.state;
      return service.date(fields.day) + "  " + cash(number(fields[key]));
    });
    const cassa = days.filter(day => present(day.state.fields.cashBox));
    const summaries = selector => cassa.map(day => service.date(day.state.fields.day) + "  " + cash(selector(day))).join("  /  ");
    const form = (...row) => writer.form(row);
    writer.ensure(49);
    form(["CASSA", summaries(day => number(day.state.fields.cashBox)), 553]);
    form(["Spese", summaries(day => day.total.cash), 553]);
    form(["SALDO", summaries(day => number(day.state.fields.cashBox) - day.total.cash), 553]);
    form(["Da incassare:", amounts("toCollect").join("  /  "), 329], ["In data:",
      join(days.map(day => service.date(day.state.fields.cashDate))), 224]);
    const advance = days.filter(day => present(day.state.fields.advance) || day.state.fields.advanceDescription)
      .map(day => {
        const { fields } = day.state;
        return [service.date(fields.day), present(fields.advance) ? cash(number(fields.advance)) : "",
          fields.advanceDescription].filter(Boolean).join("  ");
      });
    if (advance.length) form(["Acconto ricevuto", advance.join("  /  "), 553]);
    form(["Firma autista", "", 553]);
    const messages = days.flatMap(day => [day.state.fields.communication, day.state.sourceFields?.communication]
      .filter((message, index, all) => message && all.indexOf(message) === index)
      .map(message => service.date(day.state.fields.day) + "  " + message));
    form(["Comunicazione dell’autista alla Ditta e viceversa:", messages.join("\n"), 553]);
  }

  async function generate(report) {
    const { days } = report;
    const source = days.find(day => day.state.source)?.state.source;
    const writer = await layout.create({ title: "Foglio di viaggio aziendale", source, company: true });
    let firstPage = true;
    writer.start(() => {
      if (firstPage) { firstPage = false; return; }
      // Keep continuation titles compact. Long text is printed in full in the first section.
      const route = days[0].state.fields.route;
      const repeat = (value, width) => service.wrap(value, writer.font, width, 8.7).length > 3
        ? "Vedi prima pagina" : value;
      writer.form([["Cliente:", repeat(report.clients.join(" / "), 251), 300],
        ["Servizio nr.", repeat(report.services.join(" / "), 175), 253]]);
      writer.form([["Periodo", dates(report.from, report.to), 210], ["Note percorso:", repeat(route, 268), 343]]);
      writer.gap(8);
    });
    tripHeader(writer, days, report);
    itinerary(writer, days, report.vehicles.length > 1 || days.some(day => day.state.vehicleChange));
    writer.gap(10);
    expenses(writer, days, report.total);
    const details = days.flatMap(day => day.entries.map(entry =>
      [service.date(day.state.fields.day), entry.label, entry.description,
        entry.payment === "unknown" ? "" : layout.payment[entry.payment], service.money(entry.cents)]));
    if (details.length) {
      writer.ensure(49);
      writer.band("DETTAGLIO SPESE", layout.pale);
      writer.table([74, 102, 213, 92, 72], ["Data", "Categoria", "Descrizione", "Pagamento", "Importo (€)"],
        details, { right: [4] });
      writer.gap();
    }
    tripFooter(writer, days);
    const originals = new Map();
    const checked = new WeakSet();
    for (const { state } of days) {
      const sources = [{ file: state.source, name: state.sourceName }, ...(state.sourceHistory || [])];
      for (const { file, name } of sources) {
        if (!file || checked.has(file)) continue;
        checked.add(file);
        const bytes = await file.arrayBuffer();
        const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
        const key = digest.join(",");
        if (!originals.has(key)) originals.set(key, { name, bytes });
      }
    }
    if (originals.size) {
      writer.form([["Documenti originali incorporati", "Disponibili anche nell’archivio dell’app.", 553]]);
      const names = new Set();
      for (const { name, bytes } of originals.values()) {
        const nameBase = (name || "Servizio-originale.pdf").replace(/\.pdf$/i, "");
        let filename = nameBase + ".pdf";
        for (let suffix = 2; names.has(filename); suffix += 1) filename = nameBase + "-" + suffix + ".pdf";
        names.add(filename);
        await writer.pdf.attach(new Uint8Array(bytes), filename,
          { mimeType: "application/pdf", description: "Documento di servizio originale" });
      }
    }
    await layout.writeReceipts(writer.pdf, days.filter(day => !day.cancelled).map(day => day.state));
    return layout.blob(writer.pdf);
  }

  return { generate, personalRefunds };
})();
