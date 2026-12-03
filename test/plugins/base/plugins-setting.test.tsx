// 設定の「プラグイン」: 足した追加プラグインがスイッチ付きで並び（ビルトインプラグインは並べない）、入れると有効の設定に残り、切ると外れる
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { defineMessages } from "../../../web/src/core/i18n/messages"
import { type MovedIfOff, PURGED } from "../../../web/src/core/library-settle"
import { userSetting } from "../../../web/src/core/settings"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { ENABLED_PLUGINS } from "../../../web/src/plugins/base/settings/enabled-plugins"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { pluginKit } from "../../../web/src/store/kit"
import { placeAdded } from "../../../web/src/ui/layout"
import { definePluginUi } from "../../../web/src/ui/plugin"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"

afterEach(cleanup)

const kit = pluginKit("@ex/frame", defineMessages({}))
const EX = definePluginUi(kit.plugin({}), {})

// 追加プラグインのチェックを入れ、確かめのダイアログで有効にする
function enable(box: HTMLInputElement) {
  fireEvent.click(box)
  fireEvent.click(screen.getByRole("button", { name: "有効にする", hidden: true }))
}

// moved を移る物、stops を止まる物と答えるホストの口を持つ窓で、設定の「プラグイン」のタブを開く
function openPlugins(moved: readonly MovedIfOff[] = [], stops: readonly string[] = []) {
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    plugins: BUILTIN_UI,
    added: [EX],
    unreadableHost: { purge: async () => PURGED, movedIfOff: async () => ({ moved, stops }) },
  })
  render(
    <MatomezuProvider instance={store} layout={placeAdded(DEFAULT_LAYOUT, store.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  fireEvent.click(screen.getByRole("button", { name: "全体設定", hidden: true }))
  fireEvent.click(screen.getByRole("tab", { name: "プラグイン" }))
  const panel = screen.getByRole("tabpanel", { name: "プラグイン" })
  const boxes = within(panel).getAllByRole("checkbox") as HTMLInputElement[]
  const enabled = () => userSetting(store.catalog.core, store.state.getState().settings, ENABLED_PLUGINS.id)
  return { store, boxes, enabled }
}

test("設定の「プラグイン」に、足した追加プラグインがスイッチ付きで並び、入れると確かめてから有効の設定に残る", async () => {
  const { boxes, enabled } = openPlugins()
  expect(boxes.map(b => b.closest("label")?.textContent)).toEqual(["@ex/frame"])
  expect(boxes[0]?.checked).toBe(false) // 足したときは無効
  expect(enabled()).toEqual([])
  // 有効にする前に、画面と同じ力で動くことを出して確かめる。やめれば無効のまま
  fireEvent.click(boxes[0] as HTMLInputElement)
  const ask = screen.getByText("@ex/frame を有効にしますか").closest("dialog") as HTMLElement
  expect(ask.textContent).toContain(
    "このプラグインは matomezu の画面と同じ力で動きます。信頼できる物だけ有効にしてください",
  )
  fireEvent.click(within(ask).getByRole("button", { name: "やめる", hidden: true }))
  expect(enabled()).toEqual([])
  enable(boxes[0] as HTMLInputElement)
  expect(enabled()).toEqual(["@ex/frame"])
  fireEvent.click(boxes[0] as HTMLInputElement)
  await waitFor(() => expect(enabled()).toEqual([])) // 移る物が無ければ、確かめずに無効にする
  expect(screen.queryByText("プラグインを無効にしますか？")).toBeNull()
})

test("常駐が知らせた版を、id のあとに v を付けて出す（知らせる前は出さない）", () => {
  const { store, boxes } = openPlugins()
  const row = () => boxes[0]?.closest("label")?.textContent
  expect(row()).toEqual("@ex/frame")
  act(() => store.setHostPlugins({ enabled: [], versions: { "@ex/frame": "1.2.0" }, names: {}, installed: [] }))
  expect(row()).toEqual("@ex/frame v1.2.0")
})

test("無効にすると読めなくなる物が在れば、件数と在る所を出して確かめ、やめれば有効のまま、無効にするを押すと無効になる", async () => {
  const moved: MovedIfOff[] = [
    { id: "p1", kind: "page", holder: "b1", code: "W027", type: "@ex/frame:flow" },
    { id: "p2", kind: "page", holder: "b1", code: "W027", type: "@ex/frame:flow" },
  ]
  const { boxes, enabled } = openPlugins(moved)
  enable(boxes[0] as HTMLInputElement)
  fireEvent.click(boxes[0] as HTMLInputElement)
  const ask = (await screen.findByText("プラグインを無効にしますか？")).closest("dialog") as HTMLElement
  expect(
    within(ask).getByText("@ex/frame を無効にすると、次の物が読めなくなり、読めない物のフォルダへ移ります"),
  ).toBeTruthy()
  expect(within(ask).getByText("ページ 2 枚")).toBeTruthy()
  expect(within(ask).getByText(/^・フォルダ「.+」のページ 2 枚$/)).toBeTruthy() // 書庫に無い所は、ブックでない所として出る
  fireEvent.click(within(ask).getByRole("button", { name: "キャンセル", hidden: true }))
  expect(enabled()).toEqual(["@ex/frame"])
  fireEvent.click(boxes[0] as HTMLInputElement)
  await screen.findByText("プラグインを無効にしますか？")
  fireEvent.click(screen.getByRole("button", { name: "無効にする", hidden: true }))
  expect(enabled()).toEqual([])
})

test("常駐が数えた問題を行の下に出し（無効の行には出さない）、立つときに外した物は押せないスイッチの行にする", () => {
  const { store } = openPlugins()
  const panel = () => screen.getByRole("tabpanel", { name: "プラグイン" })
  const rows = () =>
    within(panel())
      .getAllByRole("checkbox")
      .map(b => b.closest("label")?.textContent)
  const problems = {
    dropped: [{ id: "@ex/frame", folder: "frame-old" }, { folder: "broken" }],
    owners: {},
    warned: ["@ex/frame"],
  }
  act(() => store.setHostPlugins({ enabled: [], versions: {}, names: {}, installed: [], problems }))
  const removed =
    "⚠ 起動のときに読めなかったので外しました。ほかの版にして起動し直すか、作り手に知らせてください。理由は AI に聞くと分かります"
  expect(rows()).toEqual(["@ex/frame", `@ex/frame（frame-old）${removed}`, `broken${removed}`])
  const boxes = within(panel()).getAllByRole("checkbox") as HTMLInputElement[]
  expect(boxes.map(b => b.disabled)).toEqual([false, true, true])
  enable(boxes[0] as HTMLInputElement)
  expect(rows()[0]).toEqual("@ex/frame⚠ 定義の一部が効いていません。詳しくは AI に聞いてください")
})

test("無効にすると止まる依存元が在れば、移る物が無くても確かめ、止まる物を並べる", async () => {
  const { boxes, enabled } = openPlugins([], ["@ex/lane"])
  enable(boxes[0] as HTMLInputElement)
  fireEvent.click(boxes[0] as HTMLInputElement)
  const ask = (await screen.findByText("プラグインを無効にしますか？")).closest("dialog") as HTMLElement
  expect(within(ask).getByText("@ex/frame を使う次のプラグインも動かなくなります: @ex/lane")).toBeTruthy()
  expect(within(ask).queryByText(/読めない物のフォルダへ移ります/)).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "無効にする", hidden: true }))
  expect(enabled()).toEqual([])
})

test("足りない依存先の訳を、オンの行だけに出す", () => {
  const { store, boxes } = openPlugins()
  const row = () => boxes[0]?.closest("label")?.textContent
  const problems = {
    dropped: [],
    owners: {},
    warned: [],
    unmet: {
      "@ex/frame": [
        { kind: "missing" as const, dependency: "@ex/glue" },
        { kind: "version" as const, dependency: "@ex/parts", range: "^2.0.0", version: "1.2.0" },
      ],
    },
  }
  act(() => store.setHostPlugins({ enabled: [], versions: {}, names: {}, installed: [], problems }))
  expect(row()).toEqual("@ex/frame")
  enable(boxes[0] as HTMLInputElement)
  expect(row()).toEqual(
    "@ex/frame⚠ 動いていません: 依存先の @ex/glue が入っていません⚠ 動いていません: 依存先の @ex/parts の版 v1.2.0 が ^2.0.0 に合いません",
  )
})
