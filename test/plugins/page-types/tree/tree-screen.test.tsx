// ツリーのページ（@matomezu/tree）: ページ作成ダイアログに足したペインで、木の向きと根のキャプションを聞いてページを作り、根から伸びる木を紙に描く

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { z } from "zod"
import { pagesOf } from "../../../../web/src/core/book"
import { HOME_ID } from "../../../../web/src/core/folders"
import { defineMessages } from "../../../../web/src/core/i18n/messages"
import { editingOf } from "../../../../web/src/core/stage"
import { toolsIn } from "../../../../web/src/core/tools"
import { screenOf } from "../../../../web/src/core/window"
import { BUILTIN_CONTROL_CENTER } from "../../../../web/src/plugins"
import { addPageIn, createBookIn } from "../../../../web/src/plugins/base"
import { pageTypeShapes } from "../../../../web/src/plugins/base/pages/page-shapes"
import { keepsPan } from "../../../../web/src/plugins/base/tool-switch/tools"
import { CAPTION_EDIT } from "../../../../web/src/plugins/page-types/tree/edit"
import { layoutTree } from "../../../../web/src/plugins/page-types/tree/layout"
import { TreeRootFields } from "../../../../web/src/plugins/page-types/tree/TreeRootFields"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../../web/src/plugins/ui"
import { createMatomezu } from "../../../../web/src/store/create"
import { pluginKit } from "../../../../web/src/store/kit"
import { type AnyPluginUi, definePluginUi } from "../../../../web/src/ui/plugin"
import { MatomezuProvider } from "../../../../web/src/ui/store-context"
import { writeRich } from "../../../rich-input"
import { renderScreen } from "../../../screen"

afterEach(cleanup)

// ページタブの＋のメニューから、ツリーのページ作成ダイアログを開く
function addTreePage() {
  fireEvent.click(screen.getByRole("button", { name: "ページを足す" }))
  fireEvent.click(screen.getByRole("menuitem", { name: "ツリー" }))
}

function setup(added: readonly AnyPluginUi[] = []) {
  const store = renderScreen({ books: [], added })
  act(() => {
    expect(createBookIn(store, "s1", { into: HOME_ID, title: "木" })).toBe(true)
  })
  const id = (screenOf(store.state.getState().window).stages[0]!.opened as { outermost: { id: string } }).outermost.id
  const book = () => store.state.getState().books[id]!
  return { store, id, book }
}

test("ページを作るボタンでページ作成ダイアログが開き、名前・木の向き・根のキャプションで作ると、根が紙に描かれる。ツールボックスに置けるアイテムは無い", () => {
  const { book } = setup()
  expect(screen.queryByRole("button", { name: "箱" })).toBeNull()
  addTreePage()
  const dialog = screen.getByRole("dialog", { name: /^新しい/ })
  fireEvent.change(within(dialog).getByLabelText("名前"), { target: { value: "組織" } })
  fireEvent.click(within(dialog).getByRole("radio", { name: "右へ" }))
  fireEvent.change(within(dialog).getByLabelText("根のキャプション"), { target: { value: "社長" } })
  fireEvent.click(within(dialog).getByRole("button", { name: "作成" }))
  expect(screen.queryByRole("dialog")).toBeNull()
  expect(pagesOf(book())).toHaveLength(1)
  expect(pagesOf(book())[0]).toMatchObject({
    title: "組織",
    settings: { "@matomezu/tree:grow": "right" },
    root: { caption: "社長" },
  })
  expect(screen.getAllByRole("tab").map(t => t.textContent)).toEqual(["組織"])
  const paper = screen.getByRole("img", { name: "紙" })
  const root = paper.querySelector('[data-root="true"]') as HTMLElement
  expect(root.textContent).toBe("社長")
  expect(Number.parseFloat(root.style.left)).toBe(24) // 右へ伸びる木の根は、紙の左辺の中央
})

test("タイプの設定のダイアログで伸びる向きを選ぶと、すぐ書いて並べ直す", () => {
  const { store, id } = setup()
  act(() => {
    expect(
      addPageIn(store, "s1", {
        type: "@matomezu/tree:tree",
        title: "p1",
        fields: { root: { caption: "根" } },
      }),
    ).toBe(true)
  })
  const page = pagesOf(store.state.getState().books[id]!)[0]!.id
  const top = () =>
    Number.parseFloat(
      (screen.getByRole("img", { name: "紙" }).querySelector('[data-root="true"]') as HTMLElement).style.top,
    )
  expect(top()).toBe(24) // 既定は下へ（根は上辺の中央）
  act(() => store.actions.openDialog("s1", "@matomezu/base:type-settings-dialog", { page }))
  const dialog = screen.getByRole("dialog", { name: "ツリー設定" })
  fireEvent.click(within(dialog).getByRole("radio", { name: "上へ" }))
  expect(top()).toBeGreaterThan(24) // 上へ（根は下辺の中央）を、選んだらすぐ書く
  expect(pagesOf(store.state.getState().books[id]!)[0]).toMatchObject({ settings: { "@matomezu/tree:grow": "up" } })
  fireEvent.click(within(dialog).getByRole("button", { name: "閉じる" }))
  expect(top()).toBeGreaterThan(24)
})

test("ツリーの道具の組は編集・ハンド・鳥・用語（初めは編集）。編集の道具の間は紙をずらさない", () => {
  const { store } = setup()
  act(() => {
    expect(
      addPageIn(store, "s1", {
        type: "@matomezu/tree:tree",
        title: "p1",
        fields: { root: { caption: "根" } },
      }),
    ).toBe(true)
  })
  expect(toolsIn(store.catalog.core, "@matomezu/tree:tree")).toEqual([
    "@matomezu/tree:edit",
    "@matomezu/base:hand",
    "@matomezu/base:bird",
    "@matomezu/project-glossary:term-lookup",
  ])
  expect(keepsPan(store.catalog.core, "@matomezu/tree:edit")).toBe(true)
  expect(keepsPan(store.catalog.core, "@matomezu/base:hand")).toBe(false)
  fireEvent.click(screen.getByRole("button", { name: "編集ツール" }))
  expect(screen.getByRole("button", { name: "ハンドツール" })).toBeTruthy()
})

test("根を渡さずにページは作れない（根はツリーのページのフィールド）", () => {
  const { store } = setup()
  act(() => {
    expect(addPageIn(store, "s1", { type: "@matomezu/tree:tree", title: "p1" })).toBe(false)
  })
})

// ページを作る（base の page-add）。結果の fields に、振った子の id が同じ入れ子で返る
function addTree(
  store: ReturnType<typeof setup>["store"],
  id: string,
  root: unknown,
  settings?: Record<string, unknown>,
) {
  let done: ReturnType<typeof store.actions.perform> | undefined
  act(() => {
    done = store.actions.perform(
      "@matomezu/base:page-add",
      { type: "@matomezu/tree:tree", title: "p1", fields: { root }, ...(settings ? { settings } : {}) },
      { book: id },
    )
  })
  if (!done?.ok) throw new Error("page-add refused")
  return done.result as {
    page: string
    fields?: { root: { id: string; children: { id: string; children?: { id: string }[] }[] } }
  }
}

test("子は根から伸びる向きへ描き、親から子へ線を引く。伸びる向きを変えると並べ直す", () => {
  const { store, id } = setup()
  const done = addTree(store, id, { caption: "根", children: [{ caption: "子 A" }, { caption: "子 B" }] })
  const [a, b] = done.fields!.root.children.map(c => c.id)
  const paper = screen.getByRole("img", { name: "紙" })
  const node = (n: string) => paper.querySelector(`[data-node="${n}"]`) as HTMLElement
  expect(node(a!).textContent).toBe("子 A")
  expect(node(b!).textContent).toBe("子 B")
  expect(paper.querySelector("svg")!.querySelectorAll("path")).toHaveLength(2) // 親から子への線（＋ の印の svg は数えない）
  const top = (n: string) => Number.parseFloat(node(n).style.top)
  expect(top(a!)).toBeGreaterThan(top(done.fields!.root.id)) // 既定は下へ
  const page = pagesOf(store.state.getState().books[id]!)[0]!.id
  act(() => {
    store.actions.perform("@matomezu/base:page-update", { settings: { "@matomezu/tree:grow": "up" } }, { page })
  })
  expect(top(a!)).toBeLessThan(top(done.fields!.root.id))
})

test("ページを作るとき、根の子は id を書かずに入れ子で渡し、ツリーが全部に重ならない id を振って、結果に同じ入れ子で返す。id を書いた子は断る", () => {
  const { store, id, book } = setup()
  const done = addTree(store, id, {
    caption: "根",
    body: "本文",
    children: [{ caption: "子 A", children: [{ caption: "孫" }] }, { caption: "子 B" }],
  })
  const ids = done.fields!.root.children
  const all = [ids[0]!.id, ids[0]!.children![0]!.id, ids[1]!.id]
  expect(new Set(all).size).toBe(3)
  expect(pagesOf(book())[0]).toMatchObject({
    id: done.page,
    root: {
      caption: "根",
      body: "本文",
      children: [
        { id: all[0], caption: "子 A", children: [{ id: all[1], caption: "孫" }] },
        { id: all[2], caption: "子 B" },
      ],
    },
  })
  act(() => {
    const given = { caption: "根", children: [{ id: "x", caption: "子" }] }
    expect(
      store.actions.perform(
        "@matomezu/base:page-add",
        { type: "@matomezu/tree:tree", title: "p2", fields: { root: given } },
        { book: id },
      ).ok,
    ).toBe(false)
  })
})

test("ページを直すとき、根は書いたキャプションと本文だけが替わり（本文の null は消す）、子はそのまま残る。子は渡せない", () => {
  const { store, id, book } = setup()
  const done = addTree(store, id, { caption: "社長", body: "本文", children: [{ caption: "子 A" }] })
  const update = (root: Record<string, unknown>) =>
    store.actions.perform("@matomezu/base:page-update", { fields: { root } }, { page: done.page }).ok
  act(() => {
    expect(update({ caption: "代表" })).toBe(true)
  })
  expect(pagesOf(book())[0]).toMatchObject({ root: { caption: "代表", body: "本文", children: [{ caption: "子 A" }] } })
  act(() => {
    expect(update({ body: null })).toBe(true)
    expect(update({ children: [] })).toBe(false)
  })
  expect(pagesOf(book())[0]).toMatchObject({ root: { caption: "代表", children: [{ caption: "子 A" }] } })
  expect(pagesOf(book())[0]).not.toHaveProperty("root.body")
})

test("AI に見せる fields は、作るときは id の無い入れ子の子を含み、直すときは根のキャプションと本文だけ", () => {
  const { store } = setup()
  const { fields } = pageTypeShapes(store.catalog.core, "@matomezu/tree:tree")
  if (!fields.add || !fields.update) throw new Error("tree pages take fields")
  const add = JSON.stringify(z.toJSONSchema(fields.add, { io: "input" }))
  expect(add).toContain("children")
  expect(add).not.toContain('"id"')
  const update = JSON.stringify(z.toJSONSchema(fields.update, { io: "input" }))
  expect(update).toContain("Child nodes change with @matomezu/tree:node-update")
  expect(update).not.toContain("children")
})

test("ツリーの受け方は同じ入力なら同じ結果: 同じ id のもとの並びで作ると、同じ id の木になる", () => {
  const make = () => {
    let n = 0
    const store = createMatomezu({
      controlCenter: BUILTIN_CONTROL_CENTER,
      lang: "ja",
      plugins: BUILTIN_UI,
      newId: () => `id${String(n++).padStart(8, "0")}`,
    })
    let book = ""
    act(() => {
      const made = store.actions.perform("@matomezu/base:book-create", {
        into: HOME_ID,
        title: "木",
      })
      book = (made as { result: { book: string } }).result.book
      store.actions.perform(
        "@matomezu/base:page-add",
        {
          type: "@matomezu/tree:tree",
          title: "p1",
          fields: { root: { caption: "根", children: [{ caption: "子", children: [{ caption: "孫" }] }] } },
        },
        { book },
      )
    })
    return store.state.getState().books[book]
  }
  const first = make()
  expect(first).toMatchObject({ lineup: [{ root: { children: [{ caption: "子", children: [{ caption: "孫" }] }] } }] })
  expect(make()).toEqual(first)
})

test("node-add は親の子に id の無い入れ子で足し、全部にほかと重ならない id を振って同じ入れ子で返す。index で並びの位置を決められる", () => {
  const { store, id, book } = setup()
  const done = addTree(store, id, { caption: "根", children: [{ caption: "子 A" }] })
  const root = done.fields!.root
  const run = (args: Record<string, unknown>) =>
    store.actions.perform("@matomezu/tree:node-add", { ...args } as never, { page: done.page })
  let added: ReturnType<typeof run> | undefined
  act(() => {
    added = run({ parent: root.id, index: 0, nodes: [{ caption: "子 0", children: [{ caption: "孫" }] }] })
  })
  expect(added?.ok).toBe(true)
  const given = (added as { result: { nodes: { id: string; children: { id: string }[] }[] } }).result.nodes
  const ids = [root.id, root.children[0]!.id, given[0]!.id, given[0]!.children[0]!.id]
  expect(new Set(ids).size).toBe(4)
  expect(pagesOf(book())[0]).toMatchObject({
    root: {
      children: [
        { id: given[0]!.id, caption: "子 0", children: [{ id: given[0]!.children[0]!.id, caption: "孫" }] },
        { caption: "子 A" },
      ],
    },
  })
  act(() => {
    expect(run({ parent: "x", nodes: [{ caption: "?" }] }).ok).toBe(false)
    expect(run({ parent: root.id, index: 9, nodes: [{ caption: "?" }] }).ok).toBe(false)
    expect(run({ parent: root.id, nodes: [{ id: "x", caption: "?" }] }).ok).toBe(false)
  })
})

test("node-update は子のキャプションを替え（根は断る）、node-remove は子孫ごと消す。根は消せない", () => {
  const { store, id, book } = setup()
  const done = addTree(store, id, { caption: "根", children: [{ caption: "子 A", children: [{ caption: "孫" }] }] })
  const root = done.fields!.root
  const a = root.children[0]!.id
  const perform = (action: "@matomezu/tree:node-update" | "@matomezu/tree:node-remove", args: object) =>
    store.actions.perform(action, args as never, { page: done.page }).ok
  act(() => {
    expect(perform("@matomezu/tree:node-update", { node: a, caption: "子 A'" })).toBe(true)
    expect(perform("@matomezu/tree:node-update", { node: root.id, caption: "代表" })).toBe(false)
  })
  expect(pagesOf(book())[0]).toMatchObject({ root: { caption: "根", children: [{ caption: "子 A'" }] } })
  act(() => {
    expect(perform("@matomezu/tree:node-remove", { node: root.id })).toBe(false)
    expect(perform("@matomezu/tree:node-remove", { node: a })).toBe(true)
  })
  expect(pagesOf(book())[0]).not.toHaveProperty("root.children")
})

test("node-move は子孫ごと付け替え、兄弟の順番を入れ替える。根・自分の子孫の下へは断る", () => {
  const { store, id, book } = setup()
  const done = addTree(store, id, {
    caption: "根",
    children: [{ caption: "子 A", children: [{ caption: "孫" }] }, { caption: "子 B" }],
  })
  const root = done.fields!.root
  const [a, b] = root.children.map(n => n.id) as [string, string]
  const grand = root.children[0]!.children![0]!.id
  const move = (args: object) =>
    store.actions.perform("@matomezu/tree:node-move", { ...args } as never, { page: done.page }).ok
  act(() => {
    expect(move({ node: root.id, parent: a })).toBe(false)
    expect(move({ node: a, parent: grand })).toBe(false)
    expect(move({ node: a, parent: b })).toBe(true)
  })
  expect(pagesOf(book())[0]).toMatchObject({
    root: { children: [{ id: b, children: [{ id: a, children: [{ id: grand }] }] }] },
  })
  act(() => {
    expect(move({ node: a, parent: root.id, index: 0 })).toBe(true)
  })
  expect(
    (pagesOf(book())[0] as unknown as { root: { children: { id: string }[] } }).root.children.map(n => n.id),
  ).toEqual([a, b])
})

test("編集の道具の間は、選んでいる節（初めは根）に印が付く。押した節を選び、上下左右のキーで伸びる向きに沿って動かす。ハンドでは印を出さない", () => {
  const { store, id } = setup()
  const done = addTree(store, id, {
    caption: "根",
    children: [{ caption: "子 A", children: [{ caption: "孫" }] }, { caption: "子 B" }],
  })
  const root = done.fields!.root
  const [a, b] = root.children
  const paper = screen.getByRole("img", { name: "紙" })
  const selected = () => [...paper.querySelectorAll('[data-selected="true"]')].map(e => e.getAttribute("data-node"))
  expect(selected()).toEqual([root.id])
  const press = (key: string) => fireEvent.keyDown(window, { key })
  press("ArrowDown") // 下へ伸びる木: 下で最初の子
  expect(selected()).toEqual([a!.id])
  press("ArrowRight") // 右の兄弟
  expect(selected()).toEqual([b!.id])
  press("ArrowUp") // 親
  expect(selected()).toEqual([root.id])
  fireEvent.pointerDown(paper.querySelector(`[data-node="${a!.children![0]!.id}"]`)!, { button: 0 })
  expect(selected()).toEqual([a!.children![0]!.id])
  fireEvent.click(screen.getByRole("button", { name: "編集ツール" }))
  expect(selected()).toEqual([])
  press("ArrowUp") // ハンドでは動かさない
  fireEvent.click(screen.getByRole("button", { name: "ハンドツール" }))
  expect(selected()).toEqual([a!.children![0]!.id])
})

test("選んでいる節の＋で空の子を足してその場で書き、Enter で確定する。Escape か空のままなら、足した子を消して親を選ぶ", async () => {
  const { store, id, book } = setup()
  const done = addTree(store, id, { caption: "根" })
  const rootId = done.fields!.root.id
  const paper = () => screen.getByRole("img", { name: "紙" })
  const selected = () => paper().querySelector('[data-selected="true"]')?.getAttribute("data-node")
  // 根は伸びる向き（下）の＋だけ
  expect(
    within(paper())
      .getAllByRole("button")
      .map(b => b.getAttribute("aria-label")),
  ).toEqual(["子を足す"])
  fireEvent.click(within(paper()).getByRole("button", { name: "子を足す" }))
  const input = within(paper()).getByRole("textbox", { name: "キャプション" })
  expect(document.activeElement).toBe(input)
  writeRich(input, "子 A")
  fireEvent.keyDown(input, { key: "Enter" })
  expect(within(paper()).queryByRole("textbox")).toBeNull()
  const a = (pagesOf(book())[0] as unknown as { root: { children: { id: string; caption: string }[] } }).root
    .children[0]!
  expect(a.caption).toBe("子 A")
  expect(selected()).toBe(a.id)
  // 足すのと書くのは 1 つの段: 元に戻すと節ごと消え、やり直すとキャプションごと戻る
  await act(() => Promise.resolve()) // 画面の履歴の段は、処理が終わってから入る
  fireEvent.click(screen.getByRole("button", { name: "元に戻す", hidden: true }))
  expect(pagesOf(book())[0]).not.toHaveProperty("root.children.0")
  fireEvent.click(screen.getByRole("button", { name: "やり直す", hidden: true }))
  expect(pagesOf(book())[0]).toMatchObject({ root: { children: [{ id: a.id, caption: "子 A" }] } })
  fireEvent.pointerDown(paper().querySelector(`[data-node="${a.id}"]`)!, { button: 0 })
  expect(selected()).toBe(a.id)
  // 子には、子の＋と、前と後ろの兄弟の＋
  expect(
    within(paper())
      .getAllByRole("button")
      .map(b => b.getAttribute("aria-label")),
  ).toEqual(["子を足す", "前に兄弟を足す", "後ろに兄弟を足す"])
  fireEvent.click(within(paper()).getByRole("button", { name: "後ろに兄弟を足す" }))
  fireEvent.keyDown(within(paper()).getByRole("textbox"), { key: "Escape" })
  expect((pagesOf(book())[0] as unknown as { root: { children: unknown[] } }).root.children).toHaveLength(1)
  expect(selected()).toBe(a.id) // 前の兄弟
  fireEvent.click(within(paper()).getByRole("button", { name: "子を足す" }))
  fireEvent.keyDown(within(paper()).getByRole("textbox"), { key: "Enter" }) // 空のまま確定
  expect(pagesOf(book())[0]).toMatchObject({ root: { children: [{ id: a.id, caption: "子 A" }] } })
  expect(pagesOf(book())[0]).not.toHaveProperty("root.children.0.children")
  expect(selected()).toBe(a.id) // 親
  expect(rootId).not.toBe(a.id)
})

test("F2 かダブルクリックで、選んでいる子の節をその場で書き換える。空のまま確定しても元のまま、Escape は取り消し", () => {
  const { store, id, book } = setup()
  const done = addTree(store, id, { caption: "根", children: [{ caption: "子 A" }] })
  const a = done.fields!.root.children[0]!.id
  const paper = () => screen.getByRole("img", { name: "紙" })
  fireEvent.doubleClick(paper().querySelector(`[data-node="${a}"]`)!)
  let input = within(paper()).getByRole("textbox")
  expect(input.textContent).toBe("子 A")
  writeRich(input, "")
  fireEvent.keyDown(input, { key: "Enter" })
  expect(pagesOf(book())[0]).toMatchObject({ root: { children: [{ id: a, caption: "子 A" }] } })
  fireEvent.keyDown(window, { key: "F2" })
  input = within(paper()).getByRole("textbox")
  writeRich(input, "子 B")
  fireEvent.keyDown(input, { key: "Escape" })
  expect(pagesOf(book())[0]).toMatchObject({ root: { children: [{ id: a, caption: "子 A" }] } })
  expect(within(paper()).queryByRole("textbox")).toBeNull()
})

test("改行のあるキャプションを書くとき、1 行で描く節（伸びる・最大で固定）の入力Formは改行を ↵ の印で見せる。折り返す節は印を出さない", () => {
  const { store, id } = setup()
  const done = addTree(store, id, { caption: "根", children: [{ caption: "上\n下" }] })
  const a = done.fields!.root.children[0]!.id
  const paper = () => screen.getByRole("img", { name: "紙" })
  const marks = () => within(paper()).getByRole("textbox").querySelectorAll("[data-newline]").length
  fireEvent.doubleClick(paper().querySelector(`[data-node="${a}"]`)!)
  expect(marks()).toBe(1) // 既定は 20 字で固定
  fireEvent.keyDown(within(paper()).getByRole("textbox"), { key: "Escape" })
  act(() => {
    store.actions.perform("@matomezu/tree:node-update", { node: a, size: "wrap-10" }, { page: done.page })
  })
  fireEvent.doubleClick(paper().querySelector(`[data-node="${a}"]`)!)
  expect(marks()).toBe(0)
  expect(within(paper()).getByRole("textbox").textContent).toBe("上\n下")
})

// 認可ステップがアクション stopped を止めるプラグインを入れて開く
function frozen(stopped: readonly string[]) {
  const kit = pluginKit("@ex/freeze", defineMessages({ freeze: { en: "Frozen", ja: "凍結" } }))
  const freeze = definePluginUi(
    kit.plugin({
      permissions: [
        kit.definePermission({
          id: "freeze",
          title: "freeze",
          aiDescription: "the tree is frozen",
          denies: ({ action }) => stopped.includes(action.id),
        }),
      ],
    }),
    {},
  )
  return setup([freeze])
}

test("認可ステップが節を足す・書き換えるのを止めていれば、＋を出さず、ダブルクリックでも書き始めない", () => {
  const { store, id } = frozen(["@matomezu/tree:node-add", "@matomezu/tree:node-update", "@matomezu/tree:node-move"])
  const done = addTree(store, id, { caption: "根", children: [{ caption: "子 A" }] })
  const a = done.fields!.root.children[0]!.id
  const paper = () => screen.getByRole("img", { name: "紙" })
  expect(within(paper()).queryAllByRole("button")).toHaveLength(0)
  fireEvent.doubleClick(paper().querySelector(`[data-node="${a}"]`)!)
  expect(within(paper()).queryByRole("textbox")).toBeNull()
})

test("認可ステップが節とページの書き換えを止めていれば、F2 のコマンドは押せず、書き始めない", () => {
  const { store, id } = frozen(["@matomezu/tree:node-update", "@matomezu/base:page-update"])
  const done = addTree(store, id, { caption: "根", children: [{ caption: "子 A" }] })
  act(() => store.actions.select("s1", [done.fields!.root.children[0]!.id]))
  fireEvent.keyDown(window, { key: "F2" })
  expect(within(screen.getByRole("img", { name: "紙" })).queryByRole("textbox")).toBeNull()
})

test("Tab で選んでいる節に子を、Enter ですぐ後ろの兄弟を足して、空のキャプションから書き始める。根では Enter で兄弟を足さない", () => {
  const { store, id, book } = setup()
  const done = addTree(store, id, { caption: "根", children: [{ caption: "子 A" }, { caption: "子 B" }] })
  const [a, b] = done.fields!.root.children.map(n => n.id) as [string, string]
  const paper = () => screen.getByRole("img", { name: "紙" })
  const kids = () =>
    (pagesOf(book())[0] as unknown as { root: { children: { id: string; caption: string }[] } }).root.children
  fireEvent.keyDown(window, { key: "Enter" }) // 根
  expect(within(paper()).queryByRole("textbox")).toBeNull()
  expect(kids()).toHaveLength(2)
  fireEvent.pointerDown(paper().querySelector(`[data-node="${a}"]`)!, { button: 0 })
  fireEvent.keyDown(window, { key: "Enter" })
  const input = within(paper()).getByRole("textbox")
  expect(input.textContent).toBe("")
  writeRich(input, [["子 A2", true]])
  fireEvent.keyDown(input, { key: "Enter" })
  expect(kids().map(k => k.caption)).toEqual(["子 A", "**子 A2**", "子 B"])
  fireEvent.keyDown(window, { key: "Tab" })
  writeRich(within(paper()).getByRole("textbox"), "孫")
  fireEvent.keyDown(within(paper()).getByRole("textbox"), { key: "Enter" })
  expect(kids()[1]).toMatchObject({ children: [{ caption: "孫" }] })
  expect(kids()[2]!.id).toBe(b)
})

test("中央の木の根で Tab を押すと、子の少ない向きへ子を足す", () => {
  const { store, id, book } = setup()
  addTree(store, id, { caption: "根", children: [{ caption: "上", side: "up" }] }, { "@matomezu/tree:grow": "center" })
  fireEvent.keyDown(window, { key: "Tab" })
  fireEvent.keyDown(within(screen.getByRole("img", { name: "紙" })).getByRole("textbox"), { key: "Escape" })
  expect((pagesOf(book())[0] as unknown as { root: { children: unknown[] } }).root.children).toHaveLength(1) // 空のまま取り消せば消す
  fireEvent.keyDown(window, { key: "Tab" })
  writeRich(within(screen.getByRole("img", { name: "紙" })).getByRole("textbox"), "下")
  fireEvent.keyDown(within(screen.getByRole("img", { name: "紙" })).getByRole("textbox"), { key: "Enter" })
  expect((pagesOf(book())[0] as unknown as { root: { children: { side?: string }[] } }).root.children[1]).toMatchObject(
    {
      side: "down",
    },
  )
})

test("その場の編集は、同じ道具を選び直しても続き、道具が替わると終わる", () => {
  const { store, id } = setup()
  const done = addTree(store, id, { caption: "根", children: [{ caption: "子" }] })
  const editing = () => editingOf(screenOf(store.state.getState().window).stages[0]!)
  fireEvent.pointerDown(
    screen.getByRole("img", { name: "紙" }).querySelector(`[data-node="${done.fields!.root.children[0]!.id}"]`)!,
    {
      button: 0,
    },
  )
  fireEvent.keyDown(window, { key: "F2" })
  expect(editing()).toBe(CAPTION_EDIT)
  act(() => store.actions.setTool("s1", "@matomezu/tree:edit"))
  expect(editing()).toBe(CAPTION_EDIT)
  act(() => store.actions.setTool("s1", "@matomezu/base:hand"))
  expect(editing()).toBe("none")
})

test("Delete（Backspace）と節の右クリックのメニューの「削除」で、選んでいる節を子孫ごと消し、前の兄弟（無ければ親）を選ぶ。根は消せず、書いている間の Backspace は字を消すだけ", () => {
  const { store, id, book } = setup()
  const done = addTree(store, id, {
    caption: "根",
    children: [{ caption: "子 A" }, { caption: "子 B", children: [{ caption: "孫" }] }, { caption: "子 C" }],
  })
  const root = done.fields!.root
  const [a, b, c] = root.children.map(n => n.id) as [string, string, string]
  const paper = () => screen.getByRole("img", { name: "紙" })
  const selected = () => paper().querySelector('[data-selected="true"]')?.getAttribute("data-node")
  const kids = () =>
    ((pagesOf(book())[0] as unknown as { root: { children?: { id: string }[] } }).root.children ?? []).map(n => n.id)
  fireEvent.keyDown(window, { key: "Delete" }) // 根は消せない
  expect(kids()).toEqual([a, b, c])
  fireEvent.pointerDown(paper().querySelector(`[data-node="${b}"]`)!, { button: 0 })
  fireEvent.keyDown(window, { key: "Backspace" })
  expect(kids()).toEqual([a, c])
  expect(selected()).toBe(a) // 前の兄弟
  fireEvent.contextMenu(paper().querySelector(`[data-node="${c}"]`)!)
  const menu = screen.getByRole("menu")
  expect(
    within(menu)
      .getAllByRole("menuitem")
      .map(m => m.textContent),
  ).toEqual([
    "右プレスメニューSpace",
    "キャプションを書くF2",
    "節の色",
    "節の大きさ…",
    "切り取りCtrl+X",
    "コピーCtrl+C",
    "貼り付けCtrl+V",
    "削除Delete",
  ]) // キーを添える
  fireEvent.click(within(menu).getByRole("menuitem", { name: /^削除/ }))
  expect(kids()).toEqual([a])
  expect(selected()).toBe(a)
  fireEvent.keyDown(window, { key: "F2" })
  const input = within(paper()).getByRole("textbox")
  fireEvent.keyDown(input, { key: "Backspace" })
  expect(kids()).toEqual([a])
  fireEvent.keyDown(input, { key: "Delete" })
  expect(kids()).toEqual([a])
  fireEvent.keyDown(window, { key: "Delete" }) // その場の編集中は消さない
  expect(kids()).toEqual([a])
  fireEvent.keyDown(input, { key: "Escape" })
  fireEvent.keyDown(window, { key: "Delete" })
  expect(kids()).toEqual([])
  expect(selected()).toBe(root.id) // 親
})

test("中央の木の根には上下左右の 4 つの＋が出て、押した向きへ伸びる子を足す", () => {
  const { store, id, book } = setup()
  addTree(store, id, { caption: "根" }, { "@matomezu/tree:grow": "center" })
  const paper = () => screen.getByRole("img", { name: "紙" })
  expect(
    within(paper())
      .getAllByRole("button")
      .map(b => b.getAttribute("aria-label")),
  ).toEqual(["上に子を足す", "下に子を足す", "左に子を足す", "右に子を足す"])
  fireEvent.click(within(paper()).getByRole("button", { name: "上に子を足す" }))
  const input = within(paper()).getByRole("textbox")
  writeRich(input, "上の子")
  fireEvent.keyDown(input, { key: "Enter" })
  const child = (pagesOf(book())[0] as unknown as { root: { children: { id: string; side?: string }[] } }).root
    .children[0]!
  expect(child.side).toBe("up")
  const top = (n: string) => Number.parseFloat((paper().querySelector(`[data-node="${n}"]`) as HTMLElement).style.top)
  const rootTop = Number.parseFloat((paper().querySelector('[data-root="true"]') as HTMLElement).style.top)
  expect(top(child.id)).toBeLessThan(rootTop)
})

test("ロック中のブックでは編集の道具を使えず（斜めの線）、ハンドになって＋を出さない。外せば編集の道具に戻り、ロック中に切り替えてもハンドのまま", () => {
  const { store, id } = setup()
  addTree(store, id, { caption: "根" })
  const paper = () => screen.getByRole("img", { name: "紙" })
  expect(within(paper()).getAllByRole("button", { name: /子を足す/ }).length).toBeGreaterThan(0)
  act(() => {
    expect(store.actions.perform("@matomezu/base:book-lock", {}, { book: id }).ok).toBe(true)
  })
  const wheel = screen.getByRole("button", { name: "ハンドツール" })
  expect(wheel.querySelector('[data-unusable="true"]')).not.toBeNull()
  expect(within(paper()).queryAllByRole("button", { name: /子を足す/ })).toHaveLength(0)
  act(() => {
    expect(store.actions.perform("@matomezu/base:book-unlock", {}, { book: id }).ok).toBe(true)
  })
  expect(screen.getByRole("button", { name: "編集ツール" })).toBeTruthy()
  // ロック中に切り替えても、次の使える道具はハンド
  act(() => {
    expect(store.actions.perform("@matomezu/base:book-lock", {}, { book: id }).ok).toBe(true)
  })
  fireEvent.click(screen.getByRole("button", { name: "ハンドツール" }))
  expect(screen.getByRole("button", { name: "ハンドツール" })).toBeTruthy()
})

test("キャプションを書いている途中でブックがロックされると、その場の編集が終わり、外しても書いた字は戻らない", () => {
  const { store, id, book } = setup()
  const done = addTree(store, id, { caption: "根", children: [{ caption: "子 A" }] })
  const a = done.fields!.root.children[0]!.id
  const paper = () => screen.getByRole("img", { name: "紙" })
  fireEvent.doubleClick(paper().querySelector(`[data-node="${a}"]`)!)
  writeRich(within(paper()).getByRole("textbox"), "子 B")
  act(() => {
    expect(store.actions.perform("@matomezu/base:book-lock", {}, { book: id }).ok).toBe(true)
  })
  expect(within(paper()).queryByRole("textbox")).toBeNull()
  act(() => {
    expect(store.actions.perform("@matomezu/base:book-unlock", {}, { book: id }).ok).toBe(true)
  })
  expect(within(paper()).queryByRole("textbox")).toBeNull()
  expect(paper().querySelector(`[data-node="${a}"]`)?.textContent).toBe("子 A")
  fireEvent.keyDown(window, { key: "F2" })
  expect(within(paper()).getByRole("textbox").textContent).toBe("子 A")
  expect(pagesOf(book())[0]).toMatchObject({ root: { children: [{ id: a, caption: "子 A" }] } })
})

test("キャプションを書いている途中で確定のアクションが止められると、書いた字を捨ててその場の編集を終え、トーストで 1 回知らせる", () => {
  let on = false
  const kit = pluginKit("@ex/freeze", defineMessages({ freeze: { en: "Frozen", ja: "凍結" } }))
  const freeze = definePluginUi(
    kit.plugin({
      permissions: [
        kit.definePermission({
          id: "freeze",
          title: "freeze",
          aiDescription: "the captions are frozen",
          denies: ({ action }) =>
            on &&
            ["@matomezu/tree:node-update", "@matomezu/tree:node-remove", "@matomezu/base:page-update"].includes(
              action.id,
            ),
        }),
      ],
    }),
    {},
  )
  const { store, id, book } = setup([freeze])
  const done = addTree(store, id, { caption: "根", children: [{ caption: "子 A" }] })
  const a = done.fields!.root.children[0]!.id
  const paper = () => screen.getByRole("img", { name: "紙" })
  fireEvent.doubleClick(paper().querySelector(`[data-node="${a}"]`)!)
  writeRich(within(paper()).getByRole("textbox"), "子 B")
  on = true
  writeRich(within(paper()).getByRole("textbox"), "子 C") // 書き足すと、押せるかを問い直す
  expect(within(paper()).queryByRole("textbox")).toBeNull()
  expect(screen.getAllByRole("alert").map(t => t.textContent)).toEqual([
    expect.stringContaining("書けなくなったので、書いた字を捨てました"),
  ])
  on = false
  fireEvent.keyDown(window, { key: "F2" })
  expect(within(paper()).getByRole("textbox").textContent).toBe("子 A")
  expect(pagesOf(book())[0]).toMatchObject({ root: { children: [{ id: a, caption: "子 A" }] } })
})

test("消すのだけを認可ステップが止めていても、足したばかりの節の Escape はその場の編集を終える（節は消さずに残し、選びも外さない）", () => {
  const { store, id, book } = frozen(["@matomezu/tree:node-remove"])
  const done = addTree(store, id, { caption: "根" })
  const rootId = done.fields!.root.id
  const paper = () => screen.getByRole("img", { name: "紙" })
  fireEvent.click(within(paper()).getByRole("button", { name: "子を足す" }))
  const input = within(paper()).getByRole("textbox", { name: "キャプション" })
  writeRich(input, "子 A")
  fireEvent.keyDown(input, { key: "Escape" })
  expect(within(paper()).queryByRole("textbox")).toBeNull()
  const children = (pagesOf(book())[0] as unknown as { root: { children: { id: string; caption: string }[] } }).root
    .children
  expect(children.map(c => c.caption)).toEqual([""])
  expect(paper().querySelector('[data-selected="true"]')?.getAttribute("data-node")).toBe(children[0]!.id)
  expect(rootId).not.toBe(children[0]!.id)
  expect(screen.queryAllByRole("alert")).toHaveLength(0)
})

// A4 横の紙で、grow の向きなら入り、ほかの向きなら入らない子の数（なるべく多く）と、grow の向きで入る一番多い数
const A4 = { w: 1123, h: 794 }
const kids = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `k${i}`, caption: `子 ${i}` }))
const fitsWith = (n: number, grow: "down" | "right") =>
  layoutTree({ id: "r", caption: "根", children: kids(n) }, grow, A4).fits
const MOST_RIGHT = (() => {
  let n = 1
  while (fitsWith(n + 1, "right")) n++
  return n
})()

test("節を足すのが紙に入らなければ、node-add は断る。＋で断られたらトースト「紙に入りません」を出し、空の子は残らない", () => {
  const { store, id, book } = setup()
  const done = addTree(
    store,
    id,
    { caption: "根", children: kids(MOST_RIGHT).map(k => ({ caption: k.caption })) },
    { "@matomezu/tree:grow": "right" },
  )
  const root = done.fields!.root
  const count = () => (pagesOf(book())[0] as unknown as { root: { children: unknown[] } }).root.children.length
  act(() => {
    expect(
      store.actions.perform(
        "@matomezu/tree:node-add",
        { parent: root.id, nodes: [{ caption: "もう 1 つ" }] },
        { page: done.page },
      ).ok,
    ).toBe(false)
  })
  const paper = screen.getByRole("img", { name: "紙" })
  fireEvent.click(within(paper).getByRole("button", { name: "子を足す" }))
  expect(screen.getByRole("alert").textContent).toContain("紙に入りません")
  expect(count()).toBe(MOST_RIGHT)
  expect(within(paper).queryByRole("textbox")).toBeNull()
})

test("向きを変えると紙に入らなくなるなら、ページの設定の変更（page-update・pages-update）は断る。タイプの設定のダイアログでは、その向きをはじめから押せない", () => {
  const { store, id, book } = setup()
  expect(fitsWith(MOST_RIGHT, "down")).toBe(false) // 右へなら入り、下へなら入らない数
  const done = addTree(
    store,
    id,
    { caption: "根", children: kids(MOST_RIGHT).map(k => ({ caption: k.caption })) },
    { "@matomezu/tree:grow": "right" },
  )
  act(() => {
    expect(
      store.actions.perform(
        "@matomezu/base:page-update",
        { settings: { "@matomezu/tree:grow": "down" } },
        { page: done.page },
      ).ok,
    ).toBe(false)
    expect(
      store.actions.perform(
        "@matomezu/base:pages-update",
        { pages: "all", settings: { "@matomezu/tree:grow": "down" } },
        { book: id },
      ).ok,
    ).toBe(false)
  })
  expect(pagesOf(book())[0]).toMatchObject({ settings: { "@matomezu/tree:grow": "right" } })
  act(() => store.actions.openDialog("s1", "@matomezu/base:type-settings-dialog", { page: done.page }))
  const dialog = screen.getByRole("dialog", { name: "ツリー設定" })
  const grow = (name: string) =>
    within(within(dialog).getByRole("group", { name: "木の向き" })).getByRole("radio", { name }) as HTMLInputElement
  // 入らない向き（下へ・上へ）は、はじめから押せず、理由を行の下に添える
  expect(grow("下へ").disabled).toBe(true)
  expect(grow("上へ").disabled).toBe(true)
  expect(within(dialog).getByText("下へ：紙に入りません")).toBeTruthy()
  expect(grow("左へ").disabled).toBe(false)
  fireEvent.click(grow("左へ"))
  expect(pagesOf(book())[0]).toMatchObject({ settings: { "@matomezu/tree:grow": "left" } })
})

test("節の大きさ: ページの設定で選び方を変えると並べ直し、節のメニューの「節の大きさ」でその節だけ選べる（根には出さない）", () => {
  const { store, id, book } = setup()
  const long = "とても長いキャプションでこの節の幅を広げてしまう文"
  const done = addTree(store, id, { caption: "根", children: [{ caption: long }] })
  const a = done.fields!.root.children[0]!.id
  const paper = () => screen.getByRole("img", { name: "紙" })
  const node = () => paper().querySelector(`[data-node="${a}"]`) as HTMLElement
  expect(node().textContent!.endsWith("…")).toBe(true) // 既定は 20 字で固定
  act(() => {
    store.actions.perform(
      "@matomezu/base:page-update",
      { settings: { "@matomezu/tree:node-size": "wrap-10" } },
      { page: done.page },
    )
  })
  expect(node().textContent).toContain("\n")
  fireEvent.contextMenu(paper().querySelector('[data-root="true"]')!)
  expect(within(screen.getByRole("menu")).queryByRole("menuitem", { name: /^節の大きさ/ })).toBeNull()
  fireEvent.keyDown(window, { key: "Escape" })
  fireEvent.contextMenu(node())
  fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: /^節の大きさ/ }))
  const dialog = screen.getByRole("dialog", { name: "節の大きさ" })
  const select = within(dialog).getByRole("combobox", { name: "節の大きさ" }) as HTMLSelectElement
  expect(select.value).toBe("") // 継承
  expect(select.options[0]!.textContent).toBe("ページを継承（10 字で折り返す）")
  fireEvent.change(select, { target: { value: "grow" } })
  fireEvent.click(within(dialog).getByRole("button", { name: "確定" }))
  expect(pagesOf(book())[0]).toMatchObject({ root: { children: [{ id: a, size: "grow" }] } })
  expect(node().textContent).toBe(long)
})

test("節の色: 節のメニューの「節の色」で節のそばに色のスタンドを出し、子も根も選んだ色で塗る。代表色は押すとすぐ塗って閉じる。好きな色は外を押すと塗って閉じ、Esc は塗らずに閉じる。足した子は親の色を写す", () => {
  const { store, id, book } = setup()
  const done = addTree(store, id, { caption: "根", children: [{ caption: "子 A" }] })
  const root = done.fields!.root
  const a = root.children[0]!.id
  const paper = () => screen.getByRole("img", { name: "紙" })
  const nodeEl = (n: string) => paper().querySelector(`[data-node="${n}"]`) as HTMLElement
  const open = (n: string) => {
    fireEvent.contextMenu(nodeEl(n))
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: /^節の色/ }))
    return screen.getByRole("group", { name: "節の色" })
  }
  const pick = (n: string, color: string) => {
    const stand = open(n)
    fireEvent.click(within(stand).getByRole("button", { name: "好きな色" }))
    const picker = within(stand).getByRole("dialog", { name: "色を選ぶ" })
    fireEvent.change(within(picker).getByRole("textbox"), { target: { value: color } })
    fireEvent.keyDown(within(picker).getByRole("textbox"), { key: "Enter" })
    fireEvent.pointerDown(document.body) // 外を押すと、選んだ好きな色で塗って閉じる
    expect(screen.queryByRole("group", { name: "節の色" })).toBeNull()
  }
  // 代表色は押すとすぐ塗って閉じる
  fireEvent.click(within(open(a)).getByRole("button", { name: "テーマの色 1" }))
  expect(screen.queryByRole("group", { name: "節の色" })).toBeNull()
  expect(pagesOf(book())[0]).toMatchObject({ root: { children: [{ id: a, color: "primary" }] } })
  // Esc は、選んだ好きな色を塗らずに閉じる
  {
    const stand = open(a)
    fireEvent.click(within(stand).getByRole("button", { name: "好きな色" }))
    const picker = within(stand).getByRole("dialog", { name: "色を選ぶ" })
    fireEvent.change(within(picker).getByRole("textbox"), { target: { value: "#0000ff" } })
    fireEvent.keyDown(within(picker).getByRole("textbox"), { key: "Enter" })
    fireEvent.keyDown(window, { key: "Escape" })
    expect(screen.queryByRole("group", { name: "節の色" })).toBeNull()
    expect(pagesOf(book())[0]).toMatchObject({ root: { children: [{ id: a, color: "primary" }] } })
  }
  pick(a, "#ff0000")
  expect(pagesOf(book())[0]).toMatchObject({ root: { children: [{ id: a, color: "#ff0000" }] } })
  expect(nodeEl(a).style.getPropertyValue("--tree-node-fill")).toBe("#ff0000")
  pick(root.id, "#00ff00")
  expect(pagesOf(book())[0]).toMatchObject({ root: { color: "#00ff00" } })
  // 子 A を選んで、子を足す（親の色を写す）
  fireEvent.pointerDown(nodeEl(a), { button: 0 })
  fireEvent.click(within(paper()).getByRole("button", { name: "子を足す" }))
  const input = within(paper()).getByRole("textbox")
  writeRich(input, "孫")
  fireEvent.keyDown(input, { key: "Enter" })
  expect(pagesOf(book())[0]).toMatchObject({
    root: { children: [{ id: a, children: [{ caption: "孫", color: "#ff0000" }] }] },
  })
})

test("根は F2・ダブルクリックで根の編集のダイアログを開き、キャプション・本文・本文を描くかを直せば、すぐ書く。本文を描けば根の中に出る。タイプの設定のダイアログには根の項目が無い", () => {
  const { store, id, book } = setup()
  const done = addTree(store, id, { caption: "根", children: [{ caption: "子" }] })
  const paper = () => screen.getByRole("img", { name: "紙" })
  const rootEl = () => paper().querySelector('[data-root="true"]') as HTMLElement
  fireEvent.keyDown(window, { key: "F2" })
  let dialog = screen.getByRole("dialog", { name: "根の編集" })
  expect(within(paper()).queryByRole("textbox")).toBeNull() // 根はその場で書かない
  const caption = within(dialog).getByLabelText("キャプション")
  fireEvent.change(caption, { target: { value: "代表" } })
  fireEvent.keyDown(caption, { key: "Enter" })
  const body = within(dialog).getByLabelText("本文")
  writeRich(body, "本文の一行目")
  fireEvent.blur(body)
  fireEvent.click(within(dialog).getByRole("switch", { name: "紙に描く" }))
  fireEvent.click(within(dialog).getByRole("button", { name: "閉じる" }))
  expect(pagesOf(book())[0]).toMatchObject({
    id: done.page,
    root: { caption: "代表", body: "本文の一行目", showBody: true },
  })
  expect(rootEl().textContent).toBe("代表本文の一行目")
  const before = Number.parseFloat(rootEl().style.height)
  fireEvent.doubleClick(rootEl())
  dialog = screen.getByRole("dialog", { name: "根の編集" })
  fireEvent.click(within(dialog).getByRole("switch", { name: "紙に描く" }))
  fireEvent.click(within(dialog).getByRole("button", { name: "閉じる" }))
  expect(Number.parseFloat(rootEl().style.height)).toBeLessThan(before)
  expect(pagesOf(book())[0]).not.toHaveProperty("root.showBody")
  fireEvent.contextMenu(paper())
  fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "ツリー設定…" }))
  dialog = screen.getByRole("dialog", { name: "ツリー設定" })
  expect(within(dialog).queryByLabelText("キャプション")).toBeNull()
})

test("本文を描くかは、切り替えたら書けない（refused が理由を返す）なら押せず、理由を下に出す", () => {
  const { store, id, book } = setup()
  addTree(store, id, { caption: "根" })
  cleanup()
  const asked: unknown[] = []
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <TreeRootFields
        page={pagesOf(book())[0]!}
        disabled={false}
        refused={fields => {
          asked.push(fields)
          return "紙に入りません"
        }}
      />
    </MatomezuProvider>,
  )
  expect((screen.getByRole("switch", { name: "紙に描く" }) as HTMLButtonElement).disabled).toBe(true)
  expect(screen.getByText("紙に入りません")).toBeTruthy()
  expect(asked).toContainEqual({ root: { showBody: true } })
})

test("本文を描いている根で、描くのをやめたら書けないなら、スイッチは入のまま押せない", () => {
  const { store, id, book } = setup()
  addTree(store, id, { caption: "根", body: "本文", showBody: true })
  cleanup()
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <TreeRootFields page={pagesOf(book())[0]!} disabled={false} refused={() => "紙に入りません"} />
    </MatomezuProvider>,
  )
  const draw = screen.getByRole("switch", { name: "紙に描く" }) as HTMLButtonElement
  expect([draw.disabled, draw.getAttribute("aria-checked")]).toEqual([true, "true"])
})

test("書く前の根の本文は書きかけ置き場に預け、書いたら外す", () => {
  const { store, id } = setup()
  addTree(store, id, { caption: "根" })
  fireEvent.keyDown(window, { key: "F2" })
  const body = within(screen.getByRole("dialog", { name: "根の編集" })).getByLabelText("本文")
  writeRich(body, "書きかけ")
  expect(store.unfinishedToCarry().map(u => u.text)).toEqual(["書きかけ"])
  fireEvent.blur(body)
  expect(store.unfinishedToCarry()).toEqual([])
})

test("根の編集のダイアログで、ページのロック中は根の項目を押せない", () => {
  const { store, id, book } = setup()
  const done = addTree(store, id, { caption: "根" })
  act(() => store.actions.openDialog("s1", "@matomezu/tree:root-edit", { page: done.page }))
  const dialog = screen.getByRole("dialog", { name: "根の編集" })
  const caption = within(dialog).getByRole("textbox", { name: "キャプション" }) as HTMLInputElement
  fireEvent.change(caption, { target: { value: "幹" } })
  fireEvent.blur(caption)
  expect(pagesOf(book())[0]).toMatchObject({ root: { caption: "幹" } })
  act(() => {
    expect(store.actions.perform("@matomezu/base:page-lock", {}, { page: done.page }).ok).toBe(true)
  })
  expect(caption.closest("fieldset")?.disabled).toBe(true)
  // 根の本文（見たまま書く入力Form）は fieldset が効かないので、自分で書けなくする
  const body = within(dialog).getByRole("textbox", { name: "本文" })
  expect(body.getAttribute("aria-disabled")).toBe("true")
  expect(body.getAttribute("contenteditable")).toBe("false")
})

test("節の形: ページの設定で下線を選ぶと、子の節を下線の形で描き、その場で書く間も下線（根は箱のまま）", () => {
  const { store, id } = setup()
  const done = addTree(store, id, { caption: "根", children: [{ caption: "子" }] })
  const paper = () => screen.getByRole("img", { name: "紙" })
  expect(paper().querySelector('[data-root="true"]')!.getAttribute("data-shape")).toBe("box")
  act(() => {
    store.actions.perform(
      "@matomezu/base:page-update",
      { settings: { "@matomezu/tree:node-shape": "underline" } },
      { page: done.page },
    )
  })
  expect([...paper().querySelectorAll("[data-node]")].map(n => n.getAttribute("data-shape"))).toEqual([
    "box",
    "underline",
  ])
  fireEvent.pointerDown(paper().querySelector(`[data-node="${done.fields!.root.children[0]!.id}"]`)!, { button: 0 })
  fireEvent.keyDown(window, { key: "F2" })
  expect(within(paper()).getByRole("textbox").getAttribute("data-shape")).toBe("underline") // 書いている間も下線
})

test("線の形: ページの設定で曲線を選ぶと、親から子への線を曲線で描く", () => {
  const { store, id } = setup()
  const done = addTree(store, id, { caption: "根", children: [{ caption: "子" }] })
  const path = () => screen.getByRole("img", { name: "紙" }).querySelector("svg path")!.getAttribute("d")!
  expect(path()).toContain(" V") // 既定は折れ線
  act(() => {
    store.actions.perform(
      "@matomezu/base:page-update",
      { settings: { "@matomezu/tree:line-shape": "curve" } },
      { page: done.page },
    )
  })
  expect(path()).toContain(" C")
})

test("編集の道具では 125% で、選んでいる節のほかを少し暗くし、Home で根を選ぶ。ハンドにすると 100% に戻り、暗くしない", () => {
  const { store, id } = setup()
  const done = addTree(store, id, { caption: "根", children: [{ caption: "子", children: [{ caption: "孫" }] }] })
  const zoom = () => screenOf(store.state.getState().window).stages[0]!.zoom
  const paper = () => screen.getByRole("img", { name: "紙" })
  const selected = () => paper().querySelector('[data-selected="true"]')?.getAttribute("data-node")
  expect(zoom()).toBe(1.25)
  expect(paper().querySelectorAll("[data-spotlight]")).toHaveLength(1)
  const grand = done.fields!.root.children[0]!.children![0]!.id
  fireEvent.pointerDown(paper().querySelector(`[data-node="${grand}"]`)!, { button: 0 })
  expect(selected()).toBe(grand)
  fireEvent.keyDown(window, { key: "Home" })
  expect(selected()).toBe(done.fields!.root.id)
  fireEvent.click(screen.getByRole("button", { name: "編集ツール" }))
  expect(zoom()).toBe(1)
  expect(paper().querySelectorAll("[data-spotlight]")).toHaveLength(0)
  // ハンドでは根を選ぶコマンドが使えないので、Home はステージの範囲の「見え方を戻す」に進む
  act(() => store.actions.zoomStage("s1", 0.75))
  fireEvent.keyDown(window, { key: "Home" })
  expect(zoom()).toBe(1)
})

test("book-create は、最初のページのタイプが選んだページの設定の項目を受け、形に合わない値は断る", () => {
  const { store } = setup()
  const tree = (title: string, settings: Record<string, unknown>) =>
    store.actions.perform("@matomezu/base:book-create", {
      into: HOME_ID,
      title,
      page: { type: "@matomezu/tree:tree", settings, fields: { root: { caption: "根" } } },
    })
  act(() => {
    expect(tree("左の木", { "@matomezu/tree:grow": "left" }).ok).toBe(true)
    expect(tree("変な木", { "@matomezu/tree:grow": "sideways" }).ok).toBe(false)
    // 確かめと整え方は page-update と同じ（表に無いテーマは断る）
    expect(tree("テーマの無い木", { "@matomezu/base:page-theme": "no-such-theme" }).ok).toBe(false)
  })
  const made = Object.values(store.state.getState().books).find(b => b.title === "左の木")!
  expect(pagesOf(made)[0]).toMatchObject({ settings: { "@matomezu/tree:grow": "left" } })
})
