// データセットのページのビュー: 格子でセルを選んで書き、Enter で決めるとその行をページに書く。読めない字は決められず印が付き、Escape で戻る。
// 列の設定は表を丸ごと書く（場合分けは dataset.test.ts）
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { CLIPBOARD_KEYS } from "../../../../web/src/host-client/window-io"
import { BUILTIN_CONTROL_CENTER } from "../../../../web/src/plugins"
import { DATASET } from "../../../../web/src/plugins/page-types/data/dataset"
import type { DatasetTable } from "../../../../web/src/plugins/page-types/data/dataset/table"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../../web/src/plugins/ui"
import { createMatomezu } from "../../../../web/src/store/create"
import type { PaneSending } from "../../../../web/src/store/options"
import { MatomezuProvider } from "../../../../web/src/ui/store-context"
import { WindowRoot } from "../../../../web/src/ui/WindowRoot"
import { testPage } from "../../../lineup"
import { showFirstBook, worldRows } from "../../../support"

afterEach(cleanup)

type PaneHost = NonNullable<NonNullable<Parameters<typeof createMatomezu>[0]>["paneHost"]>

const TABLE: DatasetTable = {
  columns: [
    { id: "c1", name: "月", type: "text" },
    { id: "c2", name: "売上", type: "number", required: true },
  ],
  rows: [
    { id: "r1", cells: ["1月", 10] },
    { id: "r2", cells: ["2月", 20] },
  ],
}

function setup({ locked = false, paneHost }: { locked?: boolean; paneHost?: PaneHost } = {}) {
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    plugins: BUILTIN_UI,
    clipboardEventOf: key => CLIPBOARD_KEYS[key],
    ...(paneHost ? { paneHost } : {}),
  })
  const page = testPage(DATASET.id, "d1", { title: "売上", table: TABLE, ...(locked ? { locked } : {}) } as never)
  act(() => store.receive({ ...worldRows([], [page]), settings: {} }, []))
  showFirstBook(store)
  act(() => store.actions.openPageById("s1", "d1"))
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  const tableOf = () => (store.state.getState().pages.d1 as unknown as { table: DatasetTable }).table
  return { store, tableOf }
}

const cell = (row: number, col: number) =>
  document.querySelector(`td[data-row="${row}"][data-col="${col}"]`) as HTMLElement
const input = () => screen.getByLabelText("データセットのセル") as HTMLInputElement

test("セルを押して打ち、Enter で決めると、その行をページに書いて下へ動く", () => {
  const { tableOf } = setup()
  expect(screen.getByRole("heading", { name: "売上" })).toBeTruthy()
  fireEvent.pointerDown(cell(0, 1), { button: 0 })
  fireEvent.change(input(), { target: { value: "15" } })
  fireEvent.keyDown(input(), { key: "Enter" })
  expect(tableOf().rows[0]).toEqual({ id: "r1", cells: ["1月", 15] })
  expect(input().style.getPropertyValue("--at-row")).toBe("1")
})

test("打ちかけのセルは、焦点が外れたら決めて書く", () => {
  const { tableOf } = setup()
  fireEvent.pointerDown(cell(0, 1), { button: 0 })
  fireEvent.change(input(), { target: { value: "25" } })
  fireEvent.blur(input())
  expect(tableOf().rows[0]).toEqual({ id: "r1", cells: ["1月", 25] })
})

test("読めない字は決められず印が付き、Escape で戻る", () => {
  const { tableOf } = setup()
  fireEvent.pointerDown(cell(1, 1), { button: 0 })
  fireEvent.change(input(), { target: { value: "abc" } })
  fireEvent.keyDown(input(), { key: "Enter" })
  expect(input().getAttribute("aria-invalid")).toBe("true")
  expect(input().style.getPropertyValue("--at-row")).toBe("1")
  fireEvent.keyDown(input(), { key: "Escape" })
  expect(input().value).toBe("")
  expect(tableOf()).toEqual(TABLE)
})

test("列の設定で列を足すと、表を丸ごと書く（今の列と行は id を保つ）", () => {
  const { tableOf } = setup()
  fireEvent.click(screen.getByRole("button", { name: "列の設定…" }))
  fireEvent.click(screen.getByRole("button", { name: "＋ 列を足す" }))
  fireEvent.click(screen.getByRole("button", { name: "確定" }))
  const table = tableOf()
  expect(table.columns.map(c => [c.name, c.type])).toEqual([
    ["月", "text"],
    ["売上", "number"],
    ["列 3", "number"],
  ])
  expect(table.columns.slice(0, 2).map(c => c.id)).toEqual(["c1", "c2"])
  expect(table.rows.map(r => [r.id, ...r.cells])).toEqual([
    ["r1", "1月", 10, 0],
    ["r2", "2月", 20, 0],
  ])
})

test("行番号の外を右クリックすると基本設定…が出て、名前とロックの基本設定を開く（紙は効かないので出さない）。行番号では行のメニュー", () => {
  setup()
  fireEvent.contextMenu(screen.getByRole("heading", { name: "売上" }))
  fireEvent.click(screen.getByRole("menuitem", { name: "基本設定…" }))
  const dialog = screen.getByRole("dialog", { name: "基本設定" })
  expect((dialog.querySelector("input[type=text], input:not([type])") as HTMLInputElement).value).toBe("売上")
  expect(within(dialog).queryByRole("combobox", { name: "紙のサイズ" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "閉じる" }))
  fireEvent.contextMenu(document.querySelector('th[data-row="0"]') as HTMLElement)
  expect(screen.getByRole("menuitem", { name: "行を消す" })).toBeTruthy()
  expect(screen.queryByRole("menuitem", { name: "基本設定…" })).toBeNull()
})

// クリップボードのイベントが運ぶ物（text/plain だけ）
const carried = (text: string) => ({
  getData: (f: string) => (f === "text/plain" ? text : ""),
  setData: () => {},
  files: [] as File[],
})
const HOST = "http://localhost:1"

test("選んだセルで Mod+V を押すと、続く paste のイベントのタブ区切りの字を、そのセルから貼る", () => {
  const { store, tableOf } = setup()
  fireEvent.pointerDown(cell(0, 1), { button: 0 })
  fireEvent.keyDown(input(), { key: "v", ctrlKey: true })
  let ran = false
  act(() => {
    ran = store.clipboardEvent("paste", carried("15\n25"), HOST)
  })
  expect(ran).toBe(true)
  expect(tableOf().rows.map(r => r.cells)).toEqual([
    ["1月", 15],
    ["2月", 25],
  ])
})

test("セルに入っている間は、Mod+V はコマンドを待たず、入力Form が字に差し込む（タブ・改行は空白に）", () => {
  const { store, tableOf } = setup()
  fireEvent.pointerDown(cell(0, 0), { button: 0 })
  fireEvent.keyDown(input(), { key: "F2" })
  fireEvent.keyDown(input(), { key: "v", ctrlKey: true })
  expect(store.clipboardEvent("paste", carried("x\ty"), HOST)).toBe(false)
  fireEvent.paste(input(), { clipboardData: carried("x\ty") })
  expect(input().value).toBe("1月x y")
  expect(tableOf()).toEqual(TABLE)
})

test("クリップボードのイベントの外では、何も貼らない", () => {
  const { store, tableOf } = setup()
  fireEvent.pointerDown(cell(0, 1), { button: 0 })
  const command = store.actions.command as (stage: string, id: string) => boolean
  act(() => void command("s1", "@matomezu/data:sheet-paste"))
  expect(tableOf()).toEqual(TABLE)
})

test("書けない表で Mod+V を押すと、貼らずにトーストで知らせる（Delete などと同じ）", () => {
  const { store, tableOf } = setup({ locked: true })
  fireEvent.pointerDown(cell(0, 1), { button: 0 })
  fireEvent.keyDown(input(), { key: "v", ctrlKey: true })
  act(() => void store.clipboardEvent("paste", carried("15"), HOST))
  expect(tableOf()).toEqual(TABLE)
  expect(store.state.getState().toasts.length).toBe(1)
})

test("内蔵ブラウザで AI がセルに打った字は、ツールの終わりに戻し、次のセルを押しても書かない。利用者が打ちかけた字は残す", () => {
  let now: PaneSending = "ready"
  const listeners = new Set<() => void>()
  const turn = (next: PaneSending) =>
    act(() => {
      now = next
      for (const tell of listeners) tell()
    })
  const { tableOf } = setup({
    paneHost: {
      sending: () => now,
      press: () => (now === "ready" ? "taken" : "stale"),
      watch: listener => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      openUsualBrowser: async () => {},
    },
  })
  turn("typing")
  fireEvent.pointerDown(cell(0, 1), { button: 0 })
  fireEvent.change(input(), { target: { value: "99" } })
  fireEvent.blur(input())
  turn("ready")
  expect(input().value).toBe("")
  fireEvent.pointerDown(cell(1, 1), { button: 0 })
  expect(tableOf()).toEqual(TABLE)

  fireEvent.change(input(), { target: { value: "25" } })
  turn("typing")
  fireEvent.change(input(), { target: { value: "99" } })
  turn("ready")
  expect(input().value).toBe("25")
  fireEvent.pointerDown(cell(0, 1), { button: 0 })
  expect(tableOf().rows[1]).toEqual({ id: "r2", cells: ["2月", 25] })
})
