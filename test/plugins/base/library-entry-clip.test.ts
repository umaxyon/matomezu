// 書庫のコピーと貼り付け（library/entry-clip.ts）: コピーは物を名指す写しを matomezuクリップ置き場と OS のクリップボードに置き、貼り付けはそのとき在る物を entry-duplicate で写す。
// 入れられる行（フォルダ・ブック・バインダ）ならその末尾へ、ページの行ならそのすぐ後ろへ。写す先とバックヤードの決まりは entry-duplicate-into.test.ts

import { expect, test } from "bun:test"
import { NO_PAGE } from "../../../web/src/core/book"
import type { CommandId } from "../../../web/src/core/catalog"
import { NO_STATE } from "../../../web/src/core/def/plugin-state"
import { backyardIdOf, type Folders, HOME_ID, TRASH_ID } from "../../../web/src/core/folders"
import { readerOf, sourceOf } from "../../../web/src/core/record-source"
import type { Records } from "../../../web/src/core/records"
import { CLIPBOARD_KEYS } from "../../../web/src/host-client/window-io"
import { TICKETS_HISTORY } from "../../../web/src/plugins/base/library/backyards"
import { LIBRARY_ENTRY_COPY, LIBRARY_ENTRY_PASTE } from "../../../web/src/plugins/base/library/entry-clip"
import { ENTRY_DUPLICATE } from "../../../web/src/plugins/base/library/entry-duplicate"
import { libraryShownReadsOf } from "../../../web/src/plugins/base/library/shown-rows"
import { LIBRARY_PICKED } from "../../../web/src/plugins/base/library/state"
import { deskBookRowId, deskEntryRowId } from "../../../web/src/plugins/base/library/workdesk-rows"
import { PARTICIPANT } from "../../../web/src/plugins/base/participant"
import { WORKROOM } from "../../../web/src/plugins/base/participant/workroom"
import { entriesIn } from "../../../web/src/plugins/base/utils/entries-in"
import { isEnabled, isShown } from "../../../web/src/store/commands"
import { DRAWING, drawingPage, testBook } from "../../lineup"
import { CORE_CATALOG, newStore } from "../../support"

const HOST = "http://localhost:1"
const SCOPES = ["@matomezu/base:library-contents", "@matomezu/base:library"]

// 書庫ホーム > ブック b1（p1「一枚」・p2）・ブック b2（q1）
function setup() {
  const store = newStore({
    books: [
      testBook("b1", "一", [{ ...drawingPage("p1"), title: "一枚" }, drawingPage("p2")]),
      testBook("b2", "二", [drawingPage("q1")]),
    ],
    clipboardEventOf: key => CLIPBOARD_KEYS[key],
  })
  const { state, actions } = store
  const center = state.getState().window.screens.find(s => s.stages === undefined)?.id as string
  actions.makeScreenCurrent(center)
  const run = (id: string, args?: unknown) =>
    (actions.command as (at: string, id: string, ...args: unknown[]) => boolean)(
      center,
      `@matomezu/base:${id}`,
      ...(args === undefined ? [] : [args]),
    )
  const ids = (into: string) => entriesIn(state.getState().folders, into).map(r => r.id)
  const shown = (id: string, named?: unknown) =>
    isShown(store, state.getState(), center, `@matomezu/base:${id}` as CommandId, named)
  const enabled = (id: string, named?: unknown) =>
    isEnabled(store, state.getState(), center, `@matomezu/base:${id}` as CommandId, named)
  const pageTitle = (id: string) => state.getState().pages[id]?.title
  const pick = (entry: string) => store.setPluginState(LIBRARY_PICKED.id, center, entry)
  return { store, center, run, ids, shown, enabled, pageTitle, pick }
}

// クリップボードのイベントが運ぶ物
const transfer = () => {
  const data = new Map<string, string>()
  return {
    data,
    getData: (format: string) => data.get(format) ?? "",
    setData: (format: string, value: string) => void data.set(format, value),
    files: [],
  }
}

test("右クリックのコピーのあと、ブックの行の貼り付けはその末尾に、ページの行の貼り付けはそのすぐ後ろに写す", () => {
  const { run, ids, enabled, shown } = setup()
  expect(shown("library-entry-copy", { entry: "p1" })).toBe(true)
  expect(shown("library-entry-copy", { entry: HOME_ID })).toBe(false) // 書庫ホーム・フォルダはコピーしない
  expect(enabled("library-entry-paste", { entry: "b2" })).toBe(false) // まだ何もコピーしていない
  expect(run("library-entry-copy", { entry: "p1" })).toBe(true)
  expect(enabled("library-entry-paste", { entry: "b2" })).toBe(true)
  expect(run("library-entry-paste", { entry: "b2" })).toBe(true)
  expect(ids("b2")).toHaveLength(2)
  expect(ids("b2")[0]).toBe("q1")
  expect(run("library-entry-paste", { entry: "p1" })).toBe(true)
  const inB1 = ids("b1")
  expect(inB1).toHaveLength(3)
  expect(inB1[0]).toBe("p1")
  expect(inB1[2]).toBe("p2")
})

test("貼り付けは、貼るときに在る物を写す（コピーのあとに変えた名前で写る）。何も無い所のメニューの貼り付けは、そのフォルダの末尾へ", () => {
  const { store, run, ids, pageTitle } = setup()
  run("library-entry-copy", { entry: "p1" })
  const perform = store.actions.perform as (id: string, args: unknown) => { ok: boolean }
  expect(perform("@matomezu/base:entry-rename", { entry: "p1", title: "改めた" }).ok).toBe(true)
  run("library-entry-paste", { entry: "b2" })
  expect(pageTitle(ids("b2")[1] as string)).toBe("改めた")
  run("library-entry-copy", { entry: "b2" })
  expect(run("library-entry-paste", { folder: HOME_ID })).toBe(true)
  expect(ids(HOME_ID)).toHaveLength(3)
})

test("Ctrl+C・Ctrl+V はクリップボードのイベントで写しを運び、選んでいる行に貼る。名前を文字としても書く", () => {
  const from = setup()
  from.pick("p1")
  expect(from.store.actions.pressKey("Mod+C", SCOPES)).toBe("waits")
  const carried = transfer()
  expect(from.store.clipboardEvent("copy", carried, HOST)).toBe(true)
  expect(carried.data.get("text/plain")).toBe("一枚")

  const to = setup()
  to.pick("b2")
  expect(to.store.actions.pressKey("Mod+V", SCOPES)).toBe("waits")
  expect(to.store.clipboardEvent("paste", carried, HOST)).toBe(true)
  expect(to.ids("b2")).toHaveLength(2)
  expect(to.enabled("library-entry-paste", { entry: "b1" })).toBe(true) // matomezuクリップ置き場にも置く
})

test("ほかの常駐でコピーした物はトーストで断る", () => {
  const from = setup()
  from.pick("p1")
  from.store.actions.pressKey("Mod+C", SCOPES)
  const carried = transfer()
  from.store.clipboardEvent("copy", carried, "http://other:1")

  const to = setup()
  to.pick("b2")
  to.store.actions.pressKey("Mod+V", SCOPES)
  expect(to.store.clipboardEvent("paste", carried, HOST)).toBe(true)
  expect(to.ids("b2")).toEqual(["q1"])
  expect(to.store.state.getState().toasts).toHaveLength(1)
})

test("中へ入れられない物を入れ物の行に貼ると、その行のすぐ後ろに写す（ブックの行にブック・バインダの行にそのバインダ）", () => {
  const { run, ids } = setup()
  run("library-entry-copy", { entry: "b1" })
  expect(run("library-entry-paste", { entry: "b2" })).toBe(true)
  expect(ids("b2")).toEqual(["q1"])
  const home = ids(HOME_ID)
  expect(home.indexOf("b2") + 1).toBe(home.length - 1) // b2 のすぐ後ろ（並びの最後）
  expect(home).toHaveLength(3)
  // ブックを写した行にもう一度貼っても、その中でなく後ろへ
  run("library-entry-copy", { entry: "b2" })
  expect(run("library-entry-paste", { entry: "b2" })).toBe(true)
  expect(ids("b2")).toEqual(["q1"])
  expect(ids(HOME_ID)).toHaveLength(4)
})

test("キーの貼り付けをクリップボードのイベントの外で呼べば、matomezuクリップ置き場の物を貼る", () => {
  const { run, ids } = setup()
  run("library-entry-copy", { entry: "p1" })
  expect(run("library-entry-paste-clipboard", { entry: "b2" })).toBe(true)
  expect(ids("b2")).toHaveLength(2)
})

test("ゴミ箱の何も無い所・ゴミ箱の中の行には、貼り付けを出さない", () => {
  const { store, run, shown } = setup()
  run("library-entry-copy", { entry: "p1" })
  const perform = store.actions.perform as (id: string, args: unknown) => { ok: boolean }
  expect(perform("@matomezu/base:entry-trash", { entry: "b2" }).ok).toBe(true)
  expect(shown("library-entry-paste", { folder: TRASH_ID })).toBe(false)
  expect(shown("library-entry-paste", { entry: "b2" })).toBe(false)
  expect(shown("library-entry-paste", { folder: HOME_ID })).toBe(true)
})

// 作業机の下に映したワーカーブック: 行の id は実の物の id でないので、コピーと貼り付けは実の物に読み替える
test("作業机の下のワーカーブックの中の行をコピーし、ワーカーブックの行に貼り付けると、実のブックへ写す", () => {
  const room = { id: "r2", name: "二", bird: "@matomezu/base:bird-kind-suzume", createdAt: "2026-11-01T00:00:00Z" }
  const joined = {
    id: "p2",
    state: "joined",
    ai: "claude",
    model: "m",
    env: "e",
    sessionName: "",
    link: "l-p2",
    workroom: "r2",
    requestedAt: "2026-11-01T00:00:00Z",
    joinedAt: "2026-11-23T01:00:00Z",
  }
  const yard = backyardIdOf(TICKETS_HISTORY.id)
  const folders = {
    [yard]: {
      folderRole: "backyard",
      id: yard,
      backyard: TICKETS_HISTORY.id,
      lineup: [{ kind: "book", id: "wb", workKey: { subject: WORKROOM.id, id: "r2" } }],
    },
    wb: { folderRole: "book", id: "wb", title: "二", lineup: [{ kind: "page", id: "wp" }] },
  } as unknown as Folders
  const read = readerOf(
    CORE_CATALOG,
    sourceOf({ [WORKROOM.id]: { r2: room }, [PARTICIPANT.id]: { p2: joined } } as unknown as Records),
    libraryShownReadsOf(CORE_CATALOG),
  )
  const ctx = {
    catalog: CORE_CATALOG,
    read,
    folders,
    settings: {},
    pluginState: () => NO_STATE,
    pageMeta: (id: string) => (id === "wp" ? { kind: "page", id, type: DRAWING, title: "w" } : NO_PAGE),
    pageTitle: () => "w",
    windowClip: () => ({ entry: "elsewhere" }),
  } as never
  const named = { entry: deskEntryRowId("r2", "wp") }
  expect(LIBRARY_ENTRY_COPY.accepts?.(ctx, named)).toBe(true)
  expect(LIBRARY_ENTRY_PASTE.performsWith?.(ctx, { entry: deskBookRowId("r2") })).toEqual([
    { action: ENTRY_DUPLICATE.id, args: { entry: "elsewhere", into: "wb" } },
  ])
  expect(LIBRARY_ENTRY_PASTE.performsWith?.(ctx, named)).toEqual([
    { action: ENTRY_DUPLICATE.id, args: { entry: "elsewhere", into: "wb", index: 1 } },
  ])
})
