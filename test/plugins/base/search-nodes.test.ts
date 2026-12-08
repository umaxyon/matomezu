// 節の文字の検索と置換（ツリー・ディレクトリ構成図）と、装飾を含む字の替え方
import { expect, test } from "bun:test"
import { USER } from "../../../web/src/core/actor"
import { NO_CONTROL_CENTER } from "../../../web/src/core/def/action"
import { performById } from "../../../web/src/core/perform"
import type { Book } from "../../../web/src/core/schema/book"
import { hitsIn, type PageHits, replaceChanges } from "../../../web/src/plugins/base/search/search"
import { richEdits } from "../../../web/src/plugins/base/text/rich"
import { DIR, TREE, testBook, testPage } from "../../lineup"
import { CORE_CATALOG, pageOf, sequence } from "../../support"

const q = (text: string) => ({ text, caseSensitive: false, regex: false })

const tree = testPage(TREE, "t1", {
  title: "t1",
  root: {
    id: "r",
    caption: "猫の**本**",
    body: "猫と犬",
    children: [{ id: "n1", caption: "{red:猫}たち", children: [{ id: "n2", caption: "子猫" }] }],
  },
} as never)
const dir = testPage(DIR, "d1", {
  title: "d1",
  root: {
    id: "r",
    kind: "folder",
    name: "cat",
    children: [
      { id: "f1", kind: "file", name: "cat.ts", description: "the **cat**" },
      { id: "g", kind: "folder", name: "shut", closed: true, children: [{ id: "f2", kind: "file", name: "cat" }] },
    ],
  },
} as never)

test("装飾を含む字の替え方は、記号を外した字の位置を本文の位置に戻し、記号をまたぐ当たりは替えない", () => {
  expect(richEdits("a**bc**d", [{ start: 1, end: 3, text: "X" }], "rich")).toEqual([{ start: 3, end: 5, text: "X" }])
  expect(richEdits("a**bc**d", [{ start: 2, end: 4, text: "X" }], "rich")).toBe("none")
  expect(richEdits("{red:猫}たち", [{ start: 0, end: 1, text: "犬" }], "rich")).toEqual([
    { start: 5, end: 6, text: "犬" },
  ])
  // 替える字の記号はただの字にする
  expect(richEdits("ab", [{ start: 0, end: 1, text: "*" }], "rich")).toEqual([{ start: 0, end: 1, text: "\\*" }])
  // 改行をまたいでも、記号が無ければ替える
  expect(richEdits("a\nb", [{ start: 0, end: 3, text: "x" }], "rich")).toEqual([{ start: 0, end: 3, text: "x" }])
})

test("ツリーは根のキャプションと本文、子の節のキャプションを、深さ優先の順に探す", () => {
  const [found] = hitsIn(CORE_CATALOG, [tree], q("猫"), "page", "t1") as PageHits[]
  expect(found?.pieces).toEqual(["r/caption", "r/body", "n1/caption", "n2/caption"])
  expect(found?.hits.map(h => [h.piece, h.start])).toEqual([
    ["r/caption", 0],
    ["r/body", 0],
    ["n1/caption", 0],
    ["n2/caption", 1],
  ])
  expect(replaceChanges(CORE_CATALOG, tree, q("猫"), "犬")).toEqual([
    { action: "@matomezu/base:page-update", args: { fields: { root: { caption: "犬の**本**" } } }, count: 1 },
    { action: "@matomezu/base:page-update", args: { fields: { root: { body: "犬と犬" } } }, count: 1 },
    { action: "@matomezu/tree:node-update", args: { node: "n1", caption: "{red:犬}たち" }, count: 1 },
    { action: "@matomezu/tree:node-update", args: { node: "n2", caption: "子犬" }, count: 1 },
  ])
  // 装飾の記号をまたぐ当たりは替えない
  expect(replaceChanges(CORE_CATALOG, tree, q("の本"), "x")).toEqual([])
})

test("ディレクトリ構成図は名前と説明を行の順に探し、閉じたフォルダの中は探さない", () => {
  const [found] = hitsIn(CORE_CATALOG, [dir], q("cat"), "page", "d1") as PageHits[]
  expect(found?.hits.map(h => h.piece)).toEqual(["r/name", "f1/name", "f1/description"])
  expect(replaceChanges(CORE_CATALOG, dir, q("cat"), "dog")).toEqual([
    { action: "@matomezu/dir:node-update", args: { node: "r", name: "dog" }, count: 1 },
    { action: "@matomezu/dir:node-update", args: { node: "f1", name: "dog.ts" }, count: 1 },
    { action: "@matomezu/dir:node-update", args: { node: "f1", description: "the **dog**" }, count: 1 },
  ])
})

test("ページの文字を置換するアクションは、持ち主のアクションで節を替え、替えた数を返す", () => {
  const ctx = {
    catalog: CORE_CATALOG,
    controlCenter: NO_CONTROL_CENTER,
    lang: "en" as const,
    newId: sequence(),
    now: "2026-01-01T00:00:00.000Z",
    today: "2026-01-01",
    actor: USER,
  }
  const book = testBook("b", "b", [tree, dir])
  const run = (page: string, args: object) =>
    performById({ book, page }, "@matomezu/base:text-replace", args, ctx as never)
  const all = run("t1", { find: "猫", replacement: "犬" })
  if (!all.ok) throw new Error(all.reason)
  expect(all.result).toEqual({ replaced: 4 })
  const root = (
    pageOf(all.next as Book, "t1") as unknown as { root: { caption: string; children: { caption: string }[] } }
  ).root
  expect(root.caption).toBe("犬の**本**")
  expect(root.children[0]?.caption).toBe("{red:犬}たち")
  // 当たり 1 つ
  const one = run("d1", { find: "cat", replacement: "dog", hit: { piece: "f1/description", start: 4, end: 7 } })
  if (!one.ok) throw new Error(one.reason)
  expect(one.result).toEqual({ replaced: 1 })
  // 替えられない当たりは断る
  expect(run("t1", { find: "の本", replacement: "x", hit: { piece: "r/caption", start: 1, end: 3 } })).toMatchObject({
    ok: false,
  })
})
