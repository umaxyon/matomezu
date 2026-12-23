// ページのタイプが選ぶ設定の項目（plugins/base/book-settings）と、それを受け付ける base のアクション pages-update・page-update・page-add
import { expect, test } from "bun:test"
import { pagesOf, RESET_SETTING } from "../../../web/src/core/book"
import type { Book } from "../../../web/src/core/schema/book"
import { aiCatalog } from "../../../web/src/engine/ai-catalog"
import { BUILTIN } from "../../../web/src/plugins"
import {
  ownSettings,
  settingsFromArgs,
  settingsPatchOf,
  settingsToArgs,
} from "../../../web/src/plugins/base/book-settings"
import { assemble } from "../../../web/src/store/plugin"
import { CORE_CATALOG, newStore } from "../../support"

// AI に見せるページのタイプの全文（actions に id を渡して読む物）
const PAGE_TYPES = aiCatalog(assemble(BUILTIN)).pageTypes

test("選んだ項目を、変えるときに渡す形にする: どれも書かなくてよく、null は消す。選んでいない項目は受け付けない", () => {
  const patch = settingsPatchOf(CORE_CATALOG, "@matomezu/drawing:drawing")
  if (!patch) throw new Error("no settings")
  expect(patch.safeParse({}).success).toBe(true)
  expect(patch.safeParse({ "@matomezu/line:line-route": null }).success).toBe(true)
  expect(patch.safeParse({ "@matomezu/line:line-route": "zigzag" }).success).toBe(false)
  expect(patch.safeParse({ c: 1 }).success).toBe(false)
})

test("AI に見せるページのタイプの settings の形に、項目の schema の説明が残る（意味は項目の持ち主が書く）", () => {
  const drawing = PAGE_TYPES.find(t => t.id === "@matomezu/drawing:drawing")
  expect(JSON.stringify(drawing?.settings)).toContain("How the page's lines run when they have no route of their own")
})

test("@matomezu/base:pages-update・@matomezu/base:page-update は、ページのタイプが選んだ項目だけを settings で受け付ける。選んでいない項目・無いページは断る", () => {
  const store = newStore()
  const book = () => store.state.getState().books.b1 as Book
  expect(
    store.actions.perform(
      "@matomezu/base:pages-update",
      { pages: "all", settings: { "@matomezu/line:line-route": "straight" } },
      { book: "b1" },
    ).ok,
  ).toBe(true)
  expect(ownSettings(pagesOf(book())[0]!)["@matomezu/line:line-route"]).toBe("straight")
  expect(
    store.actions.perform("@matomezu/base:pages-update", { pages: "all", settings: { color: "red" } }, { book: "b1" })
      .ok,
  ).toBe(false)
  expect(
    store.actions.perform(
      "@matomezu/base:page-update",
      { settings: { "@matomezu/line:line-route": "elbow" } },
      { page: "p1" },
    ).ok,
  ).toBe(true)
  expect(ownSettings(pagesOf(book())[0]!)["@matomezu/line:line-route"]).toBe("elbow")
  expect(
    store.actions.perform(
      "@matomezu/base:page-update",
      { settings: { "@matomezu/line:line-route": "elbow" } },
      { page: "nope" },
    ).ok,
  ).toBe(false)
  // ブックの名前は book-update で変える。ページの項目は、ブックには持てない
  expect(store.actions.perform("@matomezu/base:book-update", { title: "新しい名前" }, { book: "b1" }).ok).toBe(true)
  expect(
    store.actions.perform(
      "@matomezu/base:book-update",
      { settings: { "@matomezu/line:line-route": "straight" } } as never,
      { book: "b1" },
    ).ok,
  ).toBe(false)
  expect([book().title, "settings" in book()]).toEqual(["新しい名前", false])
  // ページの名前も page-update で変える（settings は書かなくてよい。空の名前は断る）
  expect(store.actions.perform("@matomezu/base:page-update", { title: "表紙" }, { page: "p1" }).ok).toBe(true)
  expect(pagesOf(book())[0]!.title).toBe("表紙")
  expect(store.actions.perform("@matomezu/base:page-update", { title: "  " }, { page: "p1" }).ok).toBe(false)
  expect(ownSettings(pagesOf(book())[0]!)["@matomezu/line:line-route"]).toBe("elbow")
})

test("AI に見せるページの settings の形は、ページのタイプの全文に、そのタイプが選んだ項目だけ。選んでいないタイプは null。印刷プレビューの設定（ブックの項目）は見せない", () => {
  const byType = Object.fromEntries(
    PAGE_TYPES.map(t => [
      t.id,
      t.settings ? Object.keys((t.settings as { properties?: object }).properties ?? {}) : null,
    ]),
  )
  expect(byType).toEqual({
    "@matomezu/dir:dir": ["@matomezu/base:page-theme", "@matomezu/base:page-paper-color", "@matomezu/dir:notes"],
    "@matomezu/drawing:drawing": [
      "@matomezu/base:page-theme",
      "@matomezu/base:page-paper-color",
      "@matomezu/line:line-route",
    ],
    "@matomezu/flowchart:flowchart": [
      "@matomezu/base:page-theme",
      "@matomezu/base:page-paper-color",
      "@matomezu/line:line-route",
      "@matomezu/flowchart:flow-direction",
    ],
    "@matomezu/html:html": ["@matomezu/base:page-paper-color"],
    "@matomezu/image:image": ["@matomezu/base:page-paper-color"],
    "@matomezu/data:dataset": null,
    "@matomezu/markdown:markdown": ["@matomezu/base:page-theme", "@matomezu/base:page-paper-color"],
    "@matomezu/question:question": null,
    "@matomezu/release-notes:release-notes": null,
    "@matomezu/sequence:sequence": [
      "@matomezu/base:page-theme",
      "@matomezu/base:page-paper-color",
      "@matomezu/sequence:numbers",
      "@matomezu/sequence:repeat-names",
    ],
    "@matomezu/slide-page:slide": [
      "@matomezu/base:page-theme",
      "@matomezu/base:page-paper-color",
      "@matomezu/slide-page:slide-print",
      "@matomezu/base:binder-background-laid",
    ],
    "@matomezu/tree:tree": [
      "@matomezu/base:page-theme",
      "@matomezu/base:page-paper-color",
      "@matomezu/tree:grow",
      "@matomezu/tree:node-size",
      "@matomezu/tree:node-shape",
      "@matomezu/tree:line-shape",
    ],
    "@matomezu/workroom-note:workroom-note": null,
    "@matomezu/project-glossary:project-glossary": null,
  })
})

test("@matomezu/base:page-add も、ページの設定の項目を settings で受け付けて作る。選んでいない項目は断る", () => {
  const store = newStore()
  const book = () => store.state.getState().books.b1 as Book
  const add = (settings: unknown) =>
    store.actions.perform(
      "@matomezu/base:page-add",
      { type: "@matomezu/drawing:drawing", title: "直線", settings } as never,
      { book: "b1" },
    )
  expect(add({ "@matomezu/flowchart:flow-direction": "right" }).ok).toBe(false)
  const done = add({ "@matomezu/line:line-route": "straight" })
  expect(done.ok).toBe(true)
  expect(pagesOf(book()).at(-1)).toMatchObject({ title: "直線", settings: { "@matomezu/line:line-route": "straight" } })
})

test("ページの設定の項目も、変えるときの値の形は機能台帳から組み立てた形（describe）。テーマは表にあるテーマのどれかで、AI にもその形で見せる", () => {
  const store = newStore()
  const theme = (id: string) =>
    store.actions.perform(
      "@matomezu/base:pages-update",
      { pages: "all", settings: { "@matomezu/base:page-theme": id } },
      { book: "b1" },
    ).ok
  expect(theme("@matomezu/base:sticky")).toBe(true)
  expect(theme("@ex/gone:theme")).toBe(false)
  const tree = PAGE_TYPES.find(t => t.id === "@matomezu/tree:tree")
  expect(JSON.stringify(tree?.settings)).toContain("@matomezu/base:sticky")
})

test("アクションの引数の settings の null（消す）と、withSettings の RESET_SETTING を読み替える", () => {
  expect(settingsFromArgs({ a: "y", b: null })).toEqual({ a: "y", b: RESET_SETTING })
  expect(settingsToArgs({ a: "y", b: RESET_SETTING })).toEqual({ a: "y", b: null })
})
