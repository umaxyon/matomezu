import { Database } from "bun:sqlite"
import { expect, test } from "bun:test"
import { addGlossaries } from "../../scripts/m0382-add-glossaries"

const YARD = "library-backyard-@matomezu/taskboard:project-info"
const GLOSSARY = "@matomezu/project-glossary:project-glossary"

// 保管庫の表（pages・folders・entries・settings）だけを持つデータベースに、プロジェクト情報のブックを 3 冊置く:
// b1 は管理者ノートだけ、b2 は隠しページの用語集を持ち、b3 はバインダの中に用語集を持つ
function vault(): Database {
  const db = new Database(":memory:", { strict: true })
  db.run(`CREATE TABLE pages (id TEXT PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE folders (id TEXT PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE entries (id TEXT PRIMARY KEY, folder TEXT NOT NULL);
    CREATE TABLE settings (user TEXT PRIMARY KEY, body TEXT NOT NULL, updated_at TEXT NOT NULL);`)
  db.run(`INSERT INTO settings VALUES ('u', '{"@matomezu/base:lang":"matomezu:ja"}', 't')`)
  const page = (id: string, type: string, folder: string, extra: object = {}) => {
    db.run("INSERT INTO pages VALUES (?, ?, 1, 't')", [id, JSON.stringify({ kind: "page", id, type, ...extra })])
    db.run("INSERT INTO entries VALUES (?, ?)", [id, folder])
  }
  const folder = (id: string, body: object) =>
    db.run("INSERT INTO folders VALUES (?, ?, 1, 't')", [id, JSON.stringify({ id, ...body })])
  const book = (id: string) => ({
    kind: "book",
    id,
    workKey: { subject: "@matomezu/taskboard:project", id: `pr-${id}` },
  })
  folder(YARD, {
    folderRole: "backyard",
    backyard: "@matomezu/taskboard:project-info",
    lineup: [book("b1"), book("b2"), book("b3")],
  })
  folder("b1", {
    title: "P1",
    folderRole: "book",
    lineup: [
      { kind: "page", id: "n1" },
      { kind: "page", id: "r1" },
    ],
  })
  page("n1", "@matomezu/workroom-note:workroom-note", "b1", { which: "project-admin" })
  page("r1", "@matomezu/taskboard:release-notes", "b1")
  folder("b2", { title: "P2", folderRole: "book", lineup: [{ kind: "page", id: "g2" }] })
  page("g2", GLOSSARY, "b2", { hidden: true })
  folder("b3", { title: "P3", folderRole: "book", lineup: [{ kind: "binder", id: "d3" }] })
  folder("d3", { folderRole: "binder", pageType: GLOSSARY, lineup: [{ kind: "page", id: "g3" }] })
  page("g3", GLOSSARY, "d3")
  return db
}

const glossariesIn = (db: Database, book: string) =>
  db
    .query<{ body: string }, [string]>("SELECT p.body FROM pages p JOIN entries e ON e.id = p.id WHERE e.folder = ?")
    .all(book)
    .map(r => JSON.parse(r.body) as { type: string })
    .filter(p => p.type === GLOSSARY)

test("用語集の無いブックにだけ、隠しページで 1 枚をプロジェクトの管理者ノートのすぐ後ろに足し、ブックの版を上げる。2 回流しても 1 枚", () => {
  const db = vault()
  expect(addGlossaries(db, "2026-12-07T00:00:00.000Z")).toEqual(["b1"])
  const [added] = glossariesIn(db, "b1")
  expect(added).toMatchObject({ kind: "page", type: GLOSSARY, title: "プロジェクト用語集", hidden: true })
  const b1 = db.query<{ body: string; version: number }, []>("SELECT body, version FROM folders WHERE id = 'b1'").get()!
  expect(b1.version).toBe(2)
  expect(JSON.parse(b1.body).lineup).toEqual([
    { kind: "page", id: "n1" },
    { kind: "page", id: (added as unknown as { id: string }).id },
    { kind: "page", id: "r1" },
  ])
  expect(addGlossaries(db)).toEqual([])
  for (const book of ["b1", "b2"]) expect(glossariesIn(db, book)).toHaveLength(1)
  expect(glossariesIn(db, "b3")).toHaveLength(0)
  expect(glossariesIn(db, "d3")).toHaveLength(1)
})
