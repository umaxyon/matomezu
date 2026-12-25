// 引数の中の id の入る所（engine/id-refs.ts）: 形が値で変わる引数（選んだアイテムの項目・乗せた変更の引数・貼る写し）も、値に合う形の idRef の印で辿ること

import { expect, test } from "bun:test"
import { z } from "zod"
import { idRef } from "../../web/src/core/id-ref"
import { actionIdPathsOf } from "../../web/src/engine/id-refs"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { pluginKit } from "../../web/src/store/kit"
import { assemble, definePlugin } from "../../web/src/store/plugin"

const ASSEMBLED = assemble(BUILTIN, [], BUILTIN_CONTROL_CENTER)
const pathsOf = (action: string, args: unknown) => JSON.parse(actionIdPathsOf(ASSEMBLED, action, JSON.stringify(args)))

const SCRAP_BOX = "@matomezu/scrap:shape-scrap-box"
const SCRAP = { page: "aaaa1111", area: { x: 0, y: 0, w: 10, h: 10 }, scale: 1 }

test("item-place・slide-place は、置くアイテムの項目の形で props を辿る", () => {
  expect(pathsOf("@matomezu/paper:item-place", { item: SCRAP_BOX, props: SCRAP })).toEqual([["props", "page"]])
  expect(pathsOf("@matomezu/slide:slide-place", { item: SCRAP_BOX, props: SCRAP })).toEqual([["props", "page"]])
  expect(
    pathsOf("@matomezu/paper:item-place", { item: "@matomezu/box:shape-box", props: { title: "aaaa1111" } }),
  ).toEqual([])
  expect(pathsOf("@matomezu/paper:item-place", { item: "no-such-item", props: SCRAP })).toEqual([])
})

// 中身の行に、ページの id の入る所を持つ形
const pins = pluginKit("pins", { Pins: { en: "Pins" } })
const PINS = pins.defineShape({
  id: "pins",
  kind: "shape",
  version: 1,
  title: "Pins",
  capabilities: [],
  toolbox: false,
  props: z.strictObject({}),
  content: { pins: z.array(z.strictObject({ id: z.string().min(1), page: idRef(z.string().min(1)) })) },
  size: { w: 40, h: 30 },
  tokens: [],
})

test("item-place は、置く形の中身の形で content を辿る（中身の id は省ける）", () => {
  const assembled = assemble(BUILTIN, [definePlugin(pins.plugin({ items: [PINS] }))], BUILTIN_CONTROL_CENTER)
  const paths = (args: unknown) =>
    JSON.parse(actionIdPathsOf(assembled, "@matomezu/paper:item-place", JSON.stringify(args)))
  const content = { pins: [{ page: "aaaa1111" }, { id: "p2", page: "bbbb2222" }] }
  expect(paths({ item: PINS.id, content })).toEqual([
    ["content", "pins", 0, "page"],
    ["content", "pins", 1, "page"],
  ])
  expect(paths({ item: "@matomezu/box:shape-box", content: { blocks: [{ text: "aaaa1111" }] } })).toEqual([])
})

// item は許可スコープが名乗る引数
test("item-update・slide-update は、渡した項目を全部持つ形のアイテムの全部が印を付けた所を辿る", () => {
  const update = (action: string, props: object) => pathsOf(action, { item: "s1", props }).sort()
  expect(update("@matomezu/paper:item-update", { page: "aaaa1111" })).toEqual([["item"], ["props", "page"]].sort())
  expect(update("@matomezu/paper:item-update", { page: "aaaa1111", line: null })).toEqual(
    [["item"], ["props", "page"]].sort(),
  )
  expect(update("@matomezu/slide:slide-update", { page: "aaaa1111", scale: 2 })).toEqual(
    [["item"], ["props", "page"]].sort(),
  )
  expect(update("@matomezu/paper:item-update", { title: "aaaa1111" })).toEqual([["item"]])
})

test("item-paste は、写しのアイテムごとのデータの形で辿る（子の形も）", () => {
  const scrap = { id: "s1", x: 0, y: 0, item: SCRAP_BOX, props: SCRAP }
  const box = { id: "b1", x: 0, y: 0, item: "@matomezu/box:shape-nest-box", props: {}, shapes: [scrap] }
  expect(pathsOf("@matomezu/paper:item-paste", { shapes: [scrap, box] })).toEqual([
    ["shapes", 0, "props", "page"],
    ["shapes", 1, "shapes", 0, "props", "page"],
  ])
})

test("proposal-send は、乗せた変更ごとに、そのアクションの引数の id の入る所（許可スコープが名乗る引数も）と on.page を辿る", () => {
  const changes = [
    {
      action: "@matomezu/paper:item-update",
      args: { item: "s1", props: { page: "aaaa1111" } },
      on: { page: "bbbb2222" },
    },
    { action: "@matomezu/base:page-update", args: { title: "cccc3333" }, on: { page: "bbbb2222" } },
    { action: "@matomezu/base:entry-trash", args: { entry: "dddd4444" } },
    { action: "no-such-action", args: { page: "eeee5555" } },
  ]
  expect(pathsOf("@matomezu/base:proposal-send", { from: "ai", title: "t", book: "ffff6666", changes }).sort()).toEqual(
    [
      ["book"],
      ["changes", 0, "args", "item"],
      ["changes", 0, "args", "props", "page"],
      ["changes", 0, "on", "page"],
      ["changes", 1, "on", "page"],
      ["changes", 2, "args", "entry"],
    ].sort(),
  )
})

test("proposal-ask・proposal-check は、乗せた変更のアクションの引数の id の入る所を辿る", () => {
  const change = {
    action: "@matomezu/workflow:workflow-save",
    args: { project: "aaaa1111", change: { kind: "git", git: "none" } },
  }
  expect(pathsOf("@matomezu/base:proposal-ask", { from: "ai", title: "t", body: "b", change })).toEqual([
    ["change", "args", "project"],
  ])
  expect(pathsOf("@matomezu/base:proposal-check", { change })).toEqual([["change", "args", "project"]])
  const story = { action: "@matomezu/taskboard:story-prompt-write", args: { prompt: "p" }, on: { record: "bbbb2222" } }
  expect(pathsOf("@matomezu/base:proposal-ask", { from: "ai", title: "t", body: "b", change: story })).toEqual([
    ["change", "on", "record"],
  ])
})

// ページのタイプのフィールドの形は AI にアクションの引数で見せないが、id の入る所は辿る（クエスチョンの detail）
test("ページを足す・直すアクションは、ページのタイプのフィールドの id の入る所を辿る", () => {
  const fields = { question: "q", detail: "aaaa1111" }
  const page = { type: "@matomezu/question:question", fields }
  const walked = [["fields", "detail"]]
  for (const action of ["page-add", "worker-page-add", "page-create", "page-create-over"])
    expect(pathsOf(`@matomezu/base:${action}`, page).filter((p: unknown[]) => p[0] === "fields")).toEqual(walked)
  expect(pathsOf("@matomezu/base:book-create", { title: "b", page }).filter((p: unknown[]) => p[0] === "page")).toEqual(
    walked.map(p => ["page", ...p]),
  )
  expect(pathsOf("@matomezu/base:page-update", { fields }).filter((p: unknown[]) => p[0] === "fields")).toEqual(walked)
})

test("ノートの行を直す・消すアクションの line と、用語集を空にするアクションの project は id の入る所（参加の知らせが 8 文字で見せる行の id をそのまま受ける）", () => {
  expect(pathsOf("@matomezu/workroom-note:note-line-update", { line: "l", text: "t" })).toEqual([["line"]])
  expect(pathsOf("@matomezu/workroom-note:note-line-remove", { line: "l" })).toEqual([["line"]])
  expect(pathsOf("@matomezu/project-glossary:glossary-clear", { project: "p" })).toEqual([["project"]])
})
