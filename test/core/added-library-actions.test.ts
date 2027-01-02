// 追加プラグインの、書庫が対象のアクション: コントロールセンターの library "all" で使え、許可スコープを "unknown" としか名乗らなくても、
// 認可ステップ・バックヤード・ゴミ箱の守りは、行った後の書庫の確かめで効く
import { expect, test } from "bun:test"
import { z } from "zod"
import { type Actor, USER } from "../../web/src/core/actor"
import { centerAllows } from "../../web/src/core/center-allows"
import type { ActionDef } from "../../web/src/core/def/action"
import type { ControlCenterDef } from "../../web/src/core/def/control-center"
import { removedEntry } from "../../web/src/core/entries"
import { type Folder, HOME_ID, type Library, TRASH_ID } from "../../web/src/core/folders"
import { backyardBreach } from "../../web/src/core/perform-library"
import { performIn, type World } from "../../web/src/core/perform-world"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { restoredEntry, trashedEntry } from "../../web/src/plugins/base/library/moves"
import { assemble, type Plugin, warningsOf } from "../../web/src/store/plugin"
import { YARD, yardCtx, yardWorld } from "../backyard"
import { DRAWING, drawingPage, testBook } from "../lineup"
import { CORE_CATALOG, libraryWith } from "../support"

const AI: Actor = { kind: "ai", workroom: { id: "r9" } }
const NOW = "2026-11-22T00:00:00.000Z"
const ACTION = "@ex/p:change"

// ホームにブック b2（ページ q1・q2）、バックヤードにワーカーブック b1（ページ p1）
function world(change: (l: Library) => unknown = l => l): World {
  const yard = yardWorld()
  const lib = libraryWith([
    testBook("b2", "two", [drawingPage("q1", { title: "一" }), drawingPage("q2", { title: "二" })]),
  ])
  const library = {
    pages: { ...yard.pages, ...lib.pages },
    folders: { ...lib.folders, ...yard.folders, [HOME_ID]: lib.folders[HOME_ID]! },
  }
  return { ...yard, ...(change(library) as Library) }
}

const withRows = (l: Library, rows: Record<string, object>): Library => ({
  ...l,
  folders: {
    ...l.folders,
    ...Object.fromEntries(Object.entries(rows).map(([id, row]) => [id, { ...l.folders[id], ...row } as Folder])),
  },
})
const lineupOf = (l: Library, id: string) => (l.folders[id]?.lineup ?? []) as readonly { id: string }[]

const actionOf = (over: object): Plugin =>
  ({
    id: "@ex/p",
    actions: [
      {
        id: ACTION,
        title: "@matomezu/base:Restore",
        aiDescription: "x",
        target: "library",
        permissionScope: "unknown",
        args: z.strictObject({}),
        run: (l: Library) => ({ next: l, result: {} }),
        ...over,
      },
    ],
  }) as unknown as Plugin
const assembled = (plugin: Plugin) => assemble(BUILTIN, [plugin], BUILTIN_CONTROL_CENTER).catalog

// 追加プラグインのアクションが、書庫を change で変える
function changed(change: (l: Library) => unknown, actor: Actor, at: World = world()) {
  const catalog = assembled(actionOf({ run: (l: Library) => ({ next: change(l), result: {} }) })).core
  return performIn(at, ACTION as never, {} as never, undefined, yardCtx(actor, { catalog }))
}

test("コントロールセンターが許すのは、書庫が対象なら library、種類が対象なら subjects、ほかは actions に並べた物。writes の種類も許されている必要がある", () => {
  const center = (over: object) => ({ id: "c", actions: [], ...over }) as unknown as ControlCenterDef
  const def = (target: string, over: object = {}) => ({ id: ACTION, target, ...over }) as unknown as ActionDef
  const ticket = "@matomezu/taskboard:ticket"
  expect(centerAllows(center({}), def("library"))).toBe(false)
  expect(centerAllows(center({ library: "all" }), def("library"))).toBe(true)
  expect(centerAllows(center({ library: "all", subjects: "all" }), def("settings"))).toBe(false)
  expect(centerAllows(center({ actions: [ACTION] }), def("settings"))).toBe(true)
  expect(centerAllows(center({ library: "all" }), def(ticket))).toBe(false)
  expect(centerAllows(center({ subjects: "all" }), def(ticket))).toBe(true)
  expect(centerAllows(center({ library: "all" }), def("library", { writes: [ticket] }))).toBe(false)
  expect(centerAllows(center({ library: "all", subjects: [ticket] }), def("library", { writes: [ticket] }))).toBe(true)
})

test("利用者の設定が対象のアクションは、追加プラグインが書くと warning W048 になる。書庫が対象の物と、ビルトインの物はならない", () => {
  const codes = (plugin: Plugin) =>
    warningsOf(assembled(plugin))
      .filter(w => w.code === "W048")
      .map(w => w.plugin)
  expect(codes(actionOf({ target: "settings", permissionScope: undefined }))).toEqual(["@ex/p"])
  expect(codes(actionOf({}))).toEqual([])
})

test("追加プラグインの書庫のアクションは使えて、ロック中のブックは、利用者も AI も変えられない", () => {
  const rename = (l: Library) => withRows(l, { b2: { title: "x" } })
  const locked = world(l => withRows(l as Library, { b2: { locked: true } }))
  for (const actor of [USER, AI]) {
    expect(changed(rename, actor).ok).toBe(true)
    expect(changed(rename, actor, locked)).toMatchObject({
      ok: false,
      reason: "denied",
      permission: "@matomezu/base:lock",
    })
  }
})

test("利用者でない者は、書庫ホームかフォルダの直下の物をゴミ箱に入れずに消せず、ゴミ箱の中の物を消すことも出すこともできない。利用者はできる", () => {
  const remove = (l: Library) => removedEntry(l, "b2")
  const restore = (l: Library) => restoredEntry(l, "b2", HOME_ID, CORE_CATALOG.systemFolders)
  const trashed = world(l => trashedEntry(l, "b2", NOW))
  for (const [change, at] of [
    [remove, world()],
    [remove, trashed],
    [restore, trashed],
  ] as const) {
    expect(changed(change, AI, at)).toMatchObject({ ok: false, reason: "refused", kind: "user-only" })
    expect(changed(change, USER, at).ok).toBe(true)
  }
  // ブックの外のバインダは、中のページを全部動かして空になったなら消えてよく、ページごとは消せない
  const bound = world(l => {
    const lib = l as Library
    const rows = withRows(lib, {
      n1: { folderRole: "binder", id: "n1", title: "綴じ", pageType: DRAWING, lineup: [{ kind: "page", id: "s1" }] },
      [HOME_ID]: { lineup: [...lineupOf(lib, HOME_ID), { kind: "binder", id: "n1" }] },
    })
    return {
      ...rows,
      pages: { ...lib.pages, s1: libraryWith([testBook("x", "x", [drawingPage("s1", { title: "三" })])]).pages.s1 },
    }
  })
  const emptied = (l: Library) => {
    const { n1: _, ...folders } = withRows(l, {
      b2: { lineup: [...lineupOf(l, "b2"), { kind: "page", id: "s1" }] },
      [HOME_ID]: { lineup: lineupOf(l, HOME_ID).filter(r => r.id !== "n1") },
    }).folders
    return { ...l, folders }
  }
  expect(changed(emptied, AI, bound)).toMatchObject({ ok: true })
  expect(changed(l => removedEntry(l, "n1"), AI, bound)).toMatchObject({ ok: false, kind: "user-only" })
  // ゴミ箱に入れるのと、ブックの中のページを消すのは、AI もできる
  expect(changed(l => trashedEntry(l, "b2", NOW), AI).ok).toBe(true)
  expect(changed(l => removedEntry(l, "q1"), AI).ok).toBe(true)
})

test("バックヤードのブックは、利用者も消せず、中と外の間では、ブックもページも動かせない。中のページは消せる", () => {
  const without = (l: Library, id: string, ref: string) => lineupOf(l, id).filter(r => r.id !== ref)
  const trashRow = (l: Library) => l.folders[TRASH_ID] ?? { folderRole: "trash", id: TRASH_ID, lineup: [] }
  const changes: Record<string, (l: Library) => unknown> = {
    remove: l => removedEntry(l, "b1"),
    out: l =>
      withRows(l, {
        [YARD]: { lineup: [] },
        [HOME_ID]: { lineup: [...lineupOf(l, HOME_ID), { kind: "book", id: "b1" }] },
      }),
    trash: l =>
      withRows(l, {
        [YARD]: { lineup: [] },
        [TRASH_ID]: { ...trashRow(l), lineup: [{ kind: "book", id: "b1", trashed: NOW, from: [HOME_ID] }] },
      }),
    pageOut: l =>
      withRows(l, { b1: { lineup: [] }, b2: { lineup: [...lineupOf(l, "b2"), { kind: "page", id: "p1" }] } }),
    pageIn: l =>
      withRows(l, {
        b1: { lineup: [...lineupOf(l, "b1"), { kind: "page", id: "q1" }] },
        b2: { lineup: without(l, "b2", "q1") },
      }),
    into: l =>
      withRows(l, {
        [HOME_ID]: { lineup: without(l, HOME_ID, "b2") },
        [YARD]: {
          lineup: [
            ...lineupOf(l, YARD),
            { kind: "book", id: "b2", workKey: { subject: "@matomezu/base:workroom", id: "r5" } },
          ],
        },
      }),
  }
  expect(changed(l => removedEntry(l, "p1"), USER).ok).toBe(true)
  for (const [name, change] of Object.entries(changes))
    expect([name, changed(change, USER)]).toMatchObject([name, { ok: false, reason: "refused", kind: "in-backyard" }])
})

test("画面の履歴の置き直しは、バックヤードに作ったブックを消してよい", () => {
  const was = world()
  const now = removedEntry(was, "b1") as Library
  const by = (over: object) => backyardBreach(CORE_CATALOG, { id: ACTION, ...over } as ActionDef, was, now)
  expect(by({ restores: true })).toBeNull()
  expect(by({})).not.toBeNull()
})
