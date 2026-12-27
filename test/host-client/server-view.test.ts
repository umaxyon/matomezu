// 常駐とつなぐホストクライアント（server.ts）: 窓が見ているものの知らせと、show で届く開き方（server-view.ts）
import { expect, test } from "bun:test"
import { openedEntry } from "../../web/src/core/stage"
import { screenOf } from "../../web/src/core/window"
import { drawingPage, SLIDE, testBinder, testPage } from "../lineup"
import { SAMPLE_BOOKS } from "../sample-books"
import { worldRows } from "../support"
import { connected, fakeServer, flush } from "./fake-server"

test("窓が見ているものと、窓がフォーカスされたことと、今の言語を、増やす番号を付けて知らせる。変わらなければ知らせない", async () => {
  const s = await connected()
  const view = (selection: string[]) => ({
    current: "book-screen",
    entry: { kind: "book", id: "b1" },
    page: "p1",
    mode: "edit",
    selection,
    stage: "s1",
    stages: [{ id: "s1", entry: { kind: "book", id: "b1" }, page: "p1", mode: "edit" }],
    canSplit: true,
  })
  const views = () => s.sent.filter(x => x.url === "api/view")
  expect(views()).toEqual([
    {
      url: "api/view",
      client: "c1",
      view: view([]),
      editLocks: {},
      recordLocks: {},
      recordNoteLocks: {},
      bookNoteLocks: {},
      tending: [],
      opened: ["b1"],
      lang: "ja",
      focused: true,
      seq: 1,
    },
  ])
  s.store.actions.select("s1", ["x"])
  s.store.actions.resizeStage("s1", { w: 100, h: 100 })
  s.focus()
  expect(views().slice(1)).toEqual([
    {
      url: "api/view",
      client: "c1",
      view: view(["x"]),
      editLocks: {},
      recordLocks: {},
      recordNoteLocks: {},
      bookNoteLocks: {},
      tending: [],
      opened: ["b1"],
      lang: "ja",
      focused: false,
      seq: 2,
    },
    {
      url: "api/view",
      client: "c1",
      view: view(["x"]),
      editLocks: {},
      recordLocks: {},
      recordNoteLocks: {},
      bookNoteLocks: {},
      tending: [],
      opened: ["b1"],
      lang: "ja",
      focused: true,
      seq: 3,
    },
  ])
})

test("利用者が直している物（useEditLock）を、その物のあるページかブックごとにまとめて見ているものと一緒に知らせる。まとめた物が変わったときだけ知らせ、全部外したら空で知らせる", async () => {
  const s = await connected()
  const views = () => s.sent.filter(x => x.url === "api/view")
  s.store.setEditLock("a", { within: "p1", ids: ["n1"] })
  s.store.setEditLock("b", { within: "p1", ids: ["n1", "n2"] })
  expect(views().at(-1)).toMatchObject({ editLocks: { p1: ["n1", "n2"] }, seq: 3 })
  s.store.setEditLock("a", { within: "p1", ids: ["n1"] })
  expect(views()).toHaveLength(3)
  // 外しても、まとめた物が変わらなければ知らせない
  s.store.setEditLock("a", null)
  expect(views()).toHaveLength(3)
  s.store.setEditLock("b", null)
  expect(views().at(-1)).toMatchObject({ editLocks: {}, seq: 4 })
})

test("利用者が直しているブックのアノテーションは、ブックかブックの外のバインダごとにまとめて bookNoteLocks で知らせる（ページの物には混ぜない）", async () => {
  const s = await connected()
  const views = () => s.sent.filter(x => x.url === "api/view")
  s.store.setEditLock("a", { book: "b1", ids: ["n1"] })
  s.store.setEditLock("b", { book: "b1", ids: ["n1", "n2"] })
  expect(views().at(-1)).toMatchObject({ editLocks: {}, bookNoteLocks: { b1: ["n1", "n2"] } })
  s.store.setEditLock("a", null)
  s.store.setEditLock("b", null)
  expect(views().at(-1)).toMatchObject({ bookNoteLocks: {} })
})

test("見ているものと直している物を送れなかったら（常駐が知らないつながり・つながらない）、次に窓の様子が変わったときに送り直す。送れたら送り直さない", async () => {
  const s = await connected()
  const views = () => s.sent.filter(x => x.url === "api/view")
  for (const fail of [() => 404, () => null]) {
    s.answer.view = fail
    s.store.setEditLock("a", { within: "p1", ids: ["n1"] })
    await flush()
    s.answer.view = () => 200
    const sent = views().length
    s.store.actions.resizeStage("s1", { w: 100 + sent, h: 100 })
    expect(views()).toHaveLength(sent + 1)
    expect(views().at(-1)).toMatchObject({ editLocks: { p1: ["n1"] } })
    await flush()
    s.store.actions.resizeStage("s1", { w: 300 + sent, h: 100 })
    expect(views()).toHaveLength(sent + 1)
    s.store.setEditLock("a", null)
    await flush()
  }
})

test("分けた窓は、ステージごとに見ているものを知らせ、もう分けられない", async () => {
  const s = await connected()
  s.store.actions.split("s1")
  expect(s.sent.at(-1)?.view).toEqual({
    current: "book-screen",
    entry: { kind: "book", id: "b1" },
    page: "p1",
    mode: "edit",
    selection: [],
    stage: "s1",
    stages: [
      { id: "s1", entry: { kind: "book", id: "b1" }, page: "p1", mode: "edit" },
      { id: "s2", page: null, mode: "edit" },
    ],
    canSplit: false,
  })
})

test("show が届いたら、言われたステージでブックを開き、カレントにする", async () => {
  const s = await connected()
  s.store.actions.split("s1")
  s.emit("show", { to: "book", book: "b1", stage: "s2" })
  const ws = screenOf(s.store.state.getState().window)
  expect(ws.current).toBe("s2")
  expect(ws.stages.map(st => openedEntry(st.opened)?.id ?? null)).toEqual(["b1", "b1"])
})

test("show の mode が print-preview なら、印刷プレビューで開く", async () => {
  const s = await connected()
  s.emit("show", { to: "book", book: "b1", mode: "print-preview" })
  const mode = screenOf(s.store.state.getState().window).stages[0]?.mode
  expect(mode).toMatchObject({ kind: "print-preview", range: "whole" })
  expect(s.sent.at(-1)?.view).toMatchObject({ mode: "print-preview" })
})

test("show の印刷プレビューの印刷範囲は、バインダを言えばそのバインダ、ページを言えばそのページ", async () => {
  for (const [shown, range] of [
    [{ binder: "f1", page: "p1" }, ["f1"]],
    [{ page: "p1" }, ["p1"]],
  ] as const) {
    const s = await connected()
    s.emit("show", { to: "book", book: "b1", mode: "print-preview", ...shown })
    expect(screenOf(s.store.state.getState().window).stages[0]?.mode).toMatchObject({ kind: "print-preview", range })
  }
})

test("show の split は、そのステージを分けて右にできたステージに開く", async () => {
  const s = await connected()
  s.emit("show", { to: "book", book: "b1", split: true })
  const ws = screenOf(s.store.state.getState().window)
  expect(ws.stages.map(st => st.id)).toEqual(["s1", "s2"])
  expect(ws.current).toBe("s2")
  expect(openedEntry(ws.stages[1]?.opened)?.id).toBe("b1")
})

test("show の to が binder なら、ブックの外のバインダを名指したページで出す。常駐に知らせる view の entry はそのバインダ", async () => {
  const n1 = testBinder("n1", "発表", SLIDE, testPage(SLIDE, "n1a", { title: "表紙" }), testPage(SLIDE, "n1b"))
  const rows = worldRows([SAMPLE_BOOKS[0]!], [n1])
  const versioned = <T extends { id: string }>(list: readonly unknown[], key: "page" | "folder") =>
    (list as T[]).map(row => ({ id: row.id, [key]: row, version: 1 }))
  const s = await connected(
    fakeServer({ pages: versioned(rows.pages, "page"), folders: versioned(rows.folders, "folder"), settings: null }),
  )
  s.emit("show", { to: "binder", binder: "n1", page: "n1b" })
  expect(s.sent.at(-1)?.view).toMatchObject({ entry: { kind: "binder", id: "n1" }, page: "n1b" })
  const stage = (s.sent.at(-1) as { view: { stage: string } }).view.stage
  s.emit("show", { to: "binder", binder: "n1", page: "n1a", stage })
  expect(s.sent.at(-1)?.view).toMatchObject({ entry: { kind: "binder", id: "n1" }, page: "n1a", stage })
})

test("show の to が page なら、ブックの外のページを出す（窓に・言われたステージに・分けて右に）。常駐に知らせる view の entry はそのページ", async () => {
  const rows = worldRows([SAMPLE_BOOKS[0]!], [drawingPage("h1", { title: "外" })])
  const versioned = <T extends { id: string }>(list: readonly unknown[], key: "page" | "folder") =>
    (list as T[]).map(row => ({ id: row.id, [key]: row, version: 1 }))
  const s = await connected(
    fakeServer({ pages: versioned(rows.pages, "page"), folders: versioned(rows.folders, "folder"), settings: null }),
  )
  const outermosts = () =>
    s.store.state
      .getState()
      .window.screens.flatMap(sc => ("stages" in sc ? (sc.stages?.stages ?? []) : []))
      .map(st => openedEntry(st.opened) ?? null)
  s.emit("show", { to: "page", page: "h1" })
  expect(outermosts()).toContainEqual({ kind: "page", id: "h1" })
  expect(s.sent.at(-1)?.view).toMatchObject({ entry: { kind: "page", id: "h1" }, page: "h1" })
  const stage = (s.sent.at(-1) as { view: { stage: string } }).view.stage
  s.emit("show", { to: "book", book: "b1", stage })
  expect(s.sent.at(-1)?.view).toMatchObject({ entry: { kind: "book", id: "b1" } })
  s.emit("show", { to: "page", page: "h1", stage })
  expect(s.sent.at(-1)?.view).toMatchObject({ entry: { kind: "page", id: "h1" }, stage })
  s.emit("show", { to: "page", page: "h1", split: true })
  const { view } = s.sent.at(-1) as { view: { stage: string; stages: { id: string; entry?: unknown }[] } }
  expect(view.stage).not.toBe(stage)
  expect(view.stages.map(st => st.entry)).toEqual([
    { kind: "page", id: "h1" },
    { kind: "page", id: "h1" },
  ])
})

test("窓の中だけの書き込みの間は、窓の中だけで作ったページを開いても、見ているもの・中身を持つ物を知らせず、その id を常駐に渡さない。捨てたら元の見ているものに戻る", async () => {
  const s = await connected()
  await flush()
  const from = s.sent.length
  s.store.startWindowOnly()
  const made = s.store.actions.perform(
    "@matomezu/base:page-add",
    { type: "@matomezu/drawing:drawing", title: "窓だけ" },
    { book: "b1" },
  )
  expect(made).toMatchObject({ ok: true })
  const page = (made as { result: { page: string } }).result.page
  expect(typeof page).toBe("string")
  s.store.actions.openToStage({ to: "book", book: "b1", page }, "s1")
  s.store.actions.select("s1", ["x"])
  s.focus()
  await flush()
  expect(s.sent.slice(from)).toEqual([])
  s.store.dropWindowOnly()
  await flush()
  expect(JSON.stringify(s.sent.slice(from))).not.toContain(page)
  expect(s.store.state.getState().pages[page]).toBeUndefined()
})

test("窓が進めているレコードを常駐に知らせ、どこかの窓が進めているレコードを常駐から受ける", async () => {
  const s = await connected()
  s.store.setTending("a", ["t1", "t2"])
  s.store.setTending("b", ["t2"])
  await flush()
  expect(s.sent.at(-1)).toMatchObject({ tending: ["t1", "t2"] })
  s.store.setTending("a", [])
  await flush()
  expect(s.sent.at(-1)).toMatchObject({ tending: ["t2"] })
  s.emit("tended-records", { records: ["t2", "t9"] })
  expect(s.store.state.getState().tendedRecords).toEqual(["t2", "t9"])
})

test("狭い窓では分割できないと知らせ、show の split でも分けない", async () => {
  const s = await connected()
  const last = () => s.sent.filter(x => x.url === "api/view").at(-1)
  s.store.actions.setNarrowForStages(true)
  expect(last()).toMatchObject({ view: { canSplit: false } })
  s.emit("show", { to: "book", book: "b1", split: true })
  expect(screenOf(s.store.state.getState().window).stages).toHaveLength(1)
  s.store.actions.setNarrowForStages(false)
  expect(last()).toMatchObject({ view: { canSplit: true } })
  s.store.actions.split("s1")
  s.store.actions.setNarrowForStages(true)
  expect(last()).toMatchObject({ view: { stages: [{ id: "s1" }], canSplit: false } })
})
