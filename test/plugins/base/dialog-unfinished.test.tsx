// ［作成］や［確定］を押すまで保存しない短い入力の書きかけ: 窓を読み直して同じダイアログを開くと戻り、閉じると外す。
// 1 つのダイアログにいくつ入力があっても、全部戻る（クラスの行）。別の物のダイアログには戻さない
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen } from "@testing-library/react"
import { pagesOf } from "../../../web/src/core/book"
import type { DialogId } from "../../../web/src/core/catalog"
import { WRITTEN } from "../../../web/src/core/def/item"
import { shapesOf } from "../../../web/src/core/placed"
import type { Book } from "../../../web/src/core/schema/book"
import type { Unfinished } from "../../../web/src/core/unfinished"
import { NEW_BOOK_DIALOG } from "../../../web/src/plugins/base/book-new/dialog"
import { LIBRARY_NEW_FOLDER_DIALOG } from "../../../web/src/plugins/base/library/dialog"
import {
  CLASS_EDIT_DIALOG,
  ROW_ADD_DIALOG,
  ROW_EDIT_DIALOG,
  TABLE_EDIT_DIALOG,
} from "../../../web/src/plugins/items/class-er/boxes"
import type { DialogArgs } from "../../../web/src/store/dialogs"
import { SAMPLE_BOOKS, samplePage } from "../../sample-books"
import { renderScreen } from "../../screen"

afterEach(cleanup)

// 書きかけ unfinished を運んだ窓（ブックは books。渡さなければ見本のブック）でダイアログを開く
function open<D extends DialogId>(
  dialog: D,
  args: DialogArgs<D>,
  unfinished: readonly Unfinished[] = [],
  books: Book[] = SAMPLE_BOOKS,
) {
  cleanup()
  const store = renderScreen({ unfinished, books })
  act(() => store.actions.openDialog("s1", dialog, ...args))
  return store
}
const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement
const write = (name: string, value: string) => fireEvent.change(field(name), { target: { value } })

test("新しいブックとフォルダの名前は、読み直して開くと戻り、閉じると外れる。別のフォルダに作るダイアログには戻らない", () => {
  const book = open(NEW_BOOK_DIALOG.id, [])
  write("ブックの名前", "企画")
  const carried = book.unfinishedToCarry()
  const again = open(NEW_BOOK_DIALOG.id, [], carried)
  expect(field("ブックの名前").value).toBe("企画")
  fireEvent.keyDown(screen.getByRole("dialog", { name: "新しいブック" }), { key: "Escape" })
  expect(again.unfinishedToCarry()).toEqual([])

  const folder = open(LIBRARY_NEW_FOLDER_DIALOG.id, [{ into: "a" }])
  write("フォルダ名", "資料")
  const held = folder.unfinishedToCarry()
  open(LIBRARY_NEW_FOLDER_DIALOG.id, [{ into: "b" }], held)
  expect(field("フォルダ名").value).toBe("")
  open(LIBRARY_NEW_FOLDER_DIALOG.id, [{ into: "a" }], held)
  expect(field("フォルダ名").value).toBe("資料")
})

test("クラスの行の入力は、読み直して開くと全部戻る", () => {
  const args = { page: samplePage("b1"), box: "box", section: "ops" } as const
  const store = open(ROW_ADD_DIALOG.id, [args])
  write("名前", "save")
  write("引数", "path: string")
  write("戻り値の型", "void")
  const carried = store.unfinishedToCarry()
  expect(carried).toHaveLength(3)
  open(ROW_ADD_DIALOG.id, [args], carried)
  expect(["名前", "引数", "戻り値の型"].map(name => field(name).value)).toEqual(["save", "path: string", "void"])
})

test("クラスとテーブルの箱と、行の編集の入力は、読み直して開くと、保存した値でなく書きかけに戻る", () => {
  const page = samplePage("b1")
  const store = renderScreen()
  const place = (item: "class" | "table", name: string) => {
    const at = { x: item === "class" ? 50 : 400, y: 100 }
    const args = { item: `@matomezu/class-er:shape-${item}`, at, props: { name } }
    act(() => {
      expect(store.actions.perform("@matomezu/paper:item-place", args as never, { page })).toMatchObject({ ok: true })
    })
    const shapes = shapesOf(pagesOf(store.state.getState().books.b1 as Book)[0]!)
    return shapes.find(s => (s.props as { name?: string }).name === name)!.id
  }
  const kind = place("class", "Shop")
  const table = place("table", "shops")
  let row = ""
  act(() => {
    const done = store.actions.perform(
      "@matomezu/class-er:row-add",
      { box: table, section: "columns", props: { name: "id" } } as never,
      { page },
    )
    row = (done as { result: { row: string } }).result.row
  })
  const update = () => WRITTEN
  const books = [store.state.getState().books.b1 as Book]
  const reopened = <D extends DialogId>(dialog: D, args: DialogArgs<D>, label: string, saved: string) => {
    const before = open(dialog, args, [], books)
    expect(field(label).value).toBe(saved)
    write(label, "書きかけ")
    open(dialog, args, before.unfinishedToCarry(), books)
    return field(label).value
  }
  expect(reopened(CLASS_EDIT_DIALOG.id, [{ page, item: kind, update }], "クラス名", "Shop")).toBe("書きかけ")
  expect(reopened(TABLE_EDIT_DIALOG.id, [{ page, item: table, update }], "テーブル名", "shops")).toBe("書きかけ")
  expect(reopened(ROW_EDIT_DIALOG.id, [{ page, box: table, row }], "列名", "id")).toBe("書きかけ")
})
