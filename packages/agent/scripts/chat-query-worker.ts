#!/usr/bin/env bun

import { Database } from "bun:sqlite";

import { isString } from "effect/Predicate";

/**
 * Runs one query for `lib/chat-query.ts`, which kills it when it runs too
 * long. argv is the snapshot file, then maxRows, maxCell and maxBytes; stdin
 * is the SQL; stdout is the answer as JSON. It imports almost nothing: it
 * starts under a memory limit that the whole `effect` package would not fit.
 */

/** argv before the worker's own: the runtime and this script. */
const OWN_ARGS = 2;
const [snapshotPath = "", maxRows, maxCell, maxBytes] =
  process.argv.slice(OWN_ARGS);
const limits = {
  maxBytes: Number(maxBytes),
  maxCell: Number(maxCell),
  maxRows: Number(maxRows),
};

/** More columns than any honest question needs; caps the memory a row takes. */
const MAX_COLUMNS = 40;
/** SQLite's page cache, in KiB (a negative cache_size). */
const CACHE_KIB = 16_384;

type Cell = ReturnType<
  ReturnType<Database["prepare"]>["values"]
>[number][number];

const shown = (value: Cell) => {
  if (value instanceof Uint8Array) {
    return `<blob ${value.length} bytes>`;
  }
  return isString(value) && value.length > limits.maxCell
    ? `${value.slice(0, limits.maxCell)}…`
    : value;
};

/** The rows that fit in `maxBytes` as JSON, in order. */
const fitting = (rows: readonly (readonly Cell[])[]) => {
  const kept: unknown[][] = [];
  let size = 0;
  for (const row of rows.slice(0, limits.maxRows)) {
    const cells = row.map(shown);
    size += JSON.stringify(cells).length + 1;
    if (size > limits.maxBytes) {
      break;
    }
    kept.push(cells);
  }
  return kept;
};

const answer = (db: Database, sql: string) => {
  // The wrapper is part of the guard: a statement that is not a SELECT, WITH
  // or VALUES is a syntax error inside it, and ATTACH would open any file.
  const statement = db.prepare(
    `SELECT * FROM (\n${sql}\n) LIMIT ${limits.maxRows + 1}`
  );
  if (statement.columnNames.length > MAX_COLUMNS) {
    return { error: `Select at most ${MAX_COLUMNS} columns.` };
  }
  const rows = statement.values();
  const kept = fitting(rows);
  if (kept.length === 0 && rows.length > 0) {
    return { error: "One row is too large: select fewer or shorter columns." };
  }
  return {
    columns: statement.columnNames,
    rows: kept,
    truncated: kept.length < rows.length,
  };
};

const sql = await Bun.stdin.text();
const db = new Database(snapshotPath, { readonly: true });
db.run("PRAGMA query_only = ON");
db.run(`PRAGMA cache_size = -${CACHE_KIB}`);
try {
  process.stdout.write(JSON.stringify(answer(db, sql)));
} catch (error) {
  process.stdout.write(
    JSON.stringify({
      error: error instanceof Error ? error.message : String(error),
    })
  );
} finally {
  db.close();
}
