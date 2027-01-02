/**
 * RFC 4180 compliant CSV parser and formatter that handles
 * commas, quotes, line breaks, and multi-line strings.
 */

export function parseCSVRows(csvText: string, delimiter = ","): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = "";
  let inQuotes = false;
  let i = 0;

  // Normalize CRLF to LF
  const text = csvText.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  while (i < text.length) {
    const char = text[i];
    const nextChar = text[i + 1];

    if (inQuotes) {
      if (char === '"') {
        if (nextChar === '"') {
          // Escaped quote: "" -> "
          currentField += '"';
          i += 2;
          continue;
        } else {
          // Closing quote
          inQuotes = false;
          i++;
          continue;
        }
      } else {
        currentField += char;
        i++;
        continue;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
        i++;
        continue;
      } else if (char === delimiter) {
        currentRow.push(currentField);
        currentField = "";
        i++;
        continue;
      } else if (char === "\n") {
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = "";
        i++;
        continue;
      } else {
        currentField += char;
        i++;
        continue;
      }
    }
  }

  // Push last field & row if pending
  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows;
}

export function escapeCSVField(val: unknown): string {
  if (val === null || val === undefined) return "";
  const str = String(val);

  if (
    str.includes(",") ||
    str.includes('"') ||
    str.includes("\n") ||
    str.includes("\r")
  ) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatCSVRow(fields: unknown[]): string {
  return fields.map(escapeCSVField).join(",");
}

/** DS4U keeps a cell on one line: line breaks are written as \n, Windows ones as \r\n. */
export const encodeLineBreaks = (v: string) => v.replace(/\r\n?|\n/g, "\\n");
export const decodeLineBreaks = (v: string) => v.replace(/(\\r)?\\n/g, "\n");
