import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Db, freshDb } from "../support/db";

const md = readFileSync(
  path.resolve(__dirname, "../../docs/architecture/ERD_ATTENDANCE.md"),
  "utf8",
);
const mermaid = /```mermaid\n([\s\S]*?)```/.exec(md)![1]!;
const TABLES = [
  "attendance_sessions",
  "attendance_session_history",
  "attendance_location_attestation_attempts",
  "attendance_qr_tokens",
  "attendance_session_roster_snapshots",
  "attendance_records",
  "attendance_record_history",
  "attendance_security_audit",
];
const TYPE: Record<string, string> = {
  uuid: "uuid",
  text: "text",
  integer: "integer",
  boolean: "boolean",
  bytea: "bytea",
  timestamptz: "timestamp with time zone",
};

interface ErdColumn {
  type: string;
  keys: string[];
}

function parseEntities() {
  const entities: Record<string, Record<string, ErdColumn>> = {};
  for (const m of mermaid.matchAll(/^\s{2}(\w+) \{\n([\s\S]*?)^\s{2}\}/gm)) {
    const cols: Record<string, ErdColumn> = {};
    for (const line of m[2]!
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)) {
      const [type, name, ...rest] = line.split(/\s+/);
      cols[name!] = { type: type!, keys: rest.join(" ").split(/[ ,]+/).filter(Boolean) };
    }
    entities[m[1]!] = cols;
  }
  return entities;
}

let db: Db;
beforeAll(async () => {
  db = await freshDb();
}, 60_000);

afterAll(async () => {
  if (db) await db.close();
});

describe("Attendance ERD matches the implemented database", () => {
  it("documents all attendance_private tables", () => {
    expect(Object.keys(parseEntities()).sort()).toEqual([...TABLES].sort());
  });

  it("columns, types, and single-column PK/FK/UK keys match the catalog", async () => {
    const entities = parseEntities();
    for (const table of TABLES) {
      const cols = await db.query<{ column_name: string; data_type: string }>(
        "select column_name, data_type from information_schema.columns where table_schema='attendance_private' and table_name=$1",
        [table],
      );
      const flags = await db.query<{ col: string; kind: string }>(
        `select a.attname col,
                case c.contype when 'p' then 'PK' when 'f' then 'FK' else 'UK' end kind
         from pg_constraint c
         join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
         where c.conrelid = ('attendance_private.' || $1)::regclass
           and (c.contype in ('p','f') or (c.contype = 'u' and array_length(c.conkey,1) = 1))
           and not (c.contype = 'p' and array_length(c.conkey,1) > 1)`,
        [table],
      );
      const actual: Record<string, ErdColumn> = {};
      for (const c of cols.rows) {
        actual[c.column_name] = {
          type: c.data_type,
          keys: [
            ...new Set(flags.rows.filter((f) => f.col === c.column_name).map((f) => f.kind)),
          ].sort(),
        };
      }
      const documented = Object.fromEntries(
        Object.entries(entities[table]!).map(([n, c]) => [
          n,
          { type: TYPE[c.type] ?? c.type, keys: [...c.keys].sort() },
        ]),
      );
      expect(documented, `table ${table}`).toEqual(actual);
    }
  });
});
