"use strict";

window.PdfLayout = (() => {
  const { PDFDocument, PDFName, StandardFonts, rgb } = window.PDFLib;
  const service = window.FoglioPDF;
  const black = rgb(0, 0, 0);
  const white = rgb(1, 1, 1);
  const navy = rgb(0.16, 0.20, 0.26);
  const pale = rgb(0.92, 0.95, 0.97);
  const rose = rgb(0.99, 0.95, 0.95);
  const rule = rgb(0.65, 0.72, 0.80);
  const cash = cents => "€ " + service.money(cents);
  const km = value => value === "" || value == null ? "" : Number(value).toLocaleString("it-IT");
  const dates = (from, to) => from === to || !to ? service.date(from) : service.date(from) + " – " + service.date(to);
  const payment = { cash: "Contanti", card: "Carta", unknown: "Non indicato" };

  async function originalHeader(pdf, source) {
    const original = await service.openModel(await source.arrayBuffer());
    // Keep the original graphic operators for the two header images. No service text is copied.
    const images = [...original.commands.matchAll(/(?:^|[\r\n])q\s+([^]*?)\s+Q(?=\s|$)/g)]
      .map(match => match[1]).filter(block => {
        const frame = block.match(/([\d.]+)\s+0\s+0\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+cm\s+\/\w+\s+Do\s*$/);
        return frame && Number(frame[4]) >= 743 && Number(frame[1]) > 100;
      });
    if (images.length < 2) throw new Error("L’intestazione del modello della ditta non è leggibile.");
    const data = new TextEncoder().encode(images.map(block => "q\n" + block + "\nQ").join("\n"));
    const { page } = original;
    page.node.set(PDFName.of("Contents"), original.pdf.context.register(original.pdf.context.flateStream(data)));
    return pdf.embedPage(page, { left: 21, right: 575, bottom: 743, top: 835 });
  }

  async function create({ title, source, company = false, branded = true, width = 553, left = 21 }) {
    const pdf = await PDFDocument.create();
    pdf.setTitle(title);
    const font = await pdf.embedFont(StandardFonts.Helvetica, company ? { customName: "Arial" } : {});
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold, company ? { customName: "Arial,Bold" } : {});
    let header;
    if (source) {
      try {
        header = await originalHeader(pdf, source);
      } catch (error) {
        console.info("Intestazione originale non acquisibile", error.message);
      }
    }
    const logo = branded && !header ? await pdf.embedPng(
      await fetch("https://giomaglione75-crypto.github.io/app-spese-viaggio/logo-modello.png").then(response => {
        if (!response.ok) throw new Error("Intestazione locale non disponibile. Riapri l’app quando è online.");
        return response.arrayBuffer();
      })) : null;
    const bottom = 32;
    let page, y, top, pageHeader;
    function box(x, upper, w, h, fill, border = black) {
      page.drawRectangle({ x, y: upper - h, width: w, height: h, borderWidth: 0.65, borderColor: border, color: fill });
    }
    function text(value, x, baseline, options = {}) {
      if (value) page.drawText(value, { x, y: baseline, size: options.size || 9,
        font: options.bold ? bold : font, color: options.color || black });
    }
    const lines = (value, w, size, strong = false) => String(value ?? "").split(/\r?\n/)
      .flatMap(part => service.wrap(part, strong ? bold : font, w, size));
    function newPage() {
      page = pdf.addPage([595, 842]);
      y = 821;
      if (header) {
        if (company) {
          box(left, 827, width, 84);
          page.drawPage(header, { x: left, y: 743 });
          y = 743;
        } else {
          page.drawPage(header, { x: left, y: 749, width, height: width * 92 / 554 });
          y = 746;
        }
      }
      if (logo) {
        if (company) box(left, 827, width, 84);
        page.drawImage(logo, { x: left + 6, y: 752, width: 224, height: 72.4 });
        y = 743;
      }
      pageHeader?.();
      top = y;
    }
    function start(headerForPage) {
      pageHeader = headerForPage;
      newPage();
    }
    function ensure(height) {
      if (y - height < bottom) newPage();
    }
    function gap(height = 8) { y -= height; }
    function band(label, fill, color = black) {
      const parts = lines(label, width - 12, 10, true);
      const height = 9 + parts.length * 12;
      ensure(height);
      box(left, y, width, height, fill);
      parts.forEach((part, i) => text(part, left + 6, y - 13 - i * 12, { bold: true, size: 10, color }));
      y -= height;
    }
    function table(widths, headings, rows, options = {}) {
      const size = options.size || 8.5;
      const leading = size + (company ? 2 : 3);
      const padding = company ? 4 : 6;
      const widthsFor = values => values.map((value, i) => lines(value, widths[i] - 10, size, false));
      const head = headings ? widthsFor(headings) : null;
      const heightOf = cells => Math.max(...cells.map(cell => cell.length), 1) * leading + padding;
      const headHeight = head ? heightOf(head) : 0;
      const cellsOnPage = (cells, appearance) => {
        const height = heightOf(cells);
        let x = left;
        cells.forEach((cell, i) => {
          const w = widths[i];
          box(x, y, w, height, appearance.fill);
          cell.forEach((line, j) => {
            const face = appearance.bold ? bold : font;
            const dx = options.right?.includes(i) ? w - 5 - face.widthOfTextAtSize(line, size) : 5;
            text(line, x + Math.max(dx, 5), y - size - padding / 2 - j * leading, { bold: appearance.bold, size });
          });
          x += w;
        });
        y -= height;
      };
      ensure(headHeight + (rows.length ? leading + padding : 0));
      if (head) cellsOnPage(head, { fill: options.headFill, bold: true });
      for (const row of rows) {
        const data = Array.isArray(row) ? { cells: row } : row;
        let cells = data.cells.map((value, i) => lines(value, widths[i] - 10, size, data.bold));
        // Keep ordinary rows intact. Split exceptionally long rows only at text-line boundaries.
        if (y - heightOf(cells) < bottom && heightOf(cells) <= top - bottom - headHeight) {
          newPage();
          if (head) cellsOnPage(head, { fill: options.headFill, bold: true });
        }
        while (y - heightOf(cells) < bottom) {
          const count = Math.floor((y - bottom - padding) / leading);
          if (count > 0) cellsOnPage(cells.map(cell => cell.splice(0, count)), data);
          newPage();
          if (head) cellsOnPage(head, { fill: options.headFill, bold: true });
        }
        cellsOnPage(cells, data);
      }
    }
    function form(cells) {
      const data = cells.map(([label, value]) => label + (value ? "  " + value : ""));
      table(cells.map(cell => cell[2]), null, [data], { size: 8.7 });
    }
    return { pdf, font, start, newPage, ensure, gap, band, table, form, get y() { return y; } };
  }

  async function writeReceipts(pdf, days) {
    const receipts = days.flatMap(day => day.receipts.map((file, index) => ({ day: day.fields.day, file, index })));
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    let page, row, column;
    const w = 163;
    const h = 229;
    const inset = 5;
    function newPage() {
      page = pdf.addPage([595, 842]);
      page.drawText("ALLEGATI RICEVUTE E SCONTRINI", { x: 44, y: 805, font, size: 11, color: navy });
      row = 0;
      column = 0;
    }
    for (const receipt of receipts) {
      const image = await pdf.embedJpg(await receipt.file.arrayBuffer());
      const ratio = image.width / image.height;
      const aspectA4 = Math.abs(ratio - Math.SQRT1_2) < 0.013 || Math.abs(ratio - Math.SQRT2) < 0.026;
      const full = ratio < 0.31 || ratio > 1.8 || aspectA4 && Math.min(image.width, image.height) > 760;
      if (!page || row === 3 || full && (row || column)) newPage();
      const left = 44 + column * (w + 9);
      const top = 784 - row * (h + 13);
      const width = full ? 507 : w;
      const height = full ? 738 : h;
      const imageArea = height - 25;
      const fitted = image.scaleToFit(width - inset * 2, imageArea - inset * 2);
      page.drawRectangle({ x: left, y: top - height, width, height, borderWidth: 0.6, borderColor: rule });
      page.drawImage(image, { ...fitted, x: left + (width - fitted.width) / 2,
        y: top - imageArea + (imageArea - fitted.height) / 2 });
      const caption = service.date(receipt.day) + "  ·  Allegato scontrino " + (receipt.index + 1);
      page.drawText(caption, { x: left + (width - font.widthOfTextAtSize(caption, 8)) / 2,
        y: top - height + 9, font, size: 8, color: navy });
      if (full) page = null;
      else if (column < 2) column += 1;
      else { column = 0; row += 1; }
    }
  }

  const blob = async pdf => new Blob([await pdf.save({ useObjectStreams: false })], { type: "application/pdf" });
  return { create, writeReceipts, blob, cash, km, dates, payment, white, navy, pale, rose };
})();
