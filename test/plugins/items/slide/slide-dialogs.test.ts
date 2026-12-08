// スライドの上で、形の定義が名指す編集のダイアログを開く（slide-edit）。ダイアログは開いた側が渡した書き方（ShapeEditArgs の update）で書くので、slide の形は slide-update で変わる

import { expect, test } from "bun:test"
import { pagesOf } from "../../../../web/src/core/book"
import type { ShapeEditArgs } from "../../../../web/src/core/def/item"
import { SLIDE_EDIT } from "../../../../web/src/plugins/items/slide/commands"
import { SLIDE, testBinder, testBook, testPage, withSlide } from "../../../lineup"
import { newStore } from "../../../support"

const SCRAP_BOX = "@matomezu/scrap:shape-scrap-box"
const ELLIPSE = "@matomezu/slide:slide-ellipse"
const SCRAP = { page: "p-other", area: { x: 0, y: 0, w: 400, h: 200 }, scale: 0.5 }

// スクラップボックス sb と楕円 e を置いたスライドのページ p1
const ready = () =>
  newStore({
    books: [
      testBook("b1", "スライド", [
        testBinder(
          "b1-slides",
          "スライド",
          SLIDE,
          withSlide(testPage(SLIDE, "p1", { title: "1", paper: "@matomezu/base:ratio-16x9" }), [
            { id: "sb", item: SCRAP_BOX, x: 10, y: 20, props: SCRAP },
            { id: "e", item: ELLIPSE, x: 300, y: 20, w: 100, h: 50, props: {} },
          ]),
        ),
      ]),
    ],
  })
type Store = ReturnType<typeof ready>
const slide = (store: Store) => pagesOf(store.state.getState().books.b1!)[0]!.slide ?? []
const command = (store: Store, args: { item: string }) =>
  (store.actions.command as (stage: string, id: string, ...args: unknown[]) => boolean)("s1", SLIDE_EDIT.id, args)

test("slide の形の「設定」は、その形の編集のダイアログを開き、ダイアログの書き方は slide-update で slide の形を変える", () => {
  const store = ready()
  store.actions.openPage("s1", "p1")
  command(store, { item: "sb" })
  const dialog = store.state.getState().dialog
  expect(dialog?.id).toBe("@matomezu/scrap:scrap-box-edit" as never)
  const args = dialog?.args as ShapeEditArgs
  expect(args).toMatchObject({ page: "p1", item: "sb" })
  expect(args.update({ line: "none" })).toBe("written")
  expect(slide(store).find(s => s.id === "sb")?.props).toMatchObject({ ...SCRAP, line: "none" })
  // 形の項目に合わない値は、slide-update が断り、断りの文を返す（形は変わらない）
  expect(args.update({ line: 3 })).not.toBe("written")
  expect(slide(store).find(s => s.id === "sb")?.props).toMatchObject({ line: "none" })
})

test("編集のダイアログを持たない形（描画シェイプ）では「設定」を開かない", () => {
  const store = ready()
  store.actions.openPage("s1", "p1")
  command(store, { item: "e" })
  expect(store.state.getState().dialog).toBeNull()
})
