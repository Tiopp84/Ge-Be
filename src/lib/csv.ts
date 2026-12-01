/**
 * Parser & serializer CSV chuẩn RFC 4180:
 * - Bỏ BOM UTF-8 (từ Excel)
 * - Hỗ trợ ngoặc kép "...", escape ""
 * - Hỗ trợ CRLF / LF
 */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/u, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r") {
      if (text[i + 1] === "\n") i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

export function parseCsvObjects(input: string): {
  headers: string[];
  records: Array<{ rowNumber: number; values: Record<string, string> }>;
} {
  const matrix = parseCsv(input);
  if (matrix.length === 0) return { headers: [], records: [] };

  const headers = matrix[0].map((h) => h.trim());
  const records: Array<{ rowNumber: number; values: Record<string, string> }> = [];

  for (let i = 1; i < matrix.length; i += 1) {
    const cells = matrix[i];
    const values: Record<string, string> = {};
    for (let c = 0; c < headers.length; c += 1) {
      const key = headers[c];
      if (!key) continue;
      values[key] = (cells[c] ?? "").trim();
    }
    records.push({ rowNumber: i + 1, values });
  }

  return { headers, records };
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/u.test(value)) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

export function stringifyCsv(headers: string[], rows: string[][]): string {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((r) => r.map((cell) => escapeCsvCell(cell ?? "")).join(",")),
  ];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
