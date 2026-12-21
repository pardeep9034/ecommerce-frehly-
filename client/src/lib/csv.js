// RFC 4180 CSV -> one object per data row, keyed by the lower-cased header. Quoted fields may hold commas, line breaks
// and "" for a quote; cells are trimmed; blank rows, a trailing line break and Excel's UTF-8 BOM are dropped.
// Check: node src/lib/csv.check.js
export const parseCsvRecords = (text) => {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (src[i + 1] === '"') field += src[i++];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      rows.push([...row, field]);
      row = [];
      field = "";
    } else field += c;
  }
  if (quoted) throw new Error("A quoted field is never closed");
  if (field || row.length) rows.push([...row, field]);

  const [header = [], ...data] = rows.filter((cells) => cells.some((cell) => cell.trim() !== ""));
  const keys = header.map((cell) => cell.trim().toLowerCase());
  return data.map((cells) =>
    Object.fromEntries(keys.flatMap((key, i) => (key ? [[key, (cells[i] ?? "").trim()]] : [])))
  );
};
