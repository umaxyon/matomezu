// id を振り直した写しで壊れる形（定義の survivesRenewedIds が false）の断り: コピーしない・貼るのを断る・そのページの複製を断る。
// ビルトインの形にこの印を持つ物は無いので、テスト用に六角形（どの作例にも無い）に印を付けたプラグインの組で確かめる

import { expect, test } from "bun:test"
import { pagesOf } from "../../../web/src/core/book"
import type { ItemPage } from "../../../web/src/core/placed"
import type { Book } from "../../../web/src/core/schema/book"
import { BUILTIN } from "../../../web/src/plugins"
import { clipOf } from "../../../web/src/plugins/paper/placing/clip"
import { assemble, type Plugin } from "../../../web/src/store/plugin"
import { newStore } from "../../support"

const HEXAGON = "@matomezu/shape:shape-hexagon"

// 六角形に survivesRenewedIds: false を付けたプラグインの組
const PLUGINS = (BUILTIN as readonly Plugin[]).map(p =>
  p.items?.some(i => i.id === HEXAGON)
    ? ({ ...p, items: p.items.map(i => (i.id === HEXAGON ? { ...i, survivesRenewedIds: false } : i)) } as Plugin)
    : p,
)
const CATALOG = assemble(PLUGINS).catalog.core

type Store = ReturnType<typeof newStore>
const store = (): Store => newStore({ plugins: PLUGINS } as never)
const page = (s: Store) => pagesOf(s.state.getState().books.b1 as Book)[0] as unknown as ItemPage
const run = (s: Store, action: string, args: object) =>
  s.actions.perform(action as never, args as never, { page: "p1" } as never)
const place = (s: Store) => {
  const done = run(s, "@matomezu/paper:item-place", { item: HEXAGON, w: 120, h: 80 })
  if (!done.ok) throw new Error(`could not place ${HEXAGON}: ${done.reason}`)
  return (done.result as { item: string }).item
}

test("写せない形を含めば写しにならず、貼るアクションはその形を名指して断り、そのページの複製は種類を添えて断る", () => {
  const s = store()
  const box = place(s)
  expect(clipOf(CATALOG, page(s), [box])).toBe("uncopyable")
  const pasted = run(s, "@matomezu/paper:item-paste", {
    shapes: [{ id: "a", item: HEXAGON, x: 0, y: 300, w: 120, h: 80, props: {} }],
    connectors: [],
  })
  expect(pasted).toMatchObject({ ok: false })
  expect((pasted as { detail?: string }).detail).toBe(
    `shape a cannot be copied: ${HEXAGON} does not keep its data under new ids`,
  )
  const duplicated = s.actions.perform(
    "@matomezu/base:page-duplicate" as never,
    { page: "p1" } as never,
    {
      book: "b1",
    } as never,
  )
  expect(duplicated).toMatchObject({
    ok: false,
    reason: "refused",
    kind: "@matomezu/base:unrenewable-shape",
  })
})
