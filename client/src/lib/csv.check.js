// Run: node client/src/lib/csv.check.js
import assert from "node:assert/strict";
import { parseCsvRecords } from "./csv.js";

assert.deepEqual(
  parseCsvRecords(String.fromCharCode(0xfeff) + 'Slug, Name ,Note\r\na,"Tom, ""red"", ripe",x\r\n\r\n,,\r\nb,"two\nlines",\r\n'),
  [
    { slug: "a", name: 'Tom, "red", ripe', note: "x" },
    { slug: "b", name: "two\nlines", note: "" },
  ],
  "BOM, CRLF, quotes, commas and line breaks in quotes, blank rows"
);
assert.deepEqual(parseCsvRecords("a,b\n1"), [{ a: "1", b: "" }], "short row, no trailing newline");
assert.deepEqual(parseCsvRecords("a,,b\n1,2,3"), [{ a: "1", b: "3" }], "a blank header column is dropped");
assert.deepEqual(parseCsvRecords(""), [], "empty file");
assert.throws(() => parseCsvRecords('a\n"open'), /never closed/);
console.log("csv.check.js: ok");
