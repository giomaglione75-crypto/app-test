"use strict";

window.CampiServizio = (() => {
  const {
    PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFObjectParser,
    PDFRawStream, PDFString, StandardFontEmbedder, decodePDFRawStream
  } = window.PDFLib;
  const name = key => PDFName.of(key);
  const isNumber = byte => byte >= 48 && byte <= 57 || [43, 45, 46].includes(byte);
  const delimiter = byte => [0, 9, 10, 12, 13, 32, 37, 40, 41, 47, 60, 62, 91, 93].includes(byte);
  const decoder = new TextDecoder("windows-1252");

  // This reader targets the validated service-sheet layout, whose text uses WinAnsi fonts.
  function* operations(stream, context) {
    const parser = PDFObjectParser.forBytes(stream, context);
    const bytes = parser.bytes;
    let operands = [];
    while (!bytes.done()) {
      parser.skipWhitespaceAndComments();
      if (bytes.done()) break;
      const byte = bytes.peek();
      if (isNumber(byte) || [40, 47, 60, 91].includes(byte)) {
        operands.push(parser.parseObject());
        continue;
      }
      let operator = String.fromCharCode(bytes.next());
      while (!bytes.done() && !delimiter(bytes.peek())) operator += String.fromCharCode(bytes.next());
      yield [operator, operands];
      operands = [];
    }
  }

  function readLayout(model) {
    const resources = model.page.node.Resources();
    const fonts = resources?.lookupMaybe(name("Font"), PDFDict);
    const images = resources?.lookupMaybe(name("XObject"), PDFDict);
    const metrics = new Map();
    const glyphs = [];
    const boxes = new Map();
    let x = 0, y = 0, lineX = 0, lineY = 0;
    let font, size = 0, leading = 0, charGap = 0, wordGap = 0, stretch = 1;
    let transform = [1, 0, 0, 1, 0, 0];
    const transforms = [];

    function fontMetrics(key) {
      if (!metrics.has(key)) {
        const dictionary = fonts?.lookupMaybe(name(key), PDFDict);
        const first = dictionary?.lookupMaybe(name("FirstChar"), PDFNumber)?.asNumber() ?? 0;
        const widths = dictionary?.lookupMaybe(name("Widths"), PDFArray);
        const face = dictionary?.lookupMaybe(name("BaseFont"), PDFName)?.decodeText() || "";
        const fallback = StandardFontEmbedder.for(face.includes("Times") ? "Times-Roman" :
          face.includes("Bold") ? "Helvetica-Bold" : "Helvetica");
        metrics.set(key, (code, char) => {
          const index = code - first;
          const width = widths && index >= 0 && index < widths.size()
            ? widths.lookupMaybe(index, PDFNumber)?.asNumber() : undefined;
          return width === undefined ? fallback.widthOfTextAtSize(char, 1) : width / 1000;
        });
      }
      return metrics.get(key);
    }

    function move(dx, dy) {
      x = lineX += dx;
      y = lineY += dy;
    }

    function showText(object) {
      if (!font || !(object instanceof PDFString || object instanceof PDFHexString)) return;
      const bytes = object.asBytes();
      for (const byte of bytes) {
        const char = decoder.decode(Uint8Array.of(byte));
        if (!char || /[\u0000-\u001f\u007f-\u009f]/.test(char)) continue;
        const width = font(byte, char) * size * stretch;
        const [a, b, c, d, e, f] = transform;
        if (char.trim() && b === 0 && c === 0 && a > 0 && d > 0) {
          glyphs.push({ char, x: a * x + e, y: d * y + f, end: a * (x + width) + e });
        }
        x += width + (charGap + (byte === 32 ? wordGap : 0)) * stretch;
      }
    }

    for (const stream of model.streams) {
      for (const [op, args] of operations(stream, model.pdf.context)) {
        const n = index => args[index]?.asNumber?.() ?? 0;
        switch (op) {
          case "q": transforms.push(transform); break;
          case "Q": transform = transforms.pop() || transform; break;
          case "cm": {
            const [a, b, c, d, e, f] = transform;
            transform = [
              a * n(0) + c * n(1), b * n(0) + d * n(1),
              a * n(2) + c * n(3), b * n(2) + d * n(3),
              a * n(4) + c * n(5) + e, b * n(4) + d * n(5) + f
            ];
            break;
          }
          case "Do": {
            const [, , , , x, y] = transform;
            const box = [[306, 670, "yes"], [332, 670, "no"], [410, 670, "tie"]]
              .find(([left, bottom]) => Math.abs(x - left) < 1 && Math.abs(y - bottom) < 1);
            if (box && args[0] instanceof PDFName) {
              const image = images?.lookupMaybe(args[0], PDFRawStream);
              boxes.set(box[2], readCheckbox(image));
            }
            break;
          }
          case "BT": x = lineX = y = lineY = 0; break;
          case "Tf": {
            font = args[0] instanceof PDFName ? fontMetrics(args[0].decodeText()) : undefined;
            size = n(1);
            break;
          }
          case "TL": leading = n(0); break;
          case "Tc": charGap = n(0); break;
          case "Tw": wordGap = n(0); break;
          case "Tz": stretch = n(0) / 100; break;
          case "Td": move(n(0), n(1)); break;
          case "TD": leading = -n(1); move(n(0), n(1)); break;
          case "Tm": x = lineX = n(4); y = lineY = n(5); break;
          case "T*": move(0, -leading); break;
          case "Tj": showText(args[0]); break;
          case "'": move(0, -leading); showText(args[0]); break;
          case "\"":
            wordGap = n(0); charGap = n(1); move(0, -leading); showText(args[2]); break;
          case "TJ":
            for (const item of args[0]?.asArray?.() || []) {
              if (item instanceof PDFNumber) x -= item.asNumber() * size * stretch / 1000;
              else showText(item);
            }
            break;
        }
      }
    }
    return { glyphs, boxes };
  }

  function readCheckbox(image) {
    if (!image?.dict.get(name("ImageMask")) ||
        image.dict.lookupMaybe(name("BitsPerComponent"), PDFNumber)?.asNumber() !== 1) return undefined;
    const width = image.dict.lookupMaybe(name("Width"), PDFNumber)?.asNumber();
    const height = image.dict.lookupMaybe(name("Height"), PDFNumber)?.asNumber();
    if (!(width >= 14 && width <= 24 && height >= 18 && height <= 28)) return undefined;
    const data = decodePDFRawStream(image).decode();
    const stride = Math.ceil(width / 8);
    if (data.length !== stride * height) return undefined;
    const decode = image.dict.lookupMaybe(name("Decode"), PDFArray);
    const ink = decode?.lookupMaybe(0, PDFNumber)?.asNumber() === 1 ? 1 : 0;
    const pixel = (x, y) => ((data[y * stride + (x >> 3)] >> (7 - (x & 7))) & 1) === ink;
    const points = [];
    for (let row = 0; row < height; row++) {
      for (let col = 0; col < width; col++) {
        if (pixel(col, row)) points.push([col, row]);
      }
    }
    if (!points.length) return undefined;
    const columns = points.map(([col]) => col);
    const rows = points.map(([, row]) => row);
    const [left, right] = [Math.min(...columns), Math.max(...columns)];
    const [bottom, top] = [Math.min(...rows), Math.max(...rows)];
    if (right - left < 8 || top - bottom < 8) return undefined;
    return points.some(([col, row]) => col > left + 2 && col < right - 2 && row > bottom + 2 && row < top - 2);
  }

  function groupLines(glyphs) {
    const lines = [];
    for (const glyph of [...glyphs].sort((a, b) => b.y - a.y)) {
      const line = lines.at(-1);
      if (line && line.y - glyph.y <= 1.5) line.glyphs.push(glyph);
      else lines.push({ y: glyph.y, glyphs: [glyph] });
    }
    return lines;
  }

  function lineText(glyphs) {
    let text = "";
    let end;
    for (const glyph of [...glyphs].sort((a, b) => a.x - b.x)) {
      if (end !== undefined && glyph.x - end >= 1.6) text += " ";
      text += glyph.char;
      end = glyph.end;
    }
    return text.trim();
  }

  function readArea(lines, left, right, bottom, top) {
    return lines.filter(line => line.y >= bottom && line.y <= top)
      .map(line => lineText(line.glyphs.filter(glyph => glyph.x >= left && glyph.x < right)))
      .filter(Boolean).join("\n");
  }

  function isoDate(raw) {
    const match = raw.trim().match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2}|\d{4})$/);
    if (!match) return "";
    const [, day, month, year] = match;
    const fullYear = year.length === 2 ? "20" + year : year;
    const iso = [fullYear, month.padStart(2, "0"), day.padStart(2, "0")].join("-");
    const parsed = new Date(iso);
    return Number.isFinite(parsed.valueOf()) && parsed.toISOString().startsWith(iso) ? iso : "";
  }

  function clock(raw) {
    const match = raw.trim().match(/^(\d{1,2})\s*[:.]\s*([0-5]\d)$/);
    return match && Number(match[1]) < 24 ? match[1].padStart(2, "0") + ":" + match[2] : "";
  }

  function digits(raw) {
    const compact = raw.replace(/\s/g, "");
    return /^\d+$/.test(compact) || /^\d{1,3}(\.\d{3})+$/.test(compact)
      ? compact.replaceAll(".", "") : "";
  }

  function amount(raw) {
    const text = raw.replace(/€|EUR|\s/gi, "");
    if (/^\d+(\.\d{1,2})?$/.test(text)) return text;
    return /^\d{1,3}(\.\d{3})+(,\d{1,2})?$|^\d+,\d{1,2}$/.test(text)
      ? text.replaceAll(".", "").replace(",", ".") : "";
  }

  const formats = {
    fromDate: isoDate, toDate: isoDate, cashDate: isoDate, returnTime: clock, departTime: clock,
    seats: value => digits(value.replace(/\s*POSTI\s*$/i, "")), passengers: digits,
    kmStart: digits, kmEnd: digits, cashBox: amount, toCollect: amount
  };

  const areas = {
    driver: [77, 253, 727, 733], secondDriver: [77, 253, 715, 721],
    fromDate: [325, 423, 720, 726], toDate: [447, 530, 720, 726], returnTime: [529, 573, 713, 717],
    bus: [76, 155, 696, 702], seats: [156, 319, 696, 702], plate: [324, 423, 696, 702],
    serviceNo: [496, 573, 695, 702], serviceCode: [86, 149, 672, 678],
    passengers: [213, 253, 672, 678],
    client: [86, 253, 647, 654], clientPhone: [277, 423, 647, 654],
    reference: [85, 253, 624, 631], referencePhone: [277, 423, 624, 631],
    kmEnd: [464, 573, 673, 679], kmStart: [465, 573, 648, 654],
    departTime: [98, 137, 603, 609], departure: [148, 427, 602, 609], meeting: [428, 573, 602, 609],
    destination: [86, 573, 563, 570],
    departNotes: [87, 573, 509, 528], route: [87, 573, 491, 506],
    cashBox: [65, 170, 106, 113], toCollect: [310, 573, 101, 110], cashDate: [271, 370, 78, 85],
    communication: [24, 572, 17, 58]
  };

  function read(model) {
    const { glyphs, boxes } = readLayout(model);
    const lines = groupLines(glyphs);
    const fields = {};
    for (const [key, [left, right, bottom, top]] of Object.entries(areas)) {
      const value = readArea(lines, left, right, bottom, top);
      if (!value) continue;
      const text = key === "communication" ? value : value.replaceAll("\n", " ");
      const parsed = formats[key] ? formats[key](value) : text.toLocaleUpperCase("it-IT");
      if (parsed) fields[key] = parsed;
    }
    if (boxes.get("yes") === true && boxes.get("no") === false) fields.telepass = "yes";
    if (boxes.get("no") === true && boxes.get("yes") === false) fields.telepass = "no";
    if (typeof boxes.get("tie") === "boolean") fields.tie = boxes.get("tie") ? "yes" : "no";

    const program = [];
    for (const line of lines.filter(line => line.y < 474 && line.y > 247)) {
      const day = isoDate(lineText(line.glyphs.filter(glyph => glyph.x >= 23 && glyph.x < 80)));
      const text = lineText(line.glyphs.filter(glyph => glyph.x >= 83 && glyph.x < 573));
      if (day) program.push({ day, text: text.toLocaleUpperCase("it-IT") });
      else if (text && program.length) program.at(-1).text += "\n" + text.toLocaleUpperCase("it-IT");
    }
    return { fields, program };
  }

  return { read };
})();
