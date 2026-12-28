import { expect, test } from "bun:test"
import { z } from "zod"
import { VISITOR } from "../../web/src/core/actor"
import { putPage } from "../../web/src/core/book"
import { defineAction } from "../../web/src/core/def/action"
import { definePageType } from "../../web/src/core/def/page-type"
import type { MatomezuError } from "../../web/src/core/errors"
import { defineMessages } from "../../web/src/core/i18n/messages"
import { NOTHING_OPENED } from "../../web/src/core/stage"
import { stageIn } from "../../web/src/core/window"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { createMatomezu } from "../../web/src/store/create"
import { pluginKit } from "../../web/src/store/kit"
import { assemble, definePlugin, type Plugin, withoutParts } from "../../web/src/store/plugin"
import { drawingPage, testBook } from "../lineup"
import { pageOf, savedRows, shown } from "../support"
import { bareScreen } from "./bare-screen"

// 取り込んだ追加プラグインの見本: 自分のページのタイプとアクション（core/catalog.ts には書き足さない）
const NOTE = definePageType({
  id: "notes:note",
  version: 1,
  title: "@matomezu/drawing:Drawing",
  grouping: "none",
  paper: { allowed: ["@matomezu/base:a4"], default: "@matomezu/base:a4", orientation: "landscape" },
  items: { allowed: [] },
  actions: { add: ["notes:rename" as never] },
  theme: "@matomezu/base:standard",
  themeTypes: ["@matomezu/base:diagram"],
  presentation: "@matomezu/paper:paper",
  tokens: [],
})
const RENAME = defineAction({
  id: "notes:rename",
  title: "@matomezu/drawing:Drawing",
  aiDescription: "Rename a notes page.",
  target: "book",
  permissionScope: { page: "page" },
  args: z.strictObject({ page: z.string().min(1), title: z.string().min(1) }),
  run: (book, args) => {
    const page = pageOf(book, args.page)
    return page
      ? { next: putPage(book, { ...page, title: args.title }), result: {} }
      : { declined: "page is not a page of the book" }
  },
})
const notes = definePlugin({ id: "notes", pageTypes: [NOTE], actions: [RENAME] })
// id の頭を付けていないので台帳アセンブルで食い違う
const broken = { id: "bad", actions: [{ ...RENAME, id: "rename" }] } as unknown as typeof notes
const saved = {
  id: "n1",
  title: "メモ",
  lineup: [
    { kind: "page", id: "p1", type: "notes:note", title: "メモ", paper: "@matomezu/base:a4", orientation: "landscape" },
  ],
}

const openedOf = (instance: ReturnType<typeof make>) => stageIn(instance.state.getState().window, "s1")?.opened

const make = () =>
  shown(createMatomezu({ plugins: BUILTIN, controlCenter: BUILTIN_CONTROL_CENTER, saved: savedRows([saved]) }))

test("取り込んだ追加プラグインを use で足すと組み直し、作ったときに渡したブックを新しい台帳で読み直す（足す前は読めないページを持つので読めなかったブックが、読めるブックになる）", () => {
  const instance = make()
  expect(instance.state.getState().books.n1).toBeUndefined() // 足す前は、ページのタイプが無いのでブックごと読めない
  expect(instance.state.getState().unreadable.map(w => w.code)).toEqual(["W027"])
  instance.use([notes])
  expect(instance.catalog.core.actions.has("notes:rename")).toBe(true)
  expect(instance.plugins.at(-1) as unknown).toBe(notes)
  expect(instance.state.getState().books.n1 as unknown).toEqual(saved)
  expect(instance.state.getState().unreadable).toEqual([])
  const perform = instance.actions.perform as unknown as (id: string, args: unknown, on: { book: string }) => unknown
  expect(perform("notes:rename", { page: "p1", title: "新" }, { book: "n1" })).toEqual({ ok: true, result: {} })
})

test("ビジターの窓の store は、use で組み直してもビジターのまま（アクターは窓で決まり、組み直しで利用者に戻らない）", () => {
  const instance = shown(
    createMatomezu({
      plugins: BUILTIN,
      controlCenter: BUILTIN_CONTROL_CENTER,
      saved: savedRows([saved]),
      actor: VISITOR,
    }),
  )
  instance.use([notes])
  expect(instance.actor).toEqual(VISITOR)
})

test("use で足したページのタイプが指すアセットも、ホストに引けない assetPages が窓のページから探す（組み直した台帳を読む）", async () => {
  const withAssets = definePlugin({ id: "notes", pageTypes: [{ ...NOTE, assetsOf: () => ["a1"] }], actions: [RENAME] })
  const instance = make()
  expect(await instance.assetPages("a1")).toEqual([])
  instance.use([withAssets])
  expect(await instance.assetPages("a1")).toEqual(["p1"])
})

test("use で足したプラグインのスクリーンも開ける（スクリーンを開く操作が、組み直した台帳を読む）", () => {
  expect(bareScreen(make())).not.toBe("")
})

test("use で足したプラグインのキーも効く（設定を変えないままキーの表を読んだあとでも、組み直した台帳で作り直す）", () => {
  const kit = pluginKit("keyed", defineMessages({ Keyed: { en: "Keyed" } }))
  let ran = 0
  const press = kit.defineCommand({
    id: "press",
    title: "Keyed",
    run: () => {
      ran++
    },
    when: () => true,
  })
  const plugin = kit.plugin({
    commands: [press],
    keys: [kit.defineKey({ id: "press-key", key: "Shift+F9", command: press.id as never, scope: "stage" })],
  })
  const instance = make()
  expect(instance.actions.pressKey("Shift+F9")).toBe(false)
  instance.use([plugin])
  expect(instance.actions.pressKey("Shift+F9")).toBe(true)
  expect(ran).toBe(1)
})

test("use で足した形が描くのに使うほかのブックのページも、窓が中身を持つ物に入る（中身を持つ物を決めるのが、組み直した台帳を読む）", () => {
  const kit = pluginKit("drawn", defineMessages({ Drawn: { en: "Drawn" } }))
  const window = kit.defineShape({
    id: "window",
    kind: "shape",
    version: 1,
    title: "Drawn",
    capabilities: ["@matomezu/base:art", "@matomezu/base:on-slide"],
    toolbox: false,
    props: z.strictObject({ page: z.string() }),
    size: { w: 10, h: 10 },
    sizeOf: () => ({ w: 10, h: 10 }),
    captionWidth: () => 10,
    tokens: [],
    drawsFrom: shape => [(shape.props as { page: string }).page],
  })
  const drawn = definePlugin(kit.plugin({ items: [window] }))
  const instance = shown(
    createMatomezu({
      plugins: BUILTIN,
      controlCenter: BUILTIN_CONTROL_CENTER,
      saved: savedRows([
        testBook("b1", "一", [
          drawingPage("p1", { items: [{ id: "w", item: window.id, x: 0, y: 0, props: { page: "q1" } }] }),
        ]),
        testBook("b2", "二", [drawingPage("q1")]),
      ]),
    }),
  )
  instance.use([drawn])
  instance.actions.showBook("b1")
  expect(instance.heldEntries()).toEqual(["b1", "b2"])
})

// use が投げた error（投げなければ null）
const useError = (instance: ReturnType<typeof make>, ...args: Parameters<ReturnType<typeof make>["use"]>) => {
  try {
    instance.use(...args)
    return null
  } catch (e) {
    return e as MatomezuError
  }
}

test("台帳アセンブルで食い違う追加プラグインが 1 つでもあれば、何も当てずに E317 を投げる（details は食い違った物の E318、並びの順）。ほかの物も試すので、後ろの物の食い違いも並ぶ", () => {
  const instance = make()
  instance.use([notes])
  const later = { ...broken, id: "bad2" } as unknown as typeof notes
  const error = useError(instance, [broken, notes, later])
  expect(error?.code).toBe("E317")
  expect(error?.details.map(d => [d.code, d.params.plugin])).toEqual([
    ["E318", "bad"],
    ["E318", "bad2"],
  ])
  // 前の台帳のまま（足してあった notes のブックも読めたまま）
  expect(instance.catalog.core.actions.has("notes:rename")).toBe(true)
  expect(instance.state.getState().books.n1).toBeDefined()
})

test("use は前に足したものと置き換える（外したプラグインのタイプのページを持つブックは、また読めなくなり、開いていたステージは閉じる）", () => {
  const instance = make()
  instance.use([notes])
  instance.use([])
  expect(instance.catalog.core.actions.has("notes:rename")).toBe(false)
  expect(instance.state.getState().books.n1).toBeUndefined()
  expect(openedOf(instance) ?? NOTHING_OPENED).toBe(NOTHING_OPENED)
})

test("check が投げた追加プラグインも食い違いとして E317 を投げ、E318 の reason は check の error の文（画面は見た目の台帳アセンブルで確かめる）", () => {
  const instance = make()
  const error = useError(instance, [notes], (_builtin, added) => {
    if (added.includes(notes)) throw new Error("no view")
  })
  expect(error?.details).toEqual([{ code: "E318", params: { plugin: "notes", reason: "no view" } }])
  expect(instance.catalog.core.actions.has("notes:rename")).toBe(false)
})

test("無効にしたプラグインは、id だけを残し、定義の部品と文言は全部外す。組むと、機能台帳の無効のプラグインに入る", () => {
  const kit = pluginKit("@ex/off", { Name: { en: "Name", ja: "名前" } })
  const plugin = kit.plugin({ keys: [] })
  const off = withoutParts(plugin)
  expect(Object.keys(off)).toEqual(["id"])
  expect(off.id).toBe("@ex/off")
  const { core } = assemble(BUILTIN, [off, { id: "@ex/on" } as Plugin]).catalog
  expect([...core.disabledPlugins]).toEqual(["@ex/off"])
})
