// プロジェクトアーカイブ（タスクボードのプロジェクト）: アーカイブの範囲・インポートの下見・インポートで書く物
import { expect, test } from "bun:test"
import { type ArchiveScope, archiveScope } from "../../../web/src/core/archive"
import {
  booksUsingAssets,
  type ImportHere,
  importable,
  importPreview,
  importWrites,
  type StagedArchive,
  type StagedFound,
  type StagedRow,
  stagedBooks,
  stagedPages,
  stagedRecords,
  stagedScope,
} from "../../../web/src/core/archive-import"
import type { CoreCatalog } from "../../../web/src/core/core-catalog"
import { backyardIdOf } from "../../../web/src/core/folders"
import { importRetitles, withoutMissing } from "../../../web/src/core/mediator"
import { sourceOf } from "../../../web/src/core/record-source"
import { REMOVED, type RecordChange } from "../../../web/src/core/records"
import { PROJECT } from "../../../web/src/plugins/taskboard/project"
import { KEPT_RELEASE_NOTE } from "../../../web/src/plugins/taskboard/release-notes"
import { TICKET } from "../../../web/src/plugins/taskboard/ticket/ticket"
import { HISTORY } from "../../../web/src/plugins/taskboard/ticket-history"
import { CORE_CATALOG } from "../../support"
import { ai, board, completed, written } from "./board-world"

type World = ReturnType<ReturnType<typeof board>["world"]>

// アーカイブの中身（zip の archive.json の、画像のほか）
interface ArchiveFile {
  records: StagedRow[]
  books: ArchiveScope["books"]
  pages: { id: string; body: unknown }[]
  folders: { id: string; body: unknown }[]
  counters?: string[] // 番号の区切り
}

// 書庫 w から、範囲 scope の物を書き出したアーカイブ
const fileOf = (w: World, scope: ArchiveScope): ArchiveFile => ({
  records: scope.records.map(r => ({ ...r, body: w.records[r.subject]?.[r.id] })),
  books: scope.books,
  pages: scope.pages.map(p => ({ id: p, body: w.pages[p] })),
  folders: scope.folders.map(f => ({ id: f, body: w.folders[f] })),
})

// 常駐がするのと同じに（internal/server/archive_staged.go）、アーカイブ file のレコードを 1 件ずつ、ページをブックごとに確かめた物と、その結果
function stage(
  root: StagedArchive["root"],
  file: ArchiveFile,
  edits: Record<string, string> = {},
  catalog: CoreCatalog = CORE_CATALOG,
): { staged: StagedArchive; found: StagedFound } {
  const misfits: Record<string, number> = {}
  const missingPlugins = new Set<string>()
  const add = (found: StagedFound) => {
    for (const [kind, n] of Object.entries(found.misfits)) misfits[kind] = (misfits[kind] ?? 0) + n
    for (const o of found.missingPlugins) missingPlugins.add(o)
  }
  const keyOf = (r: { subject: string; id: string }) => `${r.subject}\n${r.id}`
  const keys = new Set(file.records.map(keyOf))
  const tables: Record<string, Record<string, unknown>> = {}
  const outside: StagedArchive["root"][] = []
  let rootBefore: unknown
  for (const r of file.records) {
    const { rows, found } = stagedRecords(catalog, root, edits, [r], k => keys.has(keyOf(k)))
    add(found)
    const [row] = rows
    tables[r.subject] = { ...tables[r.subject], [r.id]: row?.body }
    if (row?.before !== undefined) rootBefore = row.before
    if (row?.outside) outside.push({ subject: r.subject, id: r.id })
  }
  const { rows, found: books } = stagedBooks(file)
  add(books)
  // 小さなアーカイブのページは、ブックに入っている物も、どのブックにも入っていない物も、1 度にまとめて渡る
  const rowsOf = rows.flatMap(b => file.folders.filter(f => b.folders.includes(f.id)).map(f => f.body))
  add(stagedPages(catalog, file.pages, rowsOf))
  const staged: StagedArchive = {
    root,
    rootBefore,
    records: file.records.map(({ subject, id }) => ({ subject, id })),
    source: sourceOf(tables),
    outside,
    books: file.books,
    pages: file.pages.map(p => p.id),
    folders: file.folders,
    counters: file.counters ?? [],
    assets: 0,
  }
  add(stagedScope(catalog, staged))
  return { staged, found: { misfits, missingPlugins: [...missingPlugins] } }
}

const hereOf = (w: World): ImportHere => ({
  source: sourceOf(w.records),
  library: w,
  hasEntry: e => e in w.pages || e in w.folders,
  hasRecord: (subject, id) => w.records[subject]?.[id] !== undefined,
})

test("プロジェクトのアーカイブの範囲は、project-remove で消えるレコード・ページ・フォルダと同じ", () => {
  const b = completed()
  const id = b.project().id
  expect(b.user("story-add", { project: id, name: "s" }).ok).toBe(true)
  expect(b.user("ticket-body-updated", { ticket: b.t }).ok).toBe(true)
  expect(b.act(ai(b.admin), "release-note-write", { ticket: b.t, releaseNote: written("できた") }).ok).toBe(true)
  // 消したチケットから残したリリースノートの行も、プロジェクトと一緒に消えるので範囲に入る
  const t2 = b.ticket()
  expect(b.user("ticket-complete", {}, { record: t2 }).ok).toBe(true)
  expect(b.user("release-note-write", { ticket: t2, releaseNote: written("残す") }).ok).toBe(true)
  expect(b.user("ticket-remove", { releaseNoteLine: "keep" }, { record: t2 }).ok).toBe(true)
  expect(b.user("project-close", {}, { record: id }).ok).toBe(true)
  const before = b.world()
  const scope = archiveScope(CORE_CATALOG, sourceOf(before.records), before, { subject: PROJECT.id, id })
  if ("wrongShape" in scope) throw new Error(scope.wrongShape)
  const removed = b.user("project-remove", {}, { record: id })
  expect(removed.ok).toBe(true)
  const after = b.world()
  const gone = <T>(was: Record<string, T>, now: Record<string, T>) =>
    Object.keys(was)
      .filter(k => !(k in now))
      .sort()
  const goneRecords = Object.entries(before.records)
    .flatMap(([subject, rows]) => gone(rows, after.records[subject] ?? {}).map(r => `${subject} ${r}`))
    .sort()
  expect(scope.records.map(r => `${r.subject} ${r.id}`).sort()).toEqual(goneRecords)
  expect(scope.records.some(r => r.subject === KEPT_RELEASE_NOTE.id)).toBe(true)
  expect([...scope.pages].sort()).toEqual(gone(before.pages, after.pages))
  expect([...scope.folders].sort()).toEqual(gone(before.folders, after.folders))
  expect(scope.books.length).toBeGreaterThan(0)
})

// インポートの下見（core/archive-import.ts）: アーカイブの範囲で組んだアーカイブは、消した後の書庫にも、在るままの書庫（入れ替え）にも入れられる。
// プレフィクスのぶつかりは直せば消え、範囲の外の物・入っていないプラグインの物・今の物と重なる id は入れない

test("インポートの下見は、入れ替え・プレフィクスのぶつかり・範囲の外の物・入っていないプラグイン・重なる id を見分ける", () => {
  const b = completed()
  const id = b.project().id
  const { prefix, storyPrefix } = b.project()
  expect(b.user("story-add", { project: id, name: "s" }).ok).toBe(true)
  expect(b.act(ai(b.admin), "release-note-write", { ticket: b.t, releaseNote: written("できた") }).ok).toBe(true)
  const before = b.world()
  const scope = archiveScope(CORE_CATALOG, sourceOf(before.records), before, { subject: PROJECT.id, id })
  if ("wrongShape" in scope) throw new Error(scope.wrongShape)
  const file = fileOf(before, scope)
  const preview = (w: World, f: ArchiveFile = file, edits = {}) => {
    const { staged, found } = stage({ subject: PROJECT.id, id }, f, edits)
    return importPreview(CORE_CATALOG, hereOf(w), staged, found).preview
  }
  const replaced = preview(before)
  expect([replaced.replaces, replaced.collisions, replaced.misfits, importable(replaced)]).toEqual([true, 0, [], true])
  expect(replaced.nowCounts).toEqual(replaced.counts)
  expect(b.user("project-close", {}, { record: id }).ok).toBe(true)
  expect(b.user("project-remove", {}, { record: id }).ok).toBe(true)
  const after = b.world()
  const fresh = preview(after)
  expect([fresh.replaces, fresh.collisions, fresh.misfits, fresh.missingPlugins]).toEqual([false, 0, [], []])
  expect(fresh.counts[TICKET.id]).toBe(1)
  // 同じプレフィクスのプロジェクトが在れば、ぶつかる（直せば消える）
  expect(b.user("project-add", { name: "P", prefix, storyPrefix: "Z" }).ok).toBe(true)
  expect(preview(b.world()).conflicts).toEqual(["prefix"])
  expect(preview(b.world(), file, { prefix: "QQ-" }).conflicts).toEqual([])
  // 範囲の外のレコードと、入っていないプラグインの物
  const extra = (r: StagedRow) => preview(after, { ...file, records: [...file.records, r] })
  const other = { ...(before.records[TICKET.id]?.[b.t] as object), id: "x", project: "elsewhere" }
  expect(extra({ subject: TICKET.id, id: "x", body: other }).misfits).toEqual([{ kind: "scope", count: 1 }])
  expect(extra({ subject: "@ex/gone:thing", id: "y", body: { id: "y" } }).missingPlugins).toEqual(["@ex/gone"])
  // アーカイブに無いレコードを区切りに持つ番号
  expect(preview(after, { ...file, counters: [id] }).misfits).toEqual([])
  expect(preview(after, { ...file, counters: [id, "elsewhere"] }).misfits).toEqual([{ kind: "counter", count: 1 }])
  // 同じページを 2 冊が持つアーカイブは、2 冊目だけを、合わないブック 1 冊と数える
  const [first] = file.books
  const row = file.folders.find(f => f.id === first?.book)
  if (!first || !row) throw new Error("no book")
  const twin = { ...first, book: "twin" }
  const twins = {
    ...file,
    books: [...file.books, twin],
    folders: [...file.folders, { id: "twin", body: { ...(row.body as object), id: "twin" } }],
  }
  expect(preview(after, twins).misfits).toContainEqual({ kind: "book", count: 1 })
  // 2 冊目だけが持つページも、ページの形を確かめる
  const own = { id: "own", body: { id: "own", type: "no-such-type" } }
  const twinRow = row.body as { lineup: object[] }
  const twinsWithOwn = {
    ...twins,
    pages: [...file.pages, own],
    folders: [
      ...file.folders,
      { id: "twin", body: { ...twinRow, id: "twin", lineup: [...twinRow.lineup, { kind: "page", id: "own" }] } },
    ],
  }
  const { misfits } = preview(after, twinsWithOwn)
  expect(misfits).toContainEqual({ kind: "book", count: 1 })
  expect(misfits).toContainEqual({ kind: "page", count: 1 })
  // どのブックにも入っていないページも、ページの形を確かめる
  const loose = { ...file, pages: [...file.pages, { id: "loose", body: { id: "loose", type: "no-such-type" } }] }
  expect(preview(after, loose).misfits).toContainEqual({ kind: "page", count: 1 })
  // 今の物と重なるページの id
  const page = file.pages[0]?.id as string
  const clash = preview({
    ...after,
    pages: { ...after.pages, [page]: before.pages[page] as (typeof after.pages)[string] },
  })
  expect(clash.collisions).toBe(1)
  expect(storyPrefix).not.toBe("")
})

test("インポートで書く物は、今との差で入れ替え、ここに無いワークルームの担当を外し、入れ替えの在る無しが違えば断る", () => {
  const b = completed()
  const id = b.project().id
  const open = b.ticket()
  const before = b.world()
  const scope = archiveScope(CORE_CATALOG, sourceOf(before.records), before, { subject: PROJECT.id, id })
  if ("wrongShape" in scope) throw new Error(scope.wrongShape)
  const bodyOf = (subject: string, rid: string) => {
    const body = before.records[subject]?.[rid]
    // 担当: ここに在るワークルームと、ここに無いワークルーム
    return subject === TICKET.id && rid === open ? { ...(body as object), assignees: [b.admin, "gone-room"] } : body
  }
  const file = fileOf(before, scope)
  const { staged, found } = stage(
    { subject: PROJECT.id, id },
    { ...file, records: file.records.map(r => ({ ...r, body: bodyOf(r.subject, r.id) })) },
  )
  expect(staged.outside).toContainEqual({ subject: TICKET.id, id: open })
  const added = b.ticket()
  const here = hereOf(b.world())
  expect(importWrites(CORE_CATALOG, here, staged, found, false)).toBe("not-importable")
  const out = importWrites(CORE_CATALOG, here, staged, found, true)
  if (out === "not-importable") throw new Error("not importable")
  const { writes } = out
  const change = (rid: string) => writes.records.find(c => c.subject === TICKET.id && c.id === rid)?.record
  expect(change(added)).toBe(REMOVED)
  expect((change(open) as { assignees: string[] }).assignees).toEqual([b.admin])
  // 直さない物は、常駐がアーカイブの物をそのまま入れるので、書く物に並ばない
  expect(change(b.t)).toBeUndefined()
  // プロジェクト情報のブックは、バックヤードの並びに残る
  const book = scope.books[0]?.book as string
  const backyard = writes.folders.find(f => f.id === backyardIdOf(scope.books[0]?.backyard as string))?.row as {
    lineup: { id: string }[]
  }
  expect(backyard.lineup.some(r => r.id === book)).toBe(true)
  // 編集ロックとアノテーションのために、入れ替える今の範囲を返す
  expect(out.now?.records.some(k => k.id === added)).toBe(true)
})

test("アーカイブのレコードは書いた定義の版を持ち、入れるときに今の版へ移し替えて書く。定義より新しい版の物があれば入れない", () => {
  const b = completed()
  const id = b.project().id
  const before = b.world()
  const scope = archiveScope(CORE_CATALOG, sourceOf(before.records), before, { subject: PROJECT.id, id })
  if ("wrongShape" in scope) throw new Error(scope.wrongShape)
  const ticketDef = CORE_CATALOG.subjects.get(TICKET.id)
  if (!ticketDef) throw new Error("no ticket")
  // チケットの定義の版 2（版 1 → 2 で名前の後ろに「 (2)」を付ける）
  const catalog = {
    ...CORE_CATALOG,
    subjects: new Map(CORE_CATALOG.subjects).set(TICKET.id, {
      ...ticketDef,
      version: 2,
      migrate: { 1: (d: unknown) => ({ ...(d as object), name: `${(d as { name: string }).name} (2)` }) },
    }),
  }
  const stagedWith = (defVersion?: number) => {
    const file = fileOf(before, scope)
    const records = file.records.map(r => (r.subject === TICKET.id && defVersion ? { ...r, defVersion } : r))
    return stage({ subject: PROJECT.id, id }, { ...file, records }, {}, catalog)
  }
  const here = hereOf(b.world())
  const migrated = stagedWith()
  const out = importWrites(catalog, here, migrated.staged, migrated.found, true)
  if (out === "not-importable") throw new Error("not importable")
  const previewOf = (defVersion: number) => {
    const { staged, found } = stagedWith(defVersion)
    return importPreview(catalog, here, staged, found).preview
  }
  const nameOf = (r: unknown) => (r as { name?: string } | undefined)?.name
  const name = nameOf(before.records[TICKET.id]?.[b.t])
  expect(nameOf(migrated.staged.source.byId(TICKET.id, b.t))).toBe(`${name} (2)`)
  expect(previewOf(2).misfits).toEqual([])
  const newer = previewOf(3)
  expect([newer.misfits.map(m => m.kind), importable(newer)]).toEqual([[TICKET.id], false])
})

test("withoutMissing は、書き込みにもここにも無い物を指すのだけを外し、外すと消える物は REMOVED", () => {
  const b = completed()
  const w = b.world()
  const source = sourceOf(w.records)
  const ticket = w.records[TICKET.id]?.[b.t] as { assignees: string[] }
  const out = (c: RecordChange, written: ReadonlyMap<string, RecordChange> = new Map()) => {
    const got = withoutMissing(CORE_CATALOG, source, written, c)
    if ("wrongShape" in got) throw new Error(got.wrongShape)
    return got.record
  }
  const asTicket = (assignees: string[], name = "t") => ({
    subject: TICKET.id,
    id: b.t,
    record: { ...ticket, assignees, name },
  })
  // ここに在るワークルームは残し、無いワークルームは外す
  expect((out(asTicket([b.admin, "gone"])) as { assignees: string[] }).assignees).toEqual([b.admin])
  // 指していない字（名前）は外さない
  const named = asTicket([b.admin], "gone")
  expect(out(named)).toBe(named.record)
  // 同じ書き込みに在る先は外さない
  const room = { subject: "@matomezu/base:workroom", id: "new-room", record: {} }
  const withRoom = asTicket([b.admin, "new-room"])
  expect(out(withRoom, new Map([[`${room.subject}\n${room.id}`, room]]))).toBe(withRoom.record)
  // 外すと消える物（無いチケットの履歴）は REMOVED
  const [hid, history] = Object.entries(w.records[HISTORY.id] ?? {})[0] ?? []
  expect(hid).toBeDefined()
  expect(out({ subject: HISTORY.id, id: hid as string, record: { ...(history as object), ticket: "nope" } })).toBe(
    REMOVED,
  )
})

test("インポートでプレフィクスを直すと、そのプロジェクトのチケットのワーカーブックの名前を直す（onImport）", () => {
  const b = completed()
  const w = b.world()
  const project = b.project()
  const after = { ...project, prefix: "QQ" }
  const source = sourceOf({ ...w.records, [PROJECT.id]: { ...w.records[PROJECT.id], [project.id]: after } })
  const change = { subject: PROJECT.id, id: project.id, before: project, after }
  const got = importRetitles(CORE_CATALOG, source, change)
  if ("refused" in got) throw new Error(got.refused)
  expect(got.map(r => [r.key.id, r.title.startsWith("QQ")])).toEqual([[b.t, true]])
  // プレフィクスが同じなら直さない
  expect(importRetitles(CORE_CATALOG, source, { ...change, before: after })).toEqual([])
})

test("インポートでプレフィクスを直すと、入れるチケットのワーカーブックの名前も直して書く", () => {
  const b = board({ history: true })
  const room = b.room("admin")
  const t = b.ticket()
  expect(b.user("ticket-update", { assignees: [room], makeCurrent: true }, { record: t }).ok).toBe(true)
  expect(b.act(ai(room), "@matomezu/base:worker-page-add", { type: "@matomezu/markdown:markdown" }).ok).toBe(true)
  const w = b.world()
  const id = b.project().id
  const scope = archiveScope(CORE_CATALOG, sourceOf(w.records), w, { subject: PROJECT.id, id })
  if ("wrongShape" in scope) throw new Error(scope.wrongShape)
  const book = scope.books.find(k => k.workKey.id === t)?.book as string
  expect((w.folders[book] as { title: string }).title).toBe("T-0001")
  const { staged, found } = stage({ subject: PROJECT.id, id }, fileOf(w, scope), { prefix: "QQ-" })
  const here = hereOf(w)
  const out = importWrites(CORE_CATALOG, here, staged, found, true)
  if (out === "not-importable") throw new Error("not importable")
  expect((out.writes.folders.find(f => f.id === book)?.row as { title?: string } | undefined)?.title).toBe("QQ-0001")
})

test("画像を指すレコードのあるブックは、結び付くエントリ（バインダも）を中に持つブックで答える", () => {
  const image = "a".repeat(64)
  const catalog = {
    pageTypes: new Map([["x:page", { assetsOf: (p: { image?: string }) => (p.image ? [p.image] : []) }]]),
    subjects: new Map([
      [
        "x:bound",
        {
          boundEntry: "at",
          keys: { at: { of: (r: { at: string }) => r.at }, other: { of: () => "b3" } },
          assetsOf: () => [image],
        },
      ],
      ["x:free", { keys: { at: { of: () => "b3" } }, assetsOf: () => [image] }],
    ]),
  } as unknown as CoreCatalog
  const folder = (id: string, title: string, lineup: { kind: string; id: string }[]) => ({
    id,
    body: { id, title, lineup },
  })
  const staged = {
    books: ["b1", "b2", "b3"].map(book => ({ backyard: "x", workKey: { subject: "x", id: book }, book })),
    folders: [
      folder("b1", "One", [{ kind: "folder", id: "binder" }]),
      folder("binder", "Binder", []),
      folder("b2", "Two", [{ kind: "page", id: "p" }]),
      folder("b3", "Three", []),
    ],
  } as unknown as StagedArchive
  const pointing = {
    records: [
      { subject: "x:bound", body: { at: "binder" } },
      { subject: "x:free", body: {} },
    ],
    pages: [{ id: "p", body: { type: "x:page", image } }],
  }
  expect(booksUsingAssets(catalog, staged, pointing, [image])).toEqual(["One", "Two"])
  expect(booksUsingAssets(catalog, staged, pointing, ["b".repeat(64)])).toEqual([])
})
