"use strict";

window.FoglioPDF = (() => {
  const {
    PDFDocument, PDFArray, PDFRawStream, decodePDFRawStream
  } = window.PDFLib;

  const invalidModel = "Carica un foglio della ditta con la stessa impaginazione del modello di prova.";
  const money = cents => (cents / 100).toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const date = iso => iso ? iso.split("-").reverse().join("/") : "";
  const number = value => Number(String(value || 0).replace(",", "."));
  const scaled = (value, places) => {
    const match = String(value ?? "").match(/^(\d*)(?:[.,](\d*))?$/);
    if (!match) return BigInt(Math.round(number(value) * 10 ** places));
    const fraction = (match[2] || "").padEnd(places + 1, "0");
    return BigInt((match[1] || "0") + fraction.slice(0, places)) + (fraction[places] >= "5" ? 1n : 0n);
  };
  const cents = value => Number(scaled(value, 2));
  const fuelCents = (liters, price) => Number((scaled(liters, 2) * scaled(price, 3) + 500n) / 1000n);
  const expenseKinds = {
    PARCHEGGIO: ["Parcheggi", 1],
    ZTL: ["Pass / ZTL", 2],
    "TASSA/FRONTIERA": ["Frontiera / tasse", 3],
    PASTO: ["Pasti", 5],
    HOTEL: ["Altro / hotel", 6],
    VARIE: ["Altro", 6]
  };
  const paymentNames = { cash: "Contanti", card: "Carta", unknown: "Metodo non indicato" };

  function expenses(draft, legacyRounding = false) {
    const entries = draft.expenses
      .filter(item => item.amount !== "" || item.description)
      .map(item => ({
        ...item, label: expenseKinds[item.kind][0], row: expenseKinds[item.kind][1],
        cents: legacyRounding ? Math.round(number(item.amount) * 100) : cents(item.amount)
      }));
    for (const item of draft.fuel) {
      const card = item.card === "MANUALE" ? item.cardName : item.card;
      if (item.liters === "" && item.price === "" && !card) continue;
      const description = [
        item.liters !== "" ? item.liters + " l" : "",
        item.price !== "" ? item.price + " EUR/l" : "",
        card ? "Carta " + card : ""
      ].filter(Boolean).join(" · ");
      const liters = number(item.liters);
      const price = number(item.price);
      // Inputs use hundredths of a liter and thousandths of a euro per liter.
      const cents = legacyRounding ? Math.round(liters * price * 100) :
        fuelCents(item.liters, item.price);
      entries.push({
        ...item, description, label: item.kind === "GASOLIO" ? "Gasolio" : "AdBlue", row: 4,
        cents
      });
    }
    return entries;
  }

  function expenseSummary(entries) {
    const summary = { cash: 0, card: 0, unknown: 0, total: 0, reimbursable: 0, byCategory: Object.create(null) };
    for (const entry of entries) {
      summary[entry.payment] += entry.cents;
      summary.total += entry.cents;
      if (entry.reimbursable) {
        summary.reimbursable += entry.cents;
        summary.byCategory[entry.label] = (summary.byCategory[entry.label] || 0) + entry.cents;
      }
    }
    return summary;
  }

  async function openModel(bytes) {
    let pdf;
    try {
      pdf = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true });
    } catch {
      throw new Error("Il file non si apre come PDF. Verifica che sia integro e che si apra senza password.");
    }
    if (pdf.getPageCount() !== 1) throw new Error(invalidModel);
    const page = pdf.getPage(0);
    const box = page.getCropBox();
    if (Math.abs(box.width - 595) > 1 || Math.abs(box.height - 842) > 1 ||
        box.x !== 0 || box.y !== 0 || page.getRotation().angle !== 0) {
      throw new Error(invalidModel);
    }
    const contents = page.node.Contents();
    const streams = contents instanceof PDFArray ? contents.asArray() : [contents];
    let decoded;
    try {
      decoded = streams.map(ref => {
        const stream = pdf.context.lookup(ref);
        if (!(stream instanceof PDFRawStream)) throw new Error(invalidModel);
        return decodePDFRawStream(stream).decode();
      });
    } catch {
      throw new Error(invalidModel);
    }
    const decoder = new TextDecoder("latin1");
    const commands = decoded.map(stream => decoder.decode(stream)).join("\n");
    const anchors = [
      /26\.24\d*\s+729\.49\d*\s+Td\s*\[\(Autista 1:/,
      /429\.75\d*\s+675\.49\d*\s+Td\s*\[\(Km\. arr\./,
      /477\.99\d*\s+Td\s*\[\(PROGRAMMA E ITINERARIO\)/,
      /235\.24\d*\s+Td\s*\[\(Spese\/data\)/,
      /\(Comunicazione dell'autista alla Ditta e viceversa:\)/
    ];
    if (!anchors.every(anchor => anchor.test(commands))) throw new Error(invalidModel);
    return { pdf, page, commands, streams: decoded, streamRefs: streams };
  }

  function safe(text) {
    return String(text ?? "").normalize("NFC")
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/[^\u0020-\u007e\u00a0-\u00ff€‘’“”–—…]/gu, "?").trim();
  }

  function wrap(value, font, width, size) {
    const lines = [];
    let line = "";
    for (const word of safe(value).split(/\s+/)) {
      if (line && font.widthOfTextAtSize(line + " " + word, size) > width) {
        lines.push(line);
        line = "";
      }
      for (const char of (line ? " " : "") + word) {
        if (font.widthOfTextAtSize(line + char, size) > width) {
          lines.push(line);
          line = "";
        }
        line += char;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  function itineraryOn(program, day) {
    return (program || []).filter(row => row.day === day).map(row => row.text).filter(Boolean).join("\n");
  }

  return { openModel, itineraryOn, expenses, expenseSummary, expenseKinds, money, cents, fuelCents, date, wrap };
})();
