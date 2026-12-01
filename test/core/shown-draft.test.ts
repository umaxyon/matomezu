// 下書きを重ねたページ
import { expect, test } from "bun:test"
import { pageWithDraft } from "../../web/src/core/shown-draft"
import { drawingPage } from "../lineup"

const page = drawingPage("p1", {
  items: [
    {
      id: "a",
      item: "x:box",
      x: 0,
      y: 0,
      props: { color: "red" },
      shapes: [{ id: "c", item: "x:box", x: 0, y: 0, props: {} }],
    },
  ],
}) as never

test("アイテムの項目に重ね、中身のフィールドを替える。どの深さの子の形にも重ね、無いアイテムならそのまま", () => {
  const top = pageWithDraft(page, { item: "a", props: { theme: "t" }, content: { blocks: [1] } })
  expect(top.items?.[0]).toMatchObject({ props: { color: "red", theme: "t" }, blocks: [1] })
  const child = pageWithDraft(page, { item: "c", props: { color: "blue" } })
  expect((child.items![0] as unknown as { shapes: { props: unknown }[] }).shapes[0]?.props).toEqual({ color: "blue" })
  expect(pageWithDraft(page, { item: "z", props: { color: "blue" } })).toBe(page)
})

test("アイテムを名指さなければ、ページの設定の項目に重ねる（ほかのページを名指せば重ねない）", () => {
  expect(pageWithDraft(page, { props: { orientation: "portrait" } })).toMatchObject({
    settings: { orientation: "portrait" },
  })
  expect(pageWithDraft(page, { page: "p9", props: { orientation: "portrait" } })).toBe(page)
})
