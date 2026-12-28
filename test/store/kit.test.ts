import { expect, test } from "bun:test"
import { z } from "zod"
import type { RowOfKind } from "../../web/src/core/held-records"
import { BUILTIN } from "../../web/src/plugins"
import { createMatomezu } from "../../web/src/store/create"
import { pluginKit } from "../../web/src/store/kit"
import { definePlugin } from "../../web/src/store/plugin"
import { thrown as catchError } from "./thrown"

const MESSAGES = { Star: { en: "Star", ja: "星" }, Board: { en: "Board", ja: "ボード" } }
const kit = pluginKit("@foo/stars", MESSAGES)

const thrown = (run: () => unknown) => catchError(run, null)

test("短い名前に、プラグインの id と : の頭を付けて返す（id・名前・テーマキーの宣言・文言の鍵）", () => {
  const dialog = kit.defineDialog({ id: "star-edit", title: "Star" })
  expect(dialog.id).toBe("@foo/stars:star-edit")
  const paper = kit.definePaper({ id: "square", title: "Star", size: { w: 100, h: 100 } })
  expect(paper as unknown).toEqual({ id: "@foo/stars:square", title: "@foo/stars:Star", size: { w: 100, h: 100 } })
  expect(kit.name("star-fill")).toBe("@foo/stars:star-fill")
  expect(kit.message("Board")).toBe("@foo/stars:Board")
  expect(Object.keys(kit.messages)).toEqual(["@foo/stars:Star", "@foo/stars:Board"])
})

test("テーマが上書きするテーマキーは、: が無ければ自分のテーマキー", () => {
  const theme = kit.defineTheme({
    id: "night",
    title: "Star",
    themeTypes: "all",
    base: {} as never,
    palette: {} as never,
    tokens: { "star-fill": "#ffd34d", "@matomezu/box:box-fill": "#000000" },
  })
  expect(theme.tokens as unknown).toEqual({ "@foo/stars:star-fill": "#ffd34d", "@matomezu/box:box-fill": "#000000" })
})

test("ページのタイプの id は、プラグインの id と : の頭を付けた本当の id（ページのデータの type に入る）", () => {
  const many = kit.definePageType({
    id: "board",
    version: 1,
    title: "Board",
    grouping: "none",
    paper: { allowed: ["@matomezu/base:a4"], default: "@matomezu/base:a4", orientation: "landscape" },
    items: { allowed: [] },
    actions: {},
    theme: "@matomezu/base:standard",
    themeTypes: ["@matomezu/base:diagram"],
    presentation: "@matomezu/paper:paper",
    tokens: [],
  })
  expect(many.id).toBe("@foo/stars:board")
  expect(many.title as string).toBe("@foo/stars:Board")
})

test("名前に使えるのは英小文字・数字・- だけ（先頭は英小文字）", () => {
  expect(thrown(() => kit.defineDialog({ id: "starEdit", title: "Star" }))).toMatchObject({ code: "E305" })
  expect(thrown(() => kit.defineDialog({ id: "star.edit", title: "Star" }))).toMatchObject({ code: "E305" })
  expect(thrown(() => kit.defineDialog({ id: "1star", title: "Star" }))).toMatchObject({ code: "E305" })
})

test("台帳アセンブルは、名前の字と、テーマキーの名前が土台の CSS 変数の頭（theme-・skin-）で始まらないかを確かめる", () => {
  const badName = definePlugin({ id: "notes", dialogs: [{ id: "notes:Shot", title: "@matomezu/base:Settings" }] })
  expect(thrown(() => createMatomezu({ plugins: BUILTIN, added: [badName], partial: true }))).toMatchObject({
    code: "E301",
  })
  const notes = pluginKit("notes", MESSAGES)
  const shape = notes.defineShape({
    id: "dot",
    kind: "shape",
    version: 1,
    title: "Star",
    capabilities: [],
    toolbox: false,
    props: z.strictObject({}),
    size: { w: 10, h: 10 },
    sizeOf: () => ({ w: 10, h: 10 }),
    captionWidth: () => 10,
    tokens: [{ id: "theme-fill", fallback: "fill" }],
  })
  const plugin = definePlugin(notes.plugin({ items: [shape] }))
  expect(thrown(() => createMatomezu({ plugins: BUILTIN, added: [plugin], partial: true }))).toMatchObject({
    code: "E306",
  })
})

test("文言の組・言語パック・既定のキーバインドも id を持つ（文言の組は「プラグインの id:messages」、言語パックは「プラグインの id:言語」）", () => {
  expect(kit.plugin({}).messages.id).toBe("@foo/stars:messages")
  expect(kit.plugin({}).messages.messages).toEqual(kit.messages)
  const fr = kit.defineLanguagePack({
    lang: "fr",
    name: "Français",
    messages: { "An edit could not be saved": "Une modification n’a pas pu être enregistrée" },
  })
  expect(fr.id).toBe("@foo/stars:fr")
  const key = kit.defineKey({
    id: "close-escape",
    key: "Escape",
    command: "@matomezu/base:dialog-close",
    scope: "dialog",
  })
  expect(key.id).toBe("@foo/stars:close-escape")
})

test("プラグインの名前と概要（title・description）は、自分の文言の短い鍵で書き、頭の付いた鍵になる。書かなければ付かない", () => {
  const named = kit.plugin({ title: "Star", description: "Board" })
  expect(named.title as string).toBe("@foo/stars:Star")
  expect(named.description as string).toBe("@foo/stars:Board")
  const plain = kit.plugin({})
  expect("title" in plain).toBe(false)
  expect("description" in plain).toBe(false)
})

test("後読みフィールドを名乗った種類は、名乗ったフィールドの名前と条件を持ったまま返る", () => {
  const record = z.strictObject({ id: z.string(), done: z.string().optional(), body: z.string() })
  const def = kit.defineSubject({
    id: "memo",
    title: "Star",
    aiDescription: "x",
    record,
    heldLater: { fields: ["body"], onlyWith: "done" },
  })
  expect(def.heldLater).toEqual({ fields: ["body"], onlyWith: "done" })
  // 画面に描く型には、後読みフィールドが無い
  const read = (row: RowOfKind<typeof def>) => {
    // @ts-expect-error 後読みフィールドは、画面に描く型に無い
    return [row.done, row.body]
  }
  expect(read({ id: "a", done: "x" })).toEqual(["x", undefined])
  kit.defineSubject({
    id: "other",
    title: "Star",
    aiDescription: "x",
    record,
    // @ts-expect-error レコードに無いフィールドは名乗れない
    heldLater: { fields: ["nothing"] },
  })
})
