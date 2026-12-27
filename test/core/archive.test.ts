// アーカイブの範囲（core/archive.ts の archiveScope）: 元のレコードと、それを完全に消すと一緒に消えるレコード・バックヤードのブックとその中の物・
// そのブックに結び付くレコードを返す。ほかのレコードのもの・値を直されるだけのレコードは入れない
import { expect, test } from "bun:test"
import { z } from "zod"
import { archiveScope } from "../../web/src/core/archive"
import type { CoreCatalog } from "../../web/src/core/core-catalog"
import { checkCoreCatalog } from "../../web/src/core/core-catalog-check"
import type { SubjectDef } from "../../web/src/core/def/subject"
import { backyardIdOf } from "../../web/src/core/folders"
import { sourceOf } from "../../web/src/core/record-source"
import { REMOVED } from "../../web/src/core/records"
import { BUILTIN } from "../../web/src/plugins"
import { assemble, type Plugin } from "../../web/src/store/plugin"
import { BUILTIN_PARTS } from "../support"

// プロジェクト（project）・プロジェクトのチケット（ticket。プロジェクトが消えると消える）・チケットを当てた部屋（room。チケットが消えると外すだけ）・
// ブックに結び付く控え（receipt。ブックが消えると消える）
const ID = z.strictObject({ id: z.string() })
const TICKET = {
  id: "ticket",
  record: z.strictObject({ id: z.string(), project: z.string() }),
  keys: { project: { type: "text", of: (t: { project: string }) => t.project } },
  boundRecords: [
    {
      subject: "project",
      reads: (gone: string) => ({ where: [{ key: "project", eq: gone }] }),
      without: () => REMOVED,
    },
  ],
}
const ROOM = {
  id: "room",
  record: z.strictObject({ id: z.string(), ticket: z.string().optional() }),
  boundRecords: [{ subject: "ticket", reads: () => ({ id: "r" }), without: () => ({ id: "r" }) }],
}
const RECEIPT = {
  id: "receipt",
  record: z.strictObject({ id: z.string(), book: z.string() }),
  keys: { book: { type: "text", of: (r: { book: string }) => r.book } },
  boundEntry: "book",
}
const CATALOG = {
  subjects: new Map<string, unknown>([
    ["project", { id: "project", record: ID }],
    ["ticket", TICKET],
    ["room", ROOM],
    ["receipt", RECEIPT],
  ]),
  backyards: new Map([["y", {}]]),
} as unknown as CoreCatalog
const RECORDS = {
  project: { a: { id: "a" }, b: { id: "b" } },
  ticket: { t1: { id: "t1", project: "a" }, t2: { id: "t2", project: "b" } },
  room: { r: { id: "r", ticket: "t1" } },
  receipt: { c1: { id: "c1", book: "k1" }, c2: { id: "c2", book: "k2" } },
}
// バックヤード y に、チケット t1・t2 のブック k1・k2 が在り、k1 はページ p1 とバインダ n1（中にページ p2）を持つ
const LIBRARY = {
  folders: {
    [backyardIdOf("y")]: {
      folderRole: "backyard",
      id: backyardIdOf("y"),
      backyard: "y",
      lineup: [
        { kind: "book", id: "k1", workKey: { subject: "ticket", id: "t1" } },
        { kind: "book", id: "k2", workKey: { subject: "ticket", id: "t2" } },
      ],
    },
    k1: {
      folderRole: "book",
      id: "k1",
      lineup: [
        { kind: "page", id: "p1" },
        { kind: "binder", id: "n1" },
      ],
    },
    n1: { folderRole: "binder", id: "n1", lineup: [{ kind: "page", id: "p2" }] },
    k2: { folderRole: "book", id: "k2", lineup: [{ kind: "page", id: "p3" }] },
  },
} as never

test("元のレコードと、一緒に消えるレコード・ブックとその中の物・ブックに結び付くレコードを返す", () => {
  expect(archiveScope(CATALOG, sourceOf(RECORDS), LIBRARY, { subject: "project", id: "a" })).toEqual({
    records: [
      { subject: "project", id: "a" },
      { subject: "ticket", id: "t1" },
      { subject: "receipt", id: "c1" },
    ],
    books: [{ backyard: "y", workKey: { subject: "ticket", id: "t1" }, book: "k1" }],
    pages: ["p1", "p2"],
    folders: ["k1", "n1"],
  })
})

test("ほかのプロジェクトの物と、値を直されるだけのレコード（部屋）は入れない", () => {
  const out = archiveScope(CATALOG, sourceOf(RECORDS), LIBRARY, { subject: "project", id: "a" })
  if ("wrongShape" in out) throw new Error(out.wrongShape)
  expect(out.records.map(r => r.id)).not.toContain("t2")
  expect(out.records.map(r => r.subject)).not.toContain("room")
  expect(out.pages).not.toContain("p3")
})

test("アーカイブの元になる種類は、boundEntry も boundRecords も書かない（書けば E165）", () => {
  const root = BUILTIN_PARTS.subjects.find(s => s.archive !== undefined)
  if (!root) throw new Error("no subject with archive")
  const codesWith = (changed: SubjectDef) =>
    checkCoreCatalog({
      ...BUILTIN_PARTS,
      subjects: BUILTIN_PARTS.subjects.map(s => (s === root ? changed : s)),
    } as never)
      .map(p => p.code)
      .filter(c => c === "E165")
  expect(codesWith(root)).toEqual([])
  expect(codesWith({ ...root, boundRecords: [] } as unknown as SubjectDef)).toEqual(["E165"])
})

test("archive は、ビルトインプラグインだけが書ける（追加プラグインが書けば E343）", () => {
  const root = BUILTIN_PARTS.subjects.find(s => s.archive !== undefined)
  const extra = { id: "@ex/keep", subjects: [{ ...root, id: "@ex/keep:box" }] } as unknown as Plugin
  expect(() => assemble(BUILTIN, [extra])).toThrow("E343")
})

test("納品の承認付きのシートを開ける名乗り（writesDelivery）は、ビルトインプラグインだけが書ける（追加プラグインが書けば E470）", () => {
  const action = BUILTIN_PARTS.actions.find(a => a.writesDelivery)
  if (!action) throw new Error("no action writes delivery")
  const { aiJoinedHint: _, ...rest } = action
  const plugin = { id: "@ex/keep", actions: [{ ...rest, id: "@ex/keep:ask" }] } as unknown as Plugin
  expect(() => assemble(BUILTIN, [plugin])).toThrow("E470")
})

test("運搬ファイルの口（carryFilesOf・carryFiles）は、ビルトインプラグインだけが書ける（追加プラグインが書けば E468）", () => {
  const subject = BUILTIN_PARTS.subjects.find(s => s.carryFilesOf !== undefined)
  const action = BUILTIN_PARTS.actions.find(a => a.carryFiles !== undefined)
  if (!subject || !action) throw new Error("no definition with carry files")
  const withSubject = { id: "@ex/keep", subjects: [{ ...subject, id: "@ex/keep:box" }] } as unknown as Plugin
  const withAction = { id: "@ex/keep", actions: [{ ...action, id: "@ex/keep:put" }] } as unknown as Plugin
  expect(() => assemble(BUILTIN, [withSubject])).toThrow("E468")
  expect(() => assemble(BUILTIN, [withAction])).toThrow("E468")
})
