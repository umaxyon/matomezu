import { expect, test } from "bun:test"
import { pagesOf } from "../../../web/src/core/book"
import { isLight, PALETTE } from "../../../web/src/core/color"
import type { Book } from "../../../web/src/core/schema/book"
import { pageTheme, pageTokens } from "../../../web/src/plugins/base/book-look/look"
import { pageSchemeOf, shadesIn } from "../../../web/src/plugins/base/book-look/tokens"
import { ownSettings } from "../../../web/src/plugins/base/book-settings"
import { testPage } from "../../lineup"
import { newStore } from "../../support"

const book = (store: ReturnType<typeof newStore>) => store.state.getState().books.b1 as Book
const page = (store: ReturnType<typeof newStore>) => pagesOf(book(store))[0]!
const update = (store: ReturnType<typeof newStore>, args: Record<string, unknown>) =>
  store.actions.perform("@matomezu/base:book-update", args, { book: "b1" })
const updatePage = (store: ReturnType<typeof newStore>, settings: Record<string, unknown>) =>
  store.actions.perform("@matomezu/base:page-update", { settings }, { page: "p1" })

const THEME = "@matomezu/base:page-theme"
const PAPER = "@matomezu/base:page-paper-color"

test("ページのテーマと紙の色は base のページの設定の項目で、@matomezu/base:page-update の settings で変える。渡さない項目はそのまま、null で消す。表に無いテーマ・タイプが使えないテーマ・色の値でないものは断る", () => {
  const store = newStore()
  expect(updatePage(store, { [THEME]: "@matomezu/base:sticky", [PAPER]: "#FEFCE8" }).ok).toBe(true)
  expect(ownSettings(page(store))).toEqual({ [THEME]: "@matomezu/base:sticky", [PAPER]: "#fefce8" })
  expect(updatePage(store, { [PAPER]: null }).ok).toBe(true)
  expect(ownSettings(page(store))).toEqual({ [THEME]: "@matomezu/base:sticky" })
  expect(updatePage(store, { [THEME]: "nope" }).ok).toBe(false)
  expect(updatePage(store, { [THEME]: "@matomezu/markdown:github-like" }).ok).toBe(false) // 図のページは文書のテーマを選べない
  expect(updatePage(store, { [PAPER]: "yellow" }).ok).toBe(false)
  expect(updatePage(store, { [THEME]: null }).ok).toBe(true)
  expect("settings" in page(store)).toBe(false)
  // ブックはページの見た目の項目を持たない
  expect(update(store, { settings: { [THEME]: "@matomezu/base:sticky" } }).ok).toBe(false)
})

test("ページのテーマは、テーマの項目（無いか、表に無いか、タイプが選べなければページのタイプの既定のテーマ）。紙の色は紙のテーマキーを上書きする。箱のテーマキーもページのテーマで決まる", () => {
  const store = newStore()
  const catalog = store.catalog.core
  expect(pageTheme(catalog, page(store))).toBe("@matomezu/base:calm")
  expect(pageTokens(catalog, page(store))["@matomezu/box:box-fill"]).toEqual({ light: "#e7f3f4", dark: "#1b3646" })
  updatePage(store, { [THEME]: "@matomezu/base:standard" })
  expect(pageTheme(catalog, page(store))).toBe("@matomezu/base:standard")
  updatePage(store, { [THEME]: "@matomezu/base:sticky" })
  expect(pageTheme(catalog, page(store))).toBe("@matomezu/base:sticky")
  expect(pageTokens(catalog, page(store))["@matomezu/box:box-fill"]).toEqual({ light: "#fff3a6", dark: "#fff3a6" })
  expect(pageTokens(catalog, page(store)).paper).toEqual({ light: "#f4efe4", dark: "#f4efe4" })
  updatePage(store, { [PAPER]: "#0f172a" })
  expect(pageTokens(catalog, page(store)).paper).toEqual({ light: "#0f172a", dark: "#0f172a" })
  const nope = { ...page(store), settings: { [THEME]: "nope" } }
  expect(pageTheme(catalog, nope)).toBe("@matomezu/base:calm")
  // データに残った、タイプが使えないテーマも使わない（データは消さない）
  const doc = { ...page(store), settings: { [THEME]: "@matomezu/markdown:github-like" } }
  expect(pageTheme(catalog, doc)).toBe("@matomezu/base:calm")
})

test("標準テーマのシーケンス図は既定の白い紙では濃い字と線、暗い紙では明るい字と線になる", () => {
  const catalog = newStore().catalog.core
  const colors = (settings: Record<string, string>) => {
    const tokens = pageTokens(catalog, testPage("@matomezu/sequence:sequence", "p1", { settings }))
    const resolved = shadesIn(tokens, pageSchemeOf(tokens.paper))
    return ["sequence-name-text", "sequence-text", "sequence-arrow", "sequence-name-fill"].map(
      key => resolved[`@matomezu/sequence:${key}`],
    )
  }
  const both = (value: string) => ({ light: value, dark: value })
  const white = ["#1b1b1f", "#1b1b1f", "#3a3a40", "#ffffff"].map(both)
  expect(colors({})).toEqual(white)
  expect(colors({ [PAPER]: "#ffffff" })).toEqual(white)
  expect(colors({ [PAPER]: "#1e1e28" })).toEqual(["#dedee8", "#dedee8", "#9696aa", "#282834"].map(both))
})

test("凪・活版・果実の紙と塗りには明暗どちらでも逆の明るさの文字を置く", () => {
  const store = newStore()
  for (const theme of ["calm", "letterpress", "fruit"]) {
    expect(updatePage(store, { [THEME]: `@matomezu/base:${theme}` }).ok).toBe(true)
    const values = pageTokens(store.catalog.core, page(store))
    const tokens = shadesIn(values, pageSchemeOf(values.paper))
    for (const shade of ["light", "dark"] as const) {
      const light = (key: string) => isLight(tokens[key]![shade])
      expect(light("paper")).toBe(theme === "calm" || shade === "light")
      expect(light("text")).not.toBe(light("paper"))
      expect(light("text")).not.toBe(light("fill"))
      for (const role of PALETTE) expect(light(`palette.${role}.ink`)).not.toBe(light(`palette.${role}`))
    }
  }
})

test("ダイアログの下書きは、アイテムを指さなければブックそのものの下書き", () => {
  const store = newStore()
  store.actions.openDialog("s1", "@matomezu/base:settings-dialog", { tab: "book" })
  store.actions.previewDialog({ outermost: "b1", props: { [THEME]: "@matomezu/base:simple" } })
  expect(store.state.getState().dialog?.preview).toEqual({
    outermost: "b1",
    props: { [THEME]: "@matomezu/base:simple" },
  })
  expect("settings" in book(store)).toBe(false)
})

test("@matomezu/base:book-update でブックの名前を変える。前後の空白は除き、空にはできない", () => {
  const store = newStore()
  expect(update(store, { title: "  新しい名前 " }).ok).toBe(true)
  expect(book(store).title).toBe("新しい名前")
  expect(update(store, { title: "   " }).ok).toBe(false)
  expect(update(store, { title: "" }).ok).toBe(false)
  expect(book(store).title).toBe("新しい名前")
})

test("凪は白い紙に濃い字と線を使い、暗い紙を指定すると明るい字と線を使う", () => {
  const store = newStore()
  for (const paper of ["#ffffff", "#0f172a"]) {
    if (paper !== "#ffffff") expect(updatePage(store, { [PAPER]: paper }).ok).toBe(true)
    const tokens = pageTokens(store.catalog.core, page(store))
    expect(tokens.paper).toEqual({ light: paper, dark: paper })
    const resolved = shadesIn(tokens, pageSchemeOf(tokens.paper))
    for (const color of [resolved.text!, resolved.line!]) {
      expect(color.light).toBe(color.dark)
      expect(isLight(color.light)).not.toBe(isLight(paper))
    }
  }
})
