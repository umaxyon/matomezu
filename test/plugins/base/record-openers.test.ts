// レコードの開き方は、forKind（種類の持ち主だけが書ける。台帳アセンブルが E312 で確かめる）でだけ引く

import { expect, test } from "bun:test"
import { openerOf } from "../../../web/src/plugins/base/record-open/openers"

const marker = (name: string) => ({ useOpen: () => () => {}, name })
type Widgets = ReadonlyMap<string, { forKind?: string; recordOpener?: unknown; questionOpener?: unknown }>
const widgets = new Map<string, unknown>([
  ["@x/a:forged", { id: "@x/a:forged", recordOpener: marker("forged") }], // forKind を書かずに名乗った物
  ["@x/a:first", { id: "@x/a:first", forKind: "@y/b:ticket", recordOpener: marker("first") }],
  ["@x/a:second", { id: "@x/a:second", forKind: "@y/b:ticket", recordOpener: marker("second") }],
])

test("forKind を書かずに recordOpener だけ書いたウィジェットは、どの種類の開き方としても引かれない", () => {
  const found = (kind: string) => openerOf(["@x/a:forged"], widgets as Widgets, kind, "recordOpener")
  expect(found("@y/b:ticket")).toBeUndefined()
  expect(found("@x/a:forged")).toBeUndefined()
})

test("同じ種類に forKind を書いた物が 2 つあれば、並びの先の物を引く", () => {
  const opener = openerOf(
    ["@x/a:forged", "@x/a:first", "@x/a:second"],
    widgets as Widgets,
    "@y/b:ticket",
    "recordOpener",
  )
  expect((opener as unknown as { name: string }).name).toBe("first")
})

test("引くのは、名指した印（mark）の開き方だけ（同じ種類のほかの印の開き方は引かない）", () => {
  const asked = new Map<string, unknown>([
    ["@x/a:q", { id: "@x/a:q", forKind: "@y/b:ticket", questionOpener: marker("q") }],
  ])
  expect(openerOf(["@x/a:q"], asked as Widgets, "@y/b:ticket", "recordOpener")).toBeUndefined()
  expect(
    (openerOf(["@x/a:q"], asked as Widgets, "@y/b:ticket", "questionOpener") as unknown as { name: string }).name,
  ).toBe("q")
})
