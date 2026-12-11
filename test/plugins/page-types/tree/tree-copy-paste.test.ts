// ツリーの節のコピー・切り取り・貼り付け（plugins/page-types/tree の clip.ts と copy-paste.ts）。土台の matomezuクリップ置き場とイベントの待ち方は test/core/clipboard.test.ts で見る

import { expect, test } from "bun:test"
import { pagesOf } from "../../../../web/src/core/book"
import { NO_WINDOW_CLIP } from "../../../../web/src/core/clipboard"
import { screenOf } from "../../../../web/src/core/window"
import { CLIPBOARD_KEYS } from "../../../../web/src/host-client/window-io"
import { clipOfData, clipText } from "../../../../web/src/plugins/page-types/tree/clip"
import type { NewNode, TreeRoot } from "../../../../web/src/plugins/page-types/tree/node"
import type { StoreOptions } from "../../../../web/src/store/options"
import { TREE, testBook, testPage } from "../../../lineup"
import { newStore } from "../../../support"

// 根 r（本文あり）の下に、子 a（大きさと色あり。孫 a1 は色なし）と子 b
const ROOT: TreeRoot = {
  id: "r",
  caption: "**根**",
  body: "本文",
  showBody: true,
  children: [
    { id: "a", caption: "A", size: "fixed-20", color: "danger", children: [{ id: "a1", caption: "A1" }] },
    { id: "b", caption: "B" },
  ],
}

const treeBook = (grow = "right") =>
  testBook("b1", "木", [
    testPage(TREE, "p1", { root: ROOT, settings: { "@matomezu/tree:grow": grow } } as never),
    testPage(TREE, "p2", { title: "2", root: { id: "s", caption: "S" } } as never),
  ])

const ready = (options: { grow?: string; clipboardEventOf?: StoreOptions["clipboardEventOf"] } = {}) => {
  const store = newStore({
    books: [treeBook(options.grow)],
    ...(options.clipboardEventOf ? { clipboardEventOf: options.clipboardEventOf } : {}),
  })
  store.actions.setTool("s1", "@matomezu/tree:edit")
  return store
}
type Store = ReturnType<typeof ready>
const rootOf = (store: Store, index = 0) =>
  (pagesOf(store.state.getState().books.b1!)[index] as unknown as { root: TreeRoot }).root
const command = (store: Store, id: string) =>
  (store.actions.command as (stage: string, id: string) => boolean)("s1", `@matomezu/tree:${id}`)
const windowClip = (store: Store) => {
  const clip = store.state.getState().windowClip
  return clip !== NO_WINDOW_CLIP && clip.kind === "@matomezu/tree:node" ? (clip.data as NewNode) : undefined
}
const selection = (store: Store) => screenOf(store.state.getState().window).stages[0]?.selection ?? []
const toasts = (store: Store) => store.state.getState().toasts.length

test("コピーは選んだ節を子孫ごと、id と向きを落として写し、ブックを変えない", () => {
  const store = ready()
  store.actions.select("s1", ["a"])
  const before = JSON.stringify(rootOf(store))
  expect(command(store, "node-copy")).toBe(true)
  expect(windowClip(store)).toEqual({
    caption: "A",
    size: "fixed-20",
    color: "danger",
    children: [{ caption: "A1" }],
  })
  expect(JSON.stringify(rootOf(store))).toBe(before)
})

test("根を写すと、本文を落としてキャプション・色・子孫を運ぶ。根は切り取れない", () => {
  const store = ready()
  store.actions.select("s1", ["r"])
  expect(command(store, "node-copy")).toBe(true)
  expect(windowClip(store)).toEqual({
    caption: "**根**",
    children: [{ caption: "A", size: "fixed-20", color: "danger", children: [{ caption: "A1" }] }, { caption: "B" }],
  })
  expect(command(store, "node-cut")).toBe(false)
})

test("切り取りは子孫ごと消して前の兄弟を選び、写しを置く", () => {
  const store = ready()
  store.actions.select("s1", ["b"])
  expect(command(store, "node-cut")).toBe(true)
  expect(rootOf(store).children?.map(c => c.id)).toEqual(["a"])
  expect(selection(store)).toEqual(["a"])
  expect(windowClip(store)).toEqual({ caption: "B" })
})

test("貼り付けは選んだ節の最後の子に、大きさごと貼って貼った節を選ぶ。色の無い節は親の色を受け継ぐ", () => {
  const store = ready()
  expect(command(store, "node-paste")).toBe(false) // 置き場が空なら押せない
  store.actions.select("s1", ["a"])
  command(store, "node-copy")
  store.actions.select("s1", ["b"])
  expect(command(store, "node-paste")).toBe(true)
  const pasted = rootOf(store).children?.[1]?.children?.[0]
  expect(pasted).toMatchObject({ caption: "A", size: "fixed-20", color: "danger", children: [{ caption: "A1" }] })
  expect(selection(store)).toEqual([pasted!.id])

  store.actions.select("s1", ["a1"])
  command(store, "node-copy")
  store.actions.select("s1", ["a"])
  command(store, "node-paste")
  expect(rootOf(store).children?.[0]?.children?.[1]).toMatchObject({ caption: "A1", color: "danger" })
})

test("中央の木の根に貼ると、Tab と同じく子の少ない側に付く", () => {
  const store = ready({ grow: "center" })
  store.actions.select("s1", ["b"])
  command(store, "node-copy")
  store.actions.select("s1", ["r"])
  command(store, "node-paste")
  // a と b はどちらも右（side なし）なので、子の無い側へ
  expect(rootOf(store).children?.at(-1)?.side).toBeDefined()
  expect(rootOf(store).children?.at(-1)?.side).not.toBe("right")
})

test("ほかのツリーのページにも貼れる", () => {
  const store = ready()
  store.actions.select("s1", ["a"])
  command(store, "node-copy")
  store.actions.openPage("s1", "p2")
  store.actions.select("s1", ["s"])
  expect(command(store, "node-paste")).toBe(true)
  expect(rootOf(store, 1).children?.[0]).toMatchObject({ caption: "A", children: [{ caption: "A1" }] })
})

test("その場の編集中と、編集の道具でないときは、3 つとも出ない", () => {
  const store = ready()
  store.actions.select("s1", ["a"])
  command(store, "node-copy")
  store.actions.select("s1", ["b"])
  command(store, "node-edit")
  expect(command(store, "node-copy")).toBe(false)
  expect(command(store, "node-cut")).toBe(false)
  expect(command(store, "node-paste")).toBe(false)

  const hand = ready()
  hand.actions.select("s1", ["a"])
  hand.actions.setTool("s1", "@matomezu/base:hand")
  expect(command(hand, "node-copy")).toBe(false)
})

// OS のクリップボード: キーはクリップボードのイベントを待ち、そのイベントの運ぶ物に書き・読む
const transfer = () => {
  const data = new Map<string, string>()
  return {
    data,
    getData: (format: string) => data.get(format) ?? "",
    setData: (format: string, value: string) => void data.set(format, value),
    files: [],
  }
}
const HOST = "http://localhost:1"
const readyClip = () => ready({ clipboardEventOf: key => CLIPBOARD_KEYS[key] })
const SCOPES = ["@matomezu/tree:tree"]

test("キーのコピーは、字下げしたキャプションの字も書き、別の窓のキーの貼り付けがそれを貼る", () => {
  const from = readyClip()
  from.actions.select("s1", ["r"])
  expect(from.actions.pressKey("Mod+C", SCOPES)).toBe("waits")
  const carried = transfer()
  expect(from.clipboardEvent("copy", carried, HOST)).toBe(true)
  expect(carried.data.get("text/plain")).toBe("根\n\tA\n\t\tA1\n\tB")

  const to = readyClip()
  to.actions.select("s1", ["b"])
  expect(to.actions.pressKey("Mod+V", SCOPES)).toBe("waits")
  expect(to.clipboardEvent("paste", carried, HOST)).toBe(true)
  expect(rootOf(to).children?.[1]?.children?.[0]).toMatchObject({ caption: "**根**" })
  expect(windowClip(to)?.caption).toBe("**根**") // matomezuクリップ置き場にも置く（右クリックの貼り付けで貼れる）
})

test("ほかの常駐でコピーした物はトーストで断る", () => {
  const from = readyClip()
  from.actions.select("s1", ["a"])
  from.actions.pressKey("Mod+C", SCOPES)
  const carried = transfer()
  from.clipboardEvent("copy", carried, "http://other:1")

  const to = readyClip()
  to.actions.select("s1", ["b"])
  to.actions.pressKey("Mod+V", SCOPES)
  expect(to.clipboardEvent("paste", carried, HOST)).toBe(true)
  expect(rootOf(to).children?.[1]?.children).toBeUndefined()
  expect(toasts(to)).toBe(1)
})

test("写しの形を確かめる（id の付いた物や、知らない大きさは受けない）。字は装飾を外し、行の中の改行を空白にする", () => {
  expect(clipOfData({ caption: "x", children: [{ caption: "y" }] })).toEqual({
    caption: "x",
    children: [{ caption: "y" }],
  })
  expect(clipOfData({ id: "x", caption: "x" })).toBeNull()
  expect(clipOfData({ caption: "x", size: "huge" })).toBeNull()
  expect(clipText({ caption: "{red:赤}\n二行" })).toBe("赤 二行")
})
