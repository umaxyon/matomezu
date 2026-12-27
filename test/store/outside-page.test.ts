import { USER, VISITOR } from "../../web/src/core/actor"
// ブックの外のページを窓に出す（store の showOutsidePageStage）: 開く・そのページを変える・よその変更でゴミ箱に入ると閉じる

import { expect, test } from "bun:test"
import { stagePlacesOf } from "../../web/src/core/address"
import { HOME_ID } from "../../web/src/core/folders"
import { NO_OUTERMOST } from "../../web/src/core/folders-tree"
import { sourceOf } from "../../web/src/core/record-source"
import { askedOutermostOf, openedEntry, shownPageId } from "../../web/src/core/stage"
import { toolUsable } from "../../web/src/core/tools"
import { stageIn } from "../../web/src/core/window"
import { createBookIn } from "../../web/src/plugins/base/book-new/create-book"
import { LIBRARY_SCREEN } from "../../web/src/plugins/base/library/screen"
import { LIBRARY_FOLDER, LIBRARY_PICKED } from "../../web/src/plugins/base/library/state"
import { addPageIn } from "../../web/src/plugins/base/pages/add-page"
import { SEARCH_STATE } from "../../web/src/plugins/base/search/state"
import { isEnabled, isShown } from "../../web/src/store/commands"
import { NO_STAGE } from "../../web/src/store/dialogs"
import { pluginValueOf } from "../../web/src/store/plugin-state"
import type { AIEditTicketOutcome } from "../../web/src/store/state"
import { openedIn } from "../../web/src/testing/opened-in"
import { drawingPage, MARKDOWN, testPage } from "../lineup"
import { newStore, sequence, worldRows } from "../support"

type Store = ReturnType<typeof newStore>
const rowsOf = (store: Store) => {
  const { pages, folders } = store.state.getState()
  return { pages: Object.values(pages), folders: Object.values(folders), settings: {} }
}
// 書庫ホームにブックの外のページ o1 が在る状態から始めた store
function withOutside(): Store {
  const store = newStore({ newId: sequence() })
  const books = Object.values(store.state.getState().books)
  store.receive({ ...worldRows(books, [drawingPage("o1", { title: "ブックの外のページ" })]), settings: {} }, [])
  return store
}

test("ブックの外のページを窓に出すと、新しいブックスクリーンのステージで開く。もう開いていれば、そのステージ。開けるブックの外のページでなければ何もしない", () => {
  const store = withOutside()
  const stage = store.actions.showOutsidePageStage("o1")
  expect(stage).not.toBe(NO_STAGE)
  expect(stageIn(store.state.getState().window, stage)?.opened).toMatchObject({
    kind: "page",
    outermost: { kind: "page", id: "o1" },
    page: "o1",
  })
  expect(store.actions.showOutsidePageStage("o1")).toBe(stage)
  const inBook = Object.values(store.state.getState().books)[0]!.lineup[0]!.id
  const before = store.state.getState().window
  expect(store.actions.showOutsidePageStage(inBook)).toBe(NO_STAGE)
  expect(store.actions.showOutsidePageStage("nothing")).toBe(NO_STAGE)
  expect(store.state.getState().window).toBe(before)
})

test("開いているブックの外のページを変えても、ステージはそのページを開いたまま", () => {
  const store = withOutside()
  const stage = store.actions.showOutsidePageStage("o1")
  const done = store.actions.perform("@matomezu/base:page-update", { title: "変えた名前" }, { page: "o1" })
  expect(done.ok).toBe(true)
  expect(store.state.getState().pages.o1).toMatchObject({ title: "変えた名前" })
  expect(openedIn(store, stage)).toEqual({ book: "o1", page: "o1" })
})

test("よその変更で、開いているブックの外のページがゴミ箱に入ると、そのステージは閉じる", () => {
  const here = withOutside()
  const there = withOutside()
  const stage = here.actions.showOutsidePageStage("o1")
  expect(there.actions.perform("@matomezu/base:entry-trash", { entry: "o1" }).ok).toBe(true)
  here.receive(rowsOf(there), [])
  expect(stageIn(here.state.getState().window, stage)).toBeUndefined()
})

test("開いているブックの外のページがブックの中へ移されると、ステージは閉じず、そのブックのページとして開いた形になる", () => {
  const here = withOutside()
  const stage = here.actions.showOutsidePageStage("o1")
  const [book, ...rest] = Object.values(here.state.getState().books)
  const moved = { ...book!, lineup: [...book!.lineup, here.state.getState().pages.o1] }
  here.receive({ ...worldRows([moved, ...rest]), settings: {} }, [])
  expect(stageIn(here.state.getState().window, stage)?.opened).toMatchObject({
    kind: "page",
    outermost: { kind: "book", id: book!.id },
    page: "o1",
  })
})

test("開いているブックの外のページへの AI の変更は、見えたら、そのページの画面の履歴に入り、見えたと知らせる", async () => {
  const told: AIEditTicketOutcome[] = []
  const here = newStore({ newId: sequence(), visible: () => true, aiEditTicket: c => told.push(c) })
  const there = withOutside()
  here.receive(rowsOf(there), [])
  here.actions.showOutsidePageStage("o1")
  expect(there.actions.perform("@matomezu/base:page-update", { title: "AI の名前" }, { page: "o1" }).ok).toBe(true)
  here.receive(rowsOf(there), [], { by: "ai", act: "7", actions: ["@matomezu/base:page-update"] })
  await Promise.resolve()
  expect(told).toEqual([{ act: "7", places: ["o1"], outcome: "seen" }])
  expect(here.state.getState().history.o1?.undo.map(s => [s.by, s.outermosts])).toEqual([["ai", ["o1"]]])
})

test("ブックの外のページを変えると、そのページの画面の履歴に段が入る", async () => {
  const store = withOutside()
  store.actions.showOutsidePageStage("o1")
  store.actions.perform("@matomezu/base:page-update", { title: "変えた名前" }, { page: "o1" })
  await Promise.resolve()
  expect(store.state.getState().history.o1?.undo.map(s => [s.by, s.outermosts, Object.keys(s.pages)])).toEqual([
    ["user", ["o1"], ["o1"]],
  ])
})

test("ブックの外のページの変更を、元に戻し、やり直す", async () => {
  const store = withOutside()
  const stage = store.actions.showOutsidePageStage("o1")
  store.actions.perform("@matomezu/base:page-update", { title: "変えた名前" }, { page: "o1" })
  await Promise.resolve()
  const title = () => store.state.getState().pages.o1?.title
  expect(store.actions.command(stage, "@matomezu/base:undo")).toBe(true)
  await Promise.resolve()
  expect(title()).toBe("ブックの外のページ")
  expect(store.state.getState().history.o1).toMatchObject({ undo: [], redo: [{ outermosts: ["o1"] }] })
  expect(store.actions.command(stage, "@matomezu/base:redo")).toBe(true)
  await Promise.resolve()
  expect(title()).toBe("変えた名前")
  expect(openedIn(store, stage)).toEqual({ book: "o1", page: "o1" })
})

test("ロックしたブックの外のページは、元に戻すを呼んでも行われず、画面の履歴の段は残る", async () => {
  const store = withOutside()
  const stage = store.actions.showOutsidePageStage("o1")
  store.actions.perform("@matomezu/base:page-update", { title: "変えた名前" }, { page: "o1" })
  await Promise.resolve()
  expect(store.actions.perform("@matomezu/base:page-lock", {}, { page: "o1" }).ok).toBe(true)
  await Promise.resolve()
  expect(store.actions.command(stage, "@matomezu/base:undo")).toBe(false)
  await Promise.resolve()
  expect(store.state.getState().pages.o1?.title).toBe("変えた名前")
  expect(store.state.getState().history.o1?.undo).toHaveLength(1)
})

test("ブックの外のページを開いた画面の場所は、ブックを名指さずページを名指し、当てはめると同じページを開く。ブックの中へ移されていればそのブックのページを開き、開けなければそのステージを開かない", () => {
  const store = withOutside()
  const stage = store.actions.showOutsidePageStage("o1")
  const address = store.address()
  expect(stagePlacesOf(address).map(p => [p.outermost, p.page])).toContainEqual([NO_OUTERMOST, "o1"])
  // 読み直した窓（同じ書庫）に当てはめる
  const again = withOutside()
  again.locate(address)
  const opens = (s: Store) =>
    s.state.getState().window.screens.flatMap(c => c.stages?.stages.map(t => openedEntry(t.opened)) ?? [])
  expect(opens(again)).toContainEqual({ kind: "page", id: "o1" })
  expect(opens(store)).toContainEqual({ kind: "page", id: "o1" })
  expect(stage).not.toBe(NO_STAGE)
  // その間にブックの中へ移されていれば、そのブックのページとして開く
  const moved = newStore({ newId: sequence() })
  const [book, ...rest] = Object.values(moved.state.getState().books)
  const into = { ...book!, lineup: [...book!.lineup, drawingPage("o1", { title: "ブックの外のページ" })] }
  moved.receive({ ...worldRows([into, ...rest]), settings: {} }, [])
  moved.locate(address)
  const at = moved.state.getState().window.screens.flatMap(c => c.stages?.stages ?? [])
  expect(at.map(t => [openedEntry(t.opened), shownPageId(t.opened)])).toContainEqual([
    { kind: "book", id: book!.id },
    "o1",
  ])
  // 無くなっていれば、そのステージは開かない
  const gone = newStore({ newId: sequence() })
  const before = gone.state.getState().window
  gone.locate(address)
  expect(opens(gone)).not.toContainEqual({ kind: "page", id: "o1" })
  expect(gone.state.getState().window.screens.length).toBe(before.screens.length)
})

test("ブックの外のページでも、元に戻すは変更が在れば押せ、ロックすると押せない（出たまま）", async () => {
  const store = withOutside()
  const stage = store.actions.showOutsidePageStage("o1")
  const undo = () => ({
    shown: isShown(store, store.state.getState(), stage, "@matomezu/base:undo"),
    enabled: isEnabled(store, store.state.getState(), stage, "@matomezu/base:undo"),
  })
  expect(undo()).toEqual({ shown: true, enabled: false })
  store.actions.perform("@matomezu/base:page-update", { title: "変えた名前" }, { page: "o1" })
  await Promise.resolve()
  expect(undo()).toEqual({ shown: true, enabled: true })
  store.actions.perform("@matomezu/base:page-lock", {}, { page: "o1" })
  await Promise.resolve()
  expect(undo()).toEqual({ shown: true, enabled: false })
})

test("ロックしたブックの外のページでは、行うアクションを止められる道具は使えない", async () => {
  const store = withOutside()
  const stage = store.actions.showOutsidePageStage("o1")
  const usable = () => {
    const state = store.state.getState()
    const opened = stageIn(state.window, stage)?.opened
    return toolUsable(
      store.catalog.core,
      "@matomezu/tree:edit",
      askedOutermostOf(state, opened) ?? null,
      "o1",
      state,
      sourceOf(state.records),
      USER,
    )
  }
  expect(usable()).toBe(true)
  store.actions.perform("@matomezu/base:page-lock", {}, { page: "o1" })
  await Promise.resolve()
  expect(usable()).toBe(false)
})

test("ビジターの窓では、行うアクションにビジターの行えるアクション（visitorLocal）の無い道具は使えない（鳥ツールも）", () => {
  const store = withOutside()
  const stage = store.actions.showOutsidePageStage("o1")
  const state = store.state.getState()
  const on = askedOutermostOf(state, stageIn(state.window, stage)?.opened) ?? null
  const catalog = store.catalog.core
  const tools = [...catalog.tools.values()]
  expect(tools.map(t => t.id)).toContain("@matomezu/base:bird")
  // usable で使えるかを答える道具（用語の道具など）は、その答えにもよるので除く
  for (const tool of tools.filter(t => t.usable === undefined)) {
    const performs = tool.performs ?? []
    const local = performs.length === 0 || performs.some(a => catalog.actions.get(a)?.visitorLocal === true)
    expect([tool.id, toolUsable(catalog, tool.id, on, "o1", state, sourceOf(state.records), VISITOR)]).toEqual([
      tool.id,
      local,
    ])
  }
})

test("ブックを開いているステージに、ブックの外のページを開ける。開けるブックの外のページでない・窓に無いステージなら何もしない", () => {
  const store = withOutside()
  const stage = "s1"
  const before = store.state.getState().window
  const inBook = Object.values(store.state.getState().books)[0]!.lineup[0]!.id
  expect(store.actions.openOutsidePage(stage, inBook)).toBe(NO_STAGE)
  expect(store.actions.openOutsidePage("nothing", "o1")).toBe(NO_STAGE)
  expect(store.state.getState().window).toBe(before)
  expect(store.actions.openOutsidePage(stage, "o1")).toBe(stage)
  expect(openedIn(store, stage)).toEqual({ book: "o1", page: "o1" })
})

test("ブックの全部を探していたステージにブックの外のページを開くと、検索の範囲は「このページ」として働く", () => {
  const store = newStore({ newId: sequence() })
  createBookIn(store, "s1", { into: HOME_ID, title: "メモ" })
  addPageIn(store, "s1", { type: MARKDOWN, title: "p1", fields: { text: "猫" } })
  const books = Object.values(store.state.getState().books)
  store.receive({ ...worldRows(books, [testPage(MARKDOWN, "m1", { title: "外", text: "猫と猫" })]), settings: {} }, [])
  const search = () => pluginValueOf(store.state.getState().pluginValues, "s1", SEARCH_STATE)!
  store.actions.command("s1", "@matomezu/base:search-open-book")
  store.setPluginState("@matomezu/base:search", "s1", {
    ...search(),
    query: { ...search().query, text: "猫" },
    replacement: "犬",
  })
  expect(store.actions.openOutsidePage("s1", "m1")).toBe("s1")
  expect(search().scope).toBe("book")
  expect(isEnabled(store, store.state.getState(), "s1", "@matomezu/base:search-replace-all")).toBe(true)
  expect(store.actions.command("s1", "@matomezu/base:search-replace-all")).toBe(true)
  expect(store.state.getState().pages.m1).toMatchObject({ text: "犬と犬" })
  // 置き換えの入力Formを出す（範囲はそのまま）と、覚える範囲もこのページになる
  store.actions.command("s1", "@matomezu/base:search-open-replace")
  expect(search().scope).toBe("page")
})

test("開いている物の置き場所を書庫で開くと、ステージは開いたまま、書庫のスクリーンがその物の入っているフォルダを出して、その物を選ぶ。置き場所の無い物には出さない", () => {
  const store = withOutside()
  const place = "@matomezu/base:library-place-open"
  const book = Object.values(store.state.getState().books)[0]!.id
  expect(isShown(store, store.state.getState(), "s1", place, { entry: book })).toBe(true)
  expect(isShown(store, store.state.getState(), "s1", place, { entry: "nothing" })).toBe(false)
  const made = store.actions.perform("@matomezu/base:folder-create", { title: "企画", into: HOME_ID })
  const folder = (made as { result: { folder: string } }).result.folder
  expect(store.actions.perform("@matomezu/base:entry-move", { entry: "o1", into: folder }).ok).toBe(true)
  const stage = store.actions.showOutsidePageStage("o1")
  expect(store.actions.command(stage, place, { entry: "o1" })).toBe(true)
  const library = () => store.state.getState().window.screens.find(s => s.def === LIBRARY_SCREEN.id)?.id as string
  const value = (state: typeof LIBRARY_FOLDER | typeof LIBRARY_PICKED) =>
    pluginValueOf(store.state.getState().pluginValues, library(), state)
  expect(value(LIBRARY_FOLDER)).toBe(folder)
  expect(value(LIBRARY_PICKED)).toBe("o1")
  expect(openedIn(store, stage)).toEqual({ book: "o1", page: "o1" })
  // ブックを開いているステージから: 書庫ホームを出して、そのブックを選ぶ
  expect(store.actions.command("s1", place, { entry: book })).toBe(true)
  expect(value(LIBRARY_FOLDER)).toBe(HOME_ID)
  expect(value(LIBRARY_PICKED)).toBe(book)
})

test("ブックの外のページを開いたステージでは、「AIに伝える」とスクラップの切り抜きを出し、「新しいブック」は出さない", () => {
  const store = withOutside()
  const shown = (stage: string, id: string) =>
    isShown(store, store.state.getState(), stage, `@matomezu/base:${id}` as never)
  const stage = store.actions.showOutsidePageStage("o1")
  expect(["tell-ai", "scrap-cut", "book-new"].map(id => shown(stage, id))).toEqual([true, true, false])
})

test("ブックの外のページの紙・向き・可変ページか・名前を変えられ、ロックを掛けて外せる", () => {
  const store = withOutside()
  const page = () => store.state.getState().pages.o1
  const perform = (id: "page-update" | "page-lock" | "page-unlock", args: object) =>
    store.actions.perform(`@matomezu/base:${id}`, args as never, { page: "o1" })
  const settings = { "@matomezu/line:line-route": "elbow" }
  expect(perform("page-update", { title: "新しい名前", orientation: "portrait", grows: true, settings })).toMatchObject(
    { ok: true },
  )
  expect(page()).toMatchObject({ title: "新しい名前", orientation: "portrait", grows: "right-down", settings })
  expect(perform("page-lock", {}).ok).toBe(true)
  expect(perform("page-update", { title: "止まる" }).ok).toBe(false)
  expect(perform("page-unlock", {}).ok).toBe(true)
  expect(page()?.locked).toBeUndefined()
  expect(perform("page-update", { paper: "@matomezu/base:a3" })).toMatchObject({ ok: true })
})

test("ロックしたブックの外のページでも、ページの設定は出て押せる（ロックを外す道）", () => {
  const store = withOutside()
  const stage = store.actions.showOutsidePageStage("o1")
  expect(store.actions.perform("@matomezu/base:page-lock", {}, { page: "o1" }).ok).toBe(true)
  const state = store.state.getState()
  expect(isShown(store, state, stage, "@matomezu/base:page-settings")).toBe(true)
  expect(isEnabled(store, state, stage, "@matomezu/base:page-settings")).toBe(true)
})

test("開く物を名指して開く（openToStage）: ステージが NO_STAGE なら窓に出し、ステージを言えばそのステージの開いている物を替える（ブックでも、ブックの外のページでも）", () => {
  const store = withOutside()
  const [book] = Object.values(store.state.getState().books)
  if (!book) throw new Error("no book")
  const outermostOf = (stage: string) => openedEntry(stageIn(store.state.getState().window, stage)?.opened)
  const first = store.actions.openToStage({ to: "page", page: "o1" }, NO_STAGE)
  expect(outermostOf(first)).toEqual({ kind: "page", id: "o1" })
  expect(store.actions.openToStage({ to: "book", book: book.id }, first)).toBe(first)
  expect(outermostOf(first)).toEqual({ kind: "book", id: book.id })
  expect(store.actions.openToStage({ to: "page", page: "o1" }, first)).toBe(first)
  expect(outermostOf(first)).toEqual({ kind: "page", id: "o1" })
  expect(store.actions.openToStage({ to: "page", page: "nothing" }, NO_STAGE)).toBe(NO_STAGE)
  expect(store.actions.openToStage({ to: "page", page: "o1" }, "no-such-stage")).toBe(NO_STAGE)
  expect(store.actions.openToStage({ to: "book", book: "nothing" }, NO_STAGE)).toBe(NO_STAGE)
})

test("entry-duplicate は、ブックの外のページ 1 枚を、同じフォルダのすぐ後ろに番号付きの名前で写す", async () => {
  const store = withOutside()
  const state = () => store.state.getState()
  const home = Object.values(state().folders).find(f => f.folderRole === "home")
  const done = store.actions.perform("@matomezu/base:entry-duplicate", { entry: "o1" })
  expect(done.ok).toBe(true)
  await Promise.resolve()
  const copy = (done.ok && (done.result as { entry: string }).entry) as string
  const lineup = state().folders[home?.id ?? ""]?.lineup.map(r => r.id) ?? []
  expect(lineup.indexOf(copy)).toBe(lineup.indexOf("o1") + 1)
  expect(state().pages[copy]).toMatchObject({ title: "ブックの外のページ 2", type: state().pages.o1?.type })
})
