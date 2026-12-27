// 利用者パネルのボタンの並び（スロット content-areas）: 郵便箱・書庫・プロジェクト・横断検索のあとに、追加プラグインのボタンが並ぶ。
// 利用者が隠したボタンは、その画面ごと出ない。横断検索のボタンは左サイドパネルを開け閉めし、出している画面は替えない。
// 見本のプラグインの文言は台帳（core/catalog.ts）に書き足さないので、型はキャストで通す
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { defineMessages } from "../../../web/src/core/i18n/messages"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { CONTROL_CENTER_MESSAGES } from "../../../web/src/plugins/control-center/messages"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { pluginKit } from "../../../web/src/store/kit"
import { defineWidget, placeAdded } from "../../../web/src/ui/layout"
import { definePluginUi } from "../../../web/src/ui/plugin"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"

afterEach(cleanup)

const kit = pluginKit("@ex/tile", defineMessages({ Extra: { en: "Extra", ja: "足した物" } }))
const AREA = defineWidget({
  id: kit.name("area"),
  title: kit.message("Extra") as never,
  slots: ["@matomezu/control-center:content-areas"],
  place: "@matomezu/control-center:content-areas",
  "@matomezu/control-center:content-area-tile": { title: kit.message("Extra") as never, icon: <span>E</span> },
  view: () => <div data-ex-area>extra</div>,
})
const EX = definePluginUi(kit.plugin({}), { widgets: [AREA] })

const T = CONTROL_CENTER_MESSAGES
const renderCenter = (added = EX) => {
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    plugins: BUILTIN_UI,
    added: [added] as never,
  })
  render(
    <MatomezuProvider instance={store} layout={placeAdded(DEFAULT_LAYOUT, store.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  return store
}
// 利用者パネル（全体設定の歯車のあるパネル）の中のボタン
const panel = () => {
  const p = screen.getByRole("button", { name: "全体設定", hidden: true }).closest("section")
  if (!(p instanceof HTMLElement)) throw new Error("no user panel")
  return p
}
const tileNames = () =>
  within(panel())
    .getAllByRole("button", { hidden: true })
    .filter(b => b.hasAttribute("aria-pressed"))
    .map(b => b.getAttribute("aria-label"))
const tile = (name: string) => within(panel()).getByRole("button", { name, hidden: true })

test("郵便箱・書庫・プロジェクト・横断検索のあとに、追加プラグインのボタンが並ぶ", () => {
  renderCenter()
  expect(tileNames()).toEqual([T.Mailbox.ja, T.Library.ja, T.Projects.ja, T["Wide search"].ja, "足した物"])
})

test("利用者が隠したボタンは、その画面ごと出ない", () => {
  const store = renderCenter()
  act(() => {
    store.actions.perform("@matomezu/base:settings-set", {
      values: {
        "@matomezu/base:ui-mapping-changes": {
          "@matomezu/control-center:content-areas": {
            hidden: ["@matomezu/control-center:library-area", "@ex/tile:area"],
          },
        },
      },
    })
  })
  expect(tileNames()).toEqual([T.Mailbox.ja, T.Projects.ja, T["Wide search"].ja])
  expect(document.querySelector("[data-ex-area]")).toBeNull()
})

test("横断検索のボタンは左サイドパネルを開け閉めし、出している画面（プロジェクト）は替えない", () => {
  renderCenter()
  const search = () => tile(T["Wide search"].ja)
  expect(search().getAttribute("aria-pressed")).toBe("false")
  act(() => fireEvent.click(search()))
  expect(search().getAttribute("aria-pressed")).toBe("true")
  expect(tile(T.Projects.ja).getAttribute("aria-pressed")).toBe("true")
  act(() => fireEvent.click(search()))
  expect(search().getAttribute("aria-pressed")).toBe("false")
})

test("サイドカラムの参加者リストと利用者パネルを隠しても、画面は描ける", () => {
  const store = renderCenter()
  act(() => {
    store.actions.perform("@matomezu/base:settings-set", {
      values: {
        "@matomezu/base:ui-mapping-changes": {
          "@matomezu/control-center:side-column": {
            hidden: ["@matomezu/control-center:participant-list", "@matomezu/control-center:user-panel"],
          },
        },
      },
    })
  })
  expect(screen.queryByRole("button", { name: "全体設定", hidden: true })).toBeNull()
})

test("サイドカラムのウィジェットは、定義で名乗った物だけが［参加者］のボタンの側に入る", () => {
  const side = (id: string) =>
    defineWidget({
      id: kit.name(id),
      title: kit.message("Extra") as never,
      slots: ["@matomezu/control-center:side-column"],
      place: "@matomezu/control-center:side-column",
      ...(id === "people" ? { "@matomezu/control-center:compact-with-participants": true as const } : {}),
      view: () => <p data-ex-side={id}>extra</p>,
    })
  renderCenter(definePluginUi(kit.plugin({}), { widgets: [side("people"), side("menu")] }))
  const sideOf = (selector: string) =>
    document.querySelector(selector)?.closest("[data-side]")?.getAttribute("data-side")
  expect(sideOf('[data-ex-side="people"]')).toBe("people")
  expect(sideOf('[data-ex-side="menu"]')).toBe("menu")
  expect(panel().closest("[data-side]")?.getAttribute("data-side")).toBe("menu")
})
