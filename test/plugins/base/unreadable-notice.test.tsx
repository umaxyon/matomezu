// 読めない物が移った・戻ったときの知らせ: 窓を開いたあと 1 回だけのダイアログ。訳ごとの数は多い順に 3 行まで、残りは「ほか」。訳には原因の追加プラグインの名前を添える。
// ［見る］は書庫のスクリーンで読めない物のフォルダを開き、戻っただけなら［閉じる］だけ。閉じたら同じ窓では出さない
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { UNREADABLE_ID } from "../../../web/src/core/folders"
import type { UnreadableNotice } from "../../../web/src/core/library-settle"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { LIBRARY_SCREEN } from "../../../web/src/plugins/base/library/screen"
import { LIBRARY_FOLDER } from "../../../web/src/plugins/base/library/state"
import { CONTENT_AREA } from "../../../web/src/plugins/control-center"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { pluginValueOf } from "../../../web/src/store/plugin-state"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"

afterEach(cleanup)

function open(notice: UnreadableNotice) {
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    plugins: BUILTIN_UI,
    unreadableNotice: notice,
  })
  const tree = () => (
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <WindowRoot />
    </MatomezuProvider>
  )
  const drawn = render(tree())
  return { store, redraw: () => drawn.rerender(<div key="again">{tree()}</div>) }
}

test("移った物は、数と訳ごとの数（多い順に 3 行、残りはほか）と戻った数を出し、［見る］で書庫の読めない物のフォルダを開く。閉じたら描き直しても出ない", () => {
  const { store, redraw } = open({
    moved: [
      { code: "W027", type: "@foo/board:card", count: 2 },
      { code: "W005", count: 1 },
      { code: "W027", type: "@foo/board:lane", count: 2 },
      { code: "W029", count: 3 },
      { code: "W027", type: "@bar/x:y", count: 1 },
    ],
    returned: 2,
  })
  expect(screen.getByText("読めない物が 9 件移りました")).toBeTruthy()
  const lines = [...document.querySelectorAll("dialog[role=alertdialog] p")].map(p => p.textContent)
  expect(lines).toEqual([
    "読めない物が 9 件移りました",
    "プラグインが入っていません: @foo/board　4 件",
    "決まりに合いません　3 件",
    "形が合いません　1 件",
    "ほか 1 件",
    "読めるようになった物が 2 件戻りました",
  ])
  act(() => {
    fireEvent.click(screen.getByRole("button", { name: "見る", hidden: true }))
  })
  // コントロールセンターの上なので、書庫のスクリーンは開かず、コンテンツエリアを書庫の画面に替えて、そこに読めない物のフォルダを出す
  const s = store.state.getState()
  const center = s.window.order.at(-1) as string
  expect(s.window.screens.some(x => x.def === LIBRARY_SCREEN.id)).toBe(false)
  expect(pluginValueOf(s.pluginValues, center, LIBRARY_FOLDER)).toBe(UNREADABLE_ID)
  expect(pluginValueOf(s.pluginValues, center, CONTENT_AREA)).toBe("@matomezu/control-center:library-area")
  expect(screen.queryByText("読めない物が 9 件移りました")).toBeNull()
  redraw()
  expect(screen.queryByText("読めない物が 9 件移りました")).toBeNull()
})

test("戻っただけなら、戻った数と［閉じる］だけ", () => {
  open({ moved: [], returned: 3 })
  expect(screen.getByText("読めるようになった物が 3 件戻りました")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "見る", hidden: true })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "閉じる", hidden: true }))
  expect(screen.queryByText("読めるようになった物が 3 件戻りました")).toBeNull()
})

test("データの形を移し替えただけなら、その文と、プラグインごとの移し替えた数（ページとレコードを足した数）と［閉じる］だけ", () => {
  open({ moved: [], returned: 0, migrated: [{ plugin: "@ex/memo", pages: 2, records: 3 }] })
  expect(screen.getByText("データの形を、新しいバージョンに移し替えました")).toBeTruthy()
  expect(document.body.textContent).toContain("@ex/memo　5 件")
  expect(screen.queryByRole("button", { name: "見る", hidden: true })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "閉じる", hidden: true }))
  expect(screen.queryByText("データの形を、新しいバージョンに移し替えました")).toBeNull()
})

test("移し替えたプラグインの行は、多い順に 3 行まで、残りはほかの数", () => {
  open({
    moved: [],
    returned: 0,
    migrated: [
      { plugin: "@ex/a", pages: 1 },
      { plugin: "@ex/b", pages: 4 },
      { plugin: "@ex/c", records: 3 },
      { plugin: "@ex/d", pages: 2 },
      { plugin: "@ex/e", pages: 1, records: 1 },
    ],
  })
  const text = document.body.textContent ?? ""
  expect(text).toContain("@ex/b　4 件")
  expect(text).toContain("@ex/c　3 件")
  expect(text).not.toContain("@ex/a")
  expect(text.indexOf("@ex/b")).toBeLessThan(text.indexOf("@ex/c"))
  expect(screen.getByText("ほか 3 件")).toBeTruthy()
})

test("移った物と移し替えが混ざれば、移った物の知らせの下に、移し替えの文とプラグインごとの数を添える", () => {
  open({ moved: [{ code: "W028", count: 1 }], returned: 0, migrated: [{ plugin: "@ex/memo", pages: 1 }] })
  expect(screen.getByText("読めない物が 1 件移りました")).toBeTruthy()
  expect(screen.getByText("データの形を、新しいバージョンに移し替えました")).toBeTruthy()
  expect(document.body.textContent).toContain("@ex/memo　1 件")
  expect(screen.getByRole("button", { name: "見る", hidden: true })).toBeTruthy()
})

test("形が合わない・決まりに合わない訳は、原因の定義の追加プラグインが分かれば、その名前を添える（2 つ以上なら並べる。ビルトインプラグインは添えない）", () => {
  const { store } = open({
    moved: [
      { code: "W028", owners: ["@ex/stamps", "@ex/frame"], count: 2 },
      { code: "W029", owners: ["@ex/stamps", "@matomezu/drawing"], count: 1 },
      { code: "W028", owners: ["@matomezu/line"], count: 1 },
    ],
    returned: 0,
  })
  const names = { "@ex/stamps": { title: "スタンプ" }, "@ex/frame": { title: "額縁" } }
  act(() => store.setHostPlugins({ enabled: [], versions: {}, names }))
  const lines = [...document.querySelectorAll("dialog[role=alertdialog] p")].map(p => p.textContent)
  expect(lines).toEqual([
    "読めない物が 4 件移りました",
    "形が合いません: スタンプ、額縁　2 件",
    "決まりに合いません: スタンプ　1 件",
    "形が合いません　1 件",
  ])
})
