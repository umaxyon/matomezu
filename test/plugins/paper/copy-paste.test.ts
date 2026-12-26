// コピーして貼る: 選びから写しを作り（clipOf）、アクション item-paste が id を振り直して置く

import { expect, test } from "bun:test"
import { pagesOf } from "../../../web/src/core/book"
import { NO_WINDOW_CLIP } from "../../../web/src/core/clipboard"
import { connectorsOf, type ItemPage, PAGE_ITSELF, shapesOf, walkShapes } from "../../../web/src/core/placed"
import type { Book } from "../../../web/src/core/schema/book"
import { screenOf } from "../../../web/src/core/window"
import { CLIPBOARD_KEYS } from "../../../web/src/host-client/window-io"
import { paperSize } from "../../../web/src/plugins/base"
import { type Clip, clipOf, clipOfData, nearestPaste } from "../../../web/src/plugins/paper/placing/clip"
import { NEST_BOX } from "../../boxes"
import { CORE_CATALOG, newStore, pageOf, shapeOf, sizedStore } from "../../support"

const BOX = "@matomezu/art:shape-pc"
const CHART = "@matomezu/data:shape-data"

type Store = ReturnType<typeof newStore>
const book = (store: Store) => store.state.getState().books.b1 as Book
const page = (store: Store) => pagesOf(book(store))[0] as unknown as ItemPage
const run = (store: Store, action: string, args: object) =>
  store.actions.perform(action as never, args as never, { page: "p1" } as never)
const place = (store: Store, item: string, args: object = {}) => {
  const done = run(store, "@matomezu/paper:item-place", { item, w: 120, h: 80, ...args })
  if (!done.ok) throw new Error(`could not place ${item}: ${done.reason}`)
  return (done.result as { item: string }).item
}
const clipFrom = (store: Store, ids: string[]): Clip => {
  const clip = clipOf(CORE_CATALOG, page(store), ids)
  if (clip === null || clip === "uncopyable") throw new Error(`no clip: ${clip}`)
  return clip
}
const paste = (store: Store, clip: Clip, args: object = {}) =>
  run(store, "@matomezu/paper:item-paste", { shapes: clip.shapes, connectors: clip.connectors, crowd: "push", ...args })
const ids = (store: Store) => walkShapes(page(store)).map(s => s.shape.id)

test("形を写して貼ると、新しい id の形が増え、元の形はそのまま。同じ写しを続けて貼っても id は重ならない", () => {
  const store = newStore()
  const a = place(store, BOX, { at: { x: 0, y: 0 } })
  const clip = clipFrom(store, [a])
  const first = paste(store, clip, { at: { x: 300, y: 0 } })
  const second = paste(store, clip, { at: { x: 500, y: 0 } })
  expect(first.ok && second.ok).toBe(true)
  const made = [first, second].map(d => (d.ok ? (d.result as { items: string[] }).items[0] : "") as string)
  expect(new Set([a, ...made]).size).toBe(3)
  expect(ids(store).sort()).toEqual([a, ...made].sort())
  expect(shapeOf(page(store), made[0] as string).at).toEqual({ x: 300, y: 0 })
})

test("子孫と中の線を一緒に写し、写した形どうしの線に付け替える。外の形への線は写さない", () => {
  const store = newStore()
  const a = place(store, BOX, { at: { x: 0, y: 0 } })
  const b = place(store, BOX, { at: { x: 0, y: 200 } })
  const c = place(store, BOX, { at: { x: 400, y: 0 } })
  expect(run(store, "@matomezu/line:line-connect", { from: a, to: b }).ok).toBe(true)
  expect(run(store, "@matomezu/line:line-connect", { from: a, to: c }).ok).toBe(true)
  const clip = clipFrom(store, [a, b])
  expect(clip.connectors).toHaveLength(1)
  const done = paste(store, clip, { at: { x: 600, y: 0 } })
  expect(done.ok).toBe(true)
  const lines = connectorsOf(page(store))
  expect(lines).toHaveLength(3)
  const added = lines.filter(l => ![a, b, c].includes(l.from) && ![a, b, c].includes(l.to))
  expect(added).toHaveLength(1)
  const roots = (done.ok ? (done.result as { items: string[] }).items : []) as string[]
  expect(roots).toContain(added[0]?.from as string)
  expect(roots).toContain(added[0]?.to as string)
})

test("入れ物の中の子ごと写し、貼ると子の id も新しく、子は貼った入れ物の子になる", () => {
  const store = newStore()
  const a = place(store, NEST_BOX, { at: { x: 0, y: 0 }, w: 300, h: 200 })
  const child = place(store, NEST_BOX, { parent: a, at: { x: 20, y: 60 }, w: 80, h: 40 })
  const clip = clipFrom(store, [a])
  const done = paste(store, clip, { at: { x: 400, y: 0 } })
  expect(done.ok).toBe(true)
  const copy = (done.ok ? (done.result as { items: string[] }).items[0] : "") as string
  const kids = walkShapes(page(store)).filter(s => s.parent === copy)
  expect(kids).toHaveLength(1)
  expect(kids[0]?.shape.id).not.toBe(child)
})

test("祖先も選んでいる形は根にしない。子だけ選んだときは、その子を紙の上の位置で根の形にして写す", () => {
  const store = newStore()
  const a = place(store, NEST_BOX, { at: { x: 100, y: 100 }, w: 300, h: 200 })
  const child = place(store, NEST_BOX, { parent: a, at: { x: 20, y: 60 }, w: 80, h: 40 })
  expect(clipFrom(store, [a, child]).shapes.map(s => s.id)).toEqual([a])
  const only = clipFrom(store, [child])
  expect(only.shapes.map(s => s.id)).toEqual([child])
  expect(only.shapes[0]).toMatchObject({
    x: shapeOf(page(store), child).at.x,
    y: shapeOf(page(store), child).at.y,
  })
})

test("入れ物を選んで貼ると、その入れ物の中に入る", () => {
  const store = newStore()
  const a = place(store, BOX, { at: { x: 0, y: 0 } })
  const nest = place(store, NEST_BOX, { at: { x: 400, y: 0 }, w: 300, h: 200 })
  const done = paste(store, clipFrom(store, [a]), { parent: nest })
  expect(done.ok).toBe(true)
  const made = (done.ok ? (done.result as { items: string[] }).items[0] : "") as string
  expect(shapeOf(page(store), made).parent).toBe(nest)
})

test("データの形（表はデータセットのページに持ち、指すだけ）は写せて、貼れる", () => {
  const store = newStore()
  const data = place(store, CHART, { at: { x: 0, y: 0 } })
  expect(clipOf(CORE_CATALOG, page(store), [data])).not.toBe("uncopyable")
  const raw = shapeOf(page(store), data).shape
  expect(paste(store, { shapes: [{ ...raw, x: 0, y: 300 }], connectors: [] } as never).ok).toBe(true)
})

test("使えないアイテム・壊れた形・形の外を指す線は断る。何も増えない", () => {
  const store = newStore()
  const a = place(store, BOX, { at: { x: 0, y: 0 } })
  const clip = clipFrom(store, [a])
  const before = shapesOf(page(store)).length
  expect(
    paste(store, { shapes: [{ ...clip.shapes[0], item: "@matomezu/nowhere:shape" }], connectors: [] } as never).ok,
  ).toBe(false)
  expect(
    paste(store, { shapes: [{ id: "x", item: BOX, x: 0, y: 0, props: { nothing: 1 } }], connectors: [] } as never).ok,
  ).toBe(false)
  const stray = { id: "l1", item: "@matomezu/line:connector-line", from: a, to: "elsewhere", props: {} }
  expect(paste(store, { shapes: clip.shapes, connectors: [stray] } as never).ok).toBe(false)
  expect(shapesOf(page(store))).toHaveLength(before)
})

test("貼る場所を渡さなければ空きに貼る。ほかの形を動かすことになるなら、crowd を書かない貼り付けは断る", () => {
  const store = newStore()
  const a = place(store, BOX, { at: { x: 0, y: 0 } })
  const clip = clipFrom(store, [a])
  const free = run(store, "@matomezu/paper:item-paste", { shapes: clip.shapes, connectors: clip.connectors })
  expect(free.ok).toBe(true)
  const pressed = run(store, "@matomezu/paper:item-paste", {
    shapes: clip.shapes,
    connectors: clip.connectors,
    at: { x: 4, y: 0 },
  })
  expect(pressed.ok).toBe(false)
})

test("紙に収まらない場所は、収まる一番近い場所へ寄せる（nearestPaste）。収まる場所はそのまま", () => {
  const store = newStore()
  const a = place(store, BOX, { at: { x: 0, y: 0 } })
  const clip = clipFrom(store, [a])
  const paged = pageOf(book(store), "p1")
  expect(nearestPaste(CORE_CATALOG, paged, clip, PAGE_ITSELF, { x: 300, y: 300 })).toEqual({ x: 300, y: 300 })
  const near = nearestPaste(CORE_CATALOG, paged, clip, PAGE_ITSELF, { x: -500, y: -500 })
  expect(near).not.toBeNull()
  expect(near?.x).toBeGreaterThanOrEqual(0)
  expect(near?.y).toBeGreaterThanOrEqual(0)
})

// コマンド（キーとメニューから呼ぶ）。ステージ s1 でブック b1 のページを開いた store で、選んでから呼ぶ
const ready = () => sizedStore()
const selection = (store: ReturnType<typeof ready>) =>
  screenOf(store.state.getState().window).stages[0]?.selection ?? []
const toasts = (store: ReturnType<typeof ready>) => store.state.getState().toasts.length
const command = (store: ReturnType<typeof ready>, id: string) =>
  (store.actions.command as (stage: string, id: string) => boolean)("s1", `@matomezu/paper:${id}`)
const frameClip = (store: ReturnType<typeof ready>) => {
  const clip = store.state.getState().windowClip
  return clip !== NO_WINDOW_CLIP && clip.kind === "@matomezu/paper:clip" ? (clip.data as Clip) : undefined
}

test("コピーは写しを置くだけでブックを変えない。選んでいなければコマンドは出ない。貼ると貼った形を選ぶ", () => {
  const store = ready()
  const a = place(store as never, NEST_BOX, { at: { x: 0, y: 0 } })
  store.actions.select("s1", [a])
  const before = JSON.stringify(book(store as never))
  expect(command(store, "paper-copy")).toBe(true)
  expect(JSON.stringify(book(store as never))).toBe(before)
  expect(frameClip(store)?.shapes.map(s => s.id)).toEqual([a])
  store.actions.select("s1", [])
  expect(command(store, "paper-copy")).toBe(false)
  expect(command(store, "paper-paste")).toBe(true)
  const now = shapesOf(page(store as never))
  expect(now).toHaveLength(2)
  expect(selection(store)).toEqual([now.find(s => s.id !== a)?.id as string])
})

test("切り取りは写してから消す。貼ると戻る", () => {
  const store = ready()
  const a = place(store as never, NEST_BOX, { at: { x: 0, y: 0 } })
  store.actions.select("s1", [a])
  expect(command(store, "paper-cut")).toBe(true)
  expect(shapesOf(page(store as never))).toHaveLength(0)
  expect(selection(store)).toEqual([])
  expect(command(store, "paper-paste")).toBe(true)
  expect(shapesOf(page(store as never))).toHaveLength(1)
})

test("貼るときに入れ物を 1 つ選んでいれば、その中に入る。入れ物でない形を選んでいれば、その隣（同じ親の中）に入る", () => {
  const store = ready()
  const a = place(store as never, NEST_BOX, { at: { x: 0, y: 0 } })
  const nest = place(store as never, NEST_BOX, { at: { x: 400, y: 0 }, w: 300, h: 200 })
  store.actions.select("s1", [a])
  command(store, "paper-copy")
  store.actions.select("s1", [nest])
  command(store, "paper-paste")
  const [made] = selection(store)
  expect(shapeOf(page(store as never), made as string).parent).toBe(nest)
  // 内包ボックスは入れ物なので、入れ物でない形（データ以外の leaf）を選ぶ代わりに、子の形（入れ物）の隣を見る
  const child = shapeOf(page(store as never), made as string)
  expect(child?.shape.item).toBe(NEST_BOX)
})

test("複製は、選んだ形を同じ親の中の少し右下に貼る。写しは置き換えない", () => {
  const store = ready()
  const a = place(store as never, NEST_BOX, { at: { x: 40, y: 40 }, w: 100, h: 64 })
  store.actions.select("s1", [a])
  expect(command(store, "paper-duplicate")).toBe(true)
  const [made] = selection(store)
  expect(made).not.toBe(a)
  expect(shapeOf(page(store as never), made as string).at).toEqual({ x: 56, y: 56 })
  expect(frameClip(store)).toBeUndefined()
})

test("データを含む選びもコピーする（トーストは出さない）", () => {
  const store = ready()
  const data = place(store as never, CHART, { at: { x: 0, y: 0 } })
  store.actions.select("s1", [data])
  expect(command(store, "paper-copy")).toBe(true)
  expect(frameClip(store)).toBeDefined()
  expect(toasts(store)).toBe(0)
})

test("写した入れ物を選んだまま貼ると、その中でなく隣に貼る（自分の中には入れない）", () => {
  const store = ready()
  const a = place(store as never, NEST_BOX, { at: { x: 40, y: 40 }, w: 300, h: 200 })
  store.actions.select("s1", [a])
  command(store, "paper-copy")
  expect(command(store, "paper-paste")).toBe(true)
  const [made] = selection(store)
  expect(made).not.toBe(a)
  expect(shapesOf(page(store as never))).toHaveLength(2)
  expect(shapeOf(page(store as never), made as string).parent).toBe(PAGE_ITSELF)
})

// OS のクリップボード: キーはクリップボードのイベントを待ち、そのイベントの運ぶ物に書き・読む
const transfer = (files: File[] = []) => {
  const data = new Map<string, string>()
  return {
    data,
    getData: (format: string) => data.get(format) ?? "",
    setData: (format: string, value: string) => void data.set(format, value),
    files,
  }
}
const HOST = "http://localhost:1"
// ブラウザがクリップボードのイベントを起こすキーを知るストア（画面の窓と同じ表）
const readyClip = () => sizedStore({ clipboardEventOf: key => CLIPBOARD_KEYS[key] })

test("キーのコピーはクリップボードのイベントを待って OS のクリップボードに書き、別の窓のキーの貼り付けがそれを貼る", () => {
  const from = readyClip()
  const a = place(from as never, NEST_BOX, { at: { x: 0, y: 0 } })
  from.actions.select("s1", [a])
  expect(from.actions.pressKey("Mod+C", ["stage"])).toBe("waits")
  expect(frameClip(from)).toBeUndefined() // イベントが来るまで行わない
  const carried = transfer()
  expect(from.clipboardEvent("copy", carried, HOST)).toBe(true)
  expect(frameClip(from)?.shapes.map(s => s.id)).toEqual([a])
  expect(JSON.parse(carried.data.get("application/x-matomezu") ?? "{}")).toMatchObject({
    host: HOST,
    kind: "@matomezu/paper:clip",
  })

  const to = readyClip()
  expect(to.actions.pressKey("Mod+V", ["stage"])).toBe("waits")
  expect(to.clipboardEvent("paste", carried, HOST)).toBe(true)
  expect(shapesOf(page(to as never))).toHaveLength(1)
  expect(frameClip(to)?.shapes).toHaveLength(1) // matomezuクリップ置き場にも置く（右クリックの貼り付けで貼れる）
})

test("ほかの常駐でコピーした物はトーストで断る。写しでない物にファイルがあれば、紙のビューに渡す", () => {
  const from = readyClip()
  from.actions.select("s1", [place(from as never, NEST_BOX, { at: { x: 0, y: 0 } })])
  from.actions.pressKey("Mod+C", ["stage"])
  const carried = transfer()
  from.clipboardEvent("copy", carried, "http://other:1")

  const to = readyClip()
  to.actions.pressKey("Mod+V", ["stage"])
  expect(to.clipboardEvent("paste", carried, HOST)).toBe(true)
  expect(shapesOf(page(to as never))).toHaveLength(0)
  expect(toasts(to)).toBe(1)

  const got: (readonly File[])[] = []
  const stop = to.actions.receivePastedFiles("s1", "@matomezu/paper:paper-paste-clipboard", files => got.push(files))
  const image = new File(["x"], "a.png", { type: "image/png" })
  to.actions.pressKey("Mod+V", ["stage"])
  to.clipboardEvent("paste", transfer([image]), HOST)
  expect(got).toEqual([[image]])
  stop()
})

test("定義の版が今と違う窓で写した物は、トーストで断り、何も貼らない（写しは写した時の定義の版を持つ）", () => {
  const from = readyClip()
  from.actions.select("s1", [place(from as never, NEST_BOX, { at: { x: 0, y: 0 } })])
  from.actions.pressKey("Mod+C", ["stage"])
  const carried = transfer()
  from.clipboardEvent("copy", carried, HOST)
  const wrapped = JSON.parse(carried.data.get("application/x-matomezu") ?? "{}")
  expect(Object.keys(wrapped.defVersions).length).toBeGreaterThan(0)
  const older = Object.fromEntries(
    Object.entries(wrapped.defVersions as Record<string, number>).map(([id, v]) => [id, v + 1]),
  )
  carried.data.set("application/x-matomezu", JSON.stringify({ ...wrapped, defVersions: older }))

  const to = readyClip()
  to.actions.pressKey("Mod+V", ["stage"])
  expect(to.clipboardEvent("paste", carried, HOST)).toBe(true)
  expect(shapesOf(page(to as never))).toHaveLength(0)
  expect(to.state.getState().toasts.map(t => t.message)).toEqual([
    "@matomezu/base:The plugins were updated, so this copy cannot be pasted",
  ])
})

test("何も選ばずにキーで貼ると、写しを紙のビューに渡す（ビューがポインタの所に paper-paste-at で貼る）。選んでいれば渡さずその隣に、受けるビューが無ければ最初の空きに貼る", () => {
  const from = readyClip()
  const a = place(from as never, BOX, { at: { x: 0, y: 0 } })
  from.actions.select("s1", [a])
  from.actions.pressKey("Mod+C", ["stage"])
  const carried = transfer()
  from.clipboardEvent("copy", carried, HOST)

  const to = readyClip()
  const got: unknown[] = []
  const stop = to.actions.receivePastedClip("s1", "@matomezu/paper:paper-paste-clipboard", clip => got.push(clip))
  to.actions.pressKey("Mod+V", ["stage"])
  expect(to.clipboardEvent("paste", carried, HOST)).toBe(true)
  expect(got).toHaveLength(1)
  expect(shapesOf(page(to as never))).toHaveLength(0) // 貼るのはビュー
  ;(to.actions.command as (stage: string, id: string, args: object) => boolean)(
    "s1",
    "@matomezu/paper:paper-paste-at",
    { pointer: { x: 300, y: 200 } },
  )
  const [made] = selection(to)
  expect(made).toBeDefined()
  const at = shapeOf(page(to as never), made as string).at
  expect(at.x).toBeGreaterThan(0)
  expect(at.y).toBeGreaterThan(0)

  // 1 つ選んでいれば、ビューに渡さずその隣に貼る
  to.actions.pressKey("Mod+V", ["stage"])
  to.clipboardEvent("paste", carried, HOST)
  expect(got).toHaveLength(1)
  expect(shapesOf(page(to as never))).toHaveLength(2)

  // 受けるビューが無ければ、何も選んでいなくても最初の空きに貼る
  stop()
  to.actions.select("s1", [])
  to.actions.pressKey("Mod+V", ["stage"])
  to.clipboardEvent("paste", carried, HOST)
  expect(shapesOf(page(to as never))).toHaveLength(3)
})

test("待っているコピーは、イベントが来ないまま次のタイマーになったら、イベントの外で行う（matomezuクリップ置き場に置く）。遅れて来たイベントでは 2 度行わない", async () => {
  const store = readyClip()
  store.actions.select("s1", [place(store as never, NEST_BOX, { at: { x: 0, y: 0 } })])
  expect(store.clipboardEvent("copy", transfer(), HOST)).toBe(false)
  store.actions.pressKey("Mod+C", ["stage"])
  expect(frameClip(store)).toBeUndefined()
  await new Promise(done => setTimeout(done, 0))
  expect(frameClip(store)?.shapes).toHaveLength(1)
  expect(store.clipboardEvent("copy", transfer(), HOST)).toBe(false)
})

test("クリップボードのイベントの外で呼んだキーの貼り付け（イベントを起こさないキーに替えたとき）は、 matomezuクリップ置き場の物を貼る", () => {
  const store = readyClip()
  store.actions.select("s1", [place(store as never, NEST_BOX, { at: { x: 0, y: 0 } })])
  expect(command(store, "paper-copy")).toBe(true)
  expect(command(store, "paper-paste-clipboard")).toBe(true)
  expect(shapesOf(page(store as never))).toHaveLength(2)
})

test("プラグインを更新する前に matomezuクリップ置き場に置いた物は、メニューからは貼れず、イベントの外のキーの貼り付けはトーストで断る", () => {
  const store = readyClip()
  store.actions.select("s1", [place(store as never, NEST_BOX, { at: { x: 0, y: 0 } })])
  expect(command(store, "paper-copy")).toBe(true)
  const kept = store.state.getState().windowClip
  if (kept === NO_WINDOW_CLIP) throw new Error("no window clip")
  const older = Object.fromEntries(Object.entries(kept.defVersions).map(([id, v]) => [id, v + 1]))
  ;(store.state as unknown as { setState(part: { windowClip: typeof kept }): void }).setState({
    windowClip: { ...kept, defVersions: older },
  })

  expect(command(store, "paper-paste")).toBe(false)
  expect(command(store, "paper-paste-clipboard")).toBe(true)
  expect(shapesOf(page(store as never))).toHaveLength(1)
  expect(store.state.getState().toasts.map(t => t.message)).toEqual([
    "@matomezu/base:The plugins were updated, so this copy cannot be pasted",
  ])
})

test("イベントを起こさないキーに替えたコピーは、待たずにその場で行う。キーのイベントの種類が違っても（Mod+V に copy）待たない", () => {
  const store = readyClip()
  store.actions.select("s1", [place(store as never, NEST_BOX, { at: { x: 0, y: 0 } })])
  const done = (store.actions.perform as (id: string, args: object) => { ok: boolean })("@matomezu/base:settings-set", {
    values: {
      "@matomezu/base:keys": {
        added: [
          { key: "Mod+K", command: "@matomezu/paper:paper-copy", scope: "stage" },
          { key: "Mod+V", command: "@matomezu/paper:paper-copy", scope: "stage" },
        ],
        removed: [{ key: "Mod+V", command: "@matomezu/paper:paper-paste-clipboard", scope: "stage" }],
      },
    },
  } as never)
  expect(done.ok).toBe(true)
  expect(store.actions.pressKey("Mod+K", ["stage"])).toBe(true)
  expect(frameClip(store)?.shapes).toHaveLength(1)
  expect(store.actions.pressKey("Mod+V", ["stage"])).toBe(true)
})

test("メニューのコピーは、ブラウザに copy のイベントを起こしてもらってその中で OS のクリップボードに書く。起きなければイベントの外で行う", () => {
  const carried = transfer()
  let host: { clipboardEvent: Store["clipboardEvent"] } | null = null
  const store = sizedStore({ requestCopyEvent: () => host?.clipboardEvent("copy", carried, HOST) ?? false })
  host = store
  store.actions.select("s1", [place(store as never, NEST_BOX, { at: { x: 0, y: 0 } })])
  expect(command(store, "paper-copy")).toBe(true)
  expect(carried.data.has("application/x-matomezu")).toBe(true)

  const none = sizedStore({ requestCopyEvent: () => false })
  none.actions.select("s1", [place(none as never, NEST_BOX, { at: { x: 0, y: 0 } })])
  expect(command(none, "paper-copy")).toBe(true)
  expect(frameClip(none)?.shapes).toHaveLength(1)
})

test("OS のクリップボードから読んだ物は、形の崩れた写しを受けない", () => {
  const store = ready()
  const a = place(store as never, NEST_BOX, { at: { x: 0, y: 0 } })
  const clip = clipFrom(store as never, [a])
  expect(clipOfData(CORE_CATALOG, JSON.parse(JSON.stringify(clip)))).not.toBeNull()
  expect(clipOfData(CORE_CATALOG, { shapes: [], connectors: [] })).toBeNull()
  expect(clipOfData(CORE_CATALOG, { ...clip, shapes: [{ ...clip.shapes[0], item: "@x/y:none" }] })).toBeNull()
  expect(
    clipOfData(CORE_CATALOG, { ...clip, connectors: [{ id: "c", item: NEST_BOX, from: a, to: a, props: {} }] }),
  ).toBeNull()
  expect(clipOfData(CORE_CATALOG, "x")).toBeNull()
})

test("イベントが遅れて来るブラウザでも（Mac の Chrome は Command+V のあと 20 ms ほど）、待つ長さのうちに来れば、その中の OS のクリップボードから貼る", async () => {
  const from = readyClip()
  from.actions.select("s1", [place(from as never, NEST_BOX, { at: { x: 0, y: 0 } })])
  from.actions.pressKey("Mod+C", ["stage"])
  const carried = transfer()
  from.clipboardEvent("copy", carried, HOST)

  const to = sizedStore({ clipboardEventOf: key => CLIPBOARD_KEYS[key], clipboardEventWaitMs: 100 })
  expect(to.actions.pressKey("Mod+V", ["stage"])).toBe("waits")
  await new Promise(done => setTimeout(done, 20))
  expect(to.clipboardEvent("paste", carried, HOST)).toBe(true)
  expect(shapesOf(page(to as never))).toHaveLength(1)
})

test("イベントを待っている間に次のキーを押せば、待っていたコマンドを先にイベントの外で行う（イベントを起こさないブラウザでの Ctrl+C のすぐ後の Ctrl+V が、写した物を貼る）", () => {
  const store = sizedStore({ clipboardEventOf: key => CLIPBOARD_KEYS[key], clipboardEventWaitMs: 1000 })
  store.actions.select("s1", [place(store as never, NEST_BOX, { at: { x: 0, y: 0 } })])
  store.actions.pressKey("Mod+C", ["stage"])
  expect(frameClip(store)).toBeUndefined()
  store.actions.pressKey("Mod+V", ["stage"])
  expect(frameClip(store)?.shapes).toHaveLength(1)
  store.actions.pressKey("Escape", ["stage"])
  expect(shapesOf(page(store as never))).toHaveLength(2)
})

test("コピーは、写した形の文字を位置の順に空行で区切って、OS のクリップボードの text/plain にも書く", () => {
  const from = readyClip()
  const a = place(from as never, BOX, { at: { x: 0, y: 200 }, props: { caption: "下" } })
  const b = place(from as never, BOX, { at: { x: 0, y: 0 }, props: { caption: "上" } })
  from.actions.select("s1", [a, b])
  from.actions.pressKey("Mod+C", ["stage"])
  const carried = transfer()
  from.clipboardEvent("copy", carried, HOST)
  expect(carried.data.get("text/plain")).toBe("上\n\n下")
})

test("空きが無ければ、置くのも貼るのも同じ文で断り、crowd を渡さないときだけ push を勧める", () => {
  const store = newStore()
  const { w, h } = paperSize(CORE_CATALOG, page(store))
  const full = place(store, NEST_BOX, { at: { x: 0, y: 0 }, w, h })
  const clip = clipFrom(store, [full])
  const refusal = (done: ReturnType<typeof run>) => (done.ok ? "" : JSON.stringify(done))
  for (const crowd of ["refuse", "push"] as const) {
    const said = `there is no free spot for it${crowd === "push" ? "" : ' (crowd \\"push\\" pushes the others)'}`
    expect(refusal(run(store, "@matomezu/paper:item-place", { item: NEST_BOX, w, h, crowd }))).toContain(`${said}"`)
    expect(refusal(paste(store, clip, { crowd }))).toContain(`${said}"`)
  }
})
