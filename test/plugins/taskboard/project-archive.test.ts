// プロジェクトアーカイブ（タスクボードのプロジェクト）: アーカイブの範囲・インポートの下見・インポートで書く物
import { expect, test } from "bun:test"
import { archiveScope } from "../../../web/src/core/archive"
import {
  type ImportHere,
  importable,
  importPreview,
  importWrites,
  type StagedArchive,
} from "../../../web/src/core/archive-import"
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
  const staged: StagedArchive = {
    root: { subject: PROJECT.id, id },
    records: scope.records.map(r => ({ ...r, body: before.records[r.subject]?.[r.id] })),
    books: scope.books,
    pages: scope.pages.map(p => ({ id: p, body: before.pages[p] })),
    folders: scope.folders.map(f => ({ id: f, body: before.folders[f] })),
    counters: Object.entries(before.counters ?? {}).flatMap(([subject, scopes]) =>
      Object.entries(scopes).flatMap(([s, next]) => (s === id ? [{ subject, scope: s, next }] : [])),
    ),
    assets: [],
  }
  const hereOf = (w: ReturnType<typeof b.world>): ImportHere => ({
    source: sourceOf(w.records),
    library: w,
    hasEntry: e => e in w.pages || e in w.folders,
  })
  const preview = (w: ReturnType<typeof b.world>, s: StagedArchive = staged, edits = {}) =>
    importPreview(CORE_CATALOG, hereOf(w), s, edits)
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
  expect(preview(b.world(), staged, { prefix: "QQ-" }).conflicts).toEqual([])
  // 範囲の外のレコードと、入っていないプラグインの物
  const extra = (r: StagedArchive["records"][number]) => preview(after, { ...staged, records: [...staged.records, r] })
  const other = { ...(before.records[TICKET.id]?.[b.t] as object), id: "x", project: "elsewhere" }
  expect(extra({ subject: TICKET.id, id: "x", body: other }).misfits).toEqual([{ kind: "scope", count: 1 }])
  expect(extra({ subject: "@ex/gone:thing", id: "y", body: { id: "y" } }).missingPlugins).toEqual(["@ex/gone"])
  expect(staged.counters.length).toBeGreaterThan(0)
  const counter = { subject: TICKET.id, scope: "elsewhere", next: 1 }
  expect(preview(after, { ...staged, counters: [counter] }).misfits).toEqual([{ kind: "counter", count: 1 }])
  // 今の物と重なるページの id
  const page = staged.pages[0]?.id as string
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
  const staged: StagedArchive = {
    root: { subject: PROJECT.id, id },
    records: scope.records.map(r => ({ ...r, body: bodyOf(r.subject, r.id) })),
    books: scope.books,
    pages: scope.pages.map(p => ({ id: p, body: before.pages[p] })),
    folders: scope.folders.map(f => ({ id: f, body: before.folders[f] })),
    counters: [],
    assets: [],
  }
  const added = b.ticket()
  const w = b.world()
  const here: ImportHere = { source: sourceOf(w.records), library: w, hasEntry: e => e in w.pages || e in w.folders }
  expect(importWrites(CORE_CATALOG, here, staged, {}, false)).toBe("not-importable")
  const out = importWrites(CORE_CATALOG, here, staged, {}, true)
  if (out === "not-importable") throw new Error("not importable")
  const change = (rid: string) => out.records.find(c => c.subject === TICKET.id && c.id === rid)?.record
  expect(change(added)).toBe(REMOVED)
  expect((change(open) as { assignees: string[] }).assignees).toEqual([b.admin])
  expect(change(b.t)).toEqual(before.records[TICKET.id]?.[b.t])
  // プロジェクト情報のブックは、バックヤードの並びに残る
  const book = scope.books[0]?.book as string
  const backyard = out.folders.find(f => f.id === backyardIdOf(scope.books[0]?.backyard as string))?.row as {
    lineup: { id: string }[]
  }
  expect(backyard.lineup.some(r => r.id === book)).toBe(true)
  expect(out.cleared.records.some(k => k.id === added)).toBe(true)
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
  const stagedWith = (defVersion?: number): StagedArchive => ({
    root: { subject: PROJECT.id, id },
    records: scope.records.map(r => ({
      ...r,
      body: before.records[r.subject]?.[r.id],
      ...(r.subject === TICKET.id && defVersion ? { defVersion } : {}),
    })),
    books: scope.books,
    pages: scope.pages.map(p => ({ id: p, body: before.pages[p] })),
    folders: scope.folders.map(f => ({ id: f, body: before.folders[f] })),
    counters: [],
    assets: [],
  })
  const w = b.world()
  const here: ImportHere = { source: sourceOf(w.records), library: w, hasEntry: e => e in w.pages || e in w.folders }
  const out = importWrites(catalog, here, stagedWith(), {}, true)
  if (out === "not-importable") throw new Error("not importable")
  const nameOf = (r: unknown) => (r as { name?: string } | undefined)?.name
  const name = nameOf(before.records[TICKET.id]?.[b.t])
  expect(nameOf(out.records.find(c => c.subject === TICKET.id && c.id === b.t)?.record)).toBe(`${name} (2)`)
  expect(importPreview(catalog, here, stagedWith(2), {}).misfits).toEqual([])
  const newer = importPreview(catalog, here, stagedWith(3), {})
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
  const staged: StagedArchive = {
    root: { subject: PROJECT.id, id },
    records: scope.records.map(r => ({ ...r, body: w.records[r.subject]?.[r.id] })),
    books: scope.books,
    pages: scope.pages.map(p => ({ id: p, body: w.pages[p] })),
    folders: scope.folders.map(f => ({ id: f, body: w.folders[f] })),
    counters: [],
    assets: [],
  }
  const here: ImportHere = { source: sourceOf(w.records), library: w, hasEntry: e => e in w.pages || e in w.folders }
  const out = importWrites(CORE_CATALOG, here, staged, { prefix: "QQ-" }, true)
  if (out === "not-importable") throw new Error("not importable")
  expect((out.folders.find(f => f.id === book)?.row as { title?: string } | undefined)?.title).toBe("QQ-0001")
})
