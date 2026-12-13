// プラグインフレーム: タスクボードが作るスロットに追加プラグインが置いたウィジェットが並ぶ。
// plugin-frames はボードのレーンの右に（そのボードのプロジェクトの id と、一番上のボードかを受け取る）、
// lane-frames は各レーンのチケットカードの並びの先頭に（プロジェクトとレーンの id と、一番上のボードかを受け取る）。
// 無効のプラグイン（名乗りと文言だけで組んだ物）は、ウィジェットを置かない
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, render } from "@testing-library/react"
import { defineMessages } from "../../../web/src/core/i18n/messages"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { LANE_FRAMES, PLUGIN_FRAMES } from "../../../web/src/plugins/taskboard/board/slots"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { pluginKit } from "../../../web/src/store/kit"
import { defineWidget, placeAdded } from "../../../web/src/ui/layout"
import { definePluginUi, withoutUi } from "../../../web/src/ui/plugin"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"

afterEach(cleanup)

const kit = pluginKit("@ex/frame", defineMessages({}))
const FRAME = defineWidget({
  id: kit.name("frame"),
  slots: [PLUGIN_FRAMES],
  place: PLUGIN_FRAMES,
  view: ({ project, top }) => (
    <div data-ex-frame={project} data-top={String(top)}>
      frame
    </div>
  ),
})
const LANE_FRAME = defineWidget({
  id: kit.name("lane-frame"),
  slots: [LANE_FRAMES],
  place: LANE_FRAMES,
  view: ({ project, lane, top }) => (
    <div data-ex-lane={lane} data-project={project} data-top={String(top)}>
      lane frame
    </div>
  ),
})
const EX = definePluginUi(kit.plugin({}), { widgets: [FRAME, LANE_FRAME] })

function renderBoard(added: typeof EX | ReturnType<typeof withoutUi>, boards = 1) {
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    plugins: BUILTIN_UI,
    added: [added as typeof EX],
  })
  const project = store.actions.perform("@matomezu/taskboard:project-add", { name: "P" })
  const more =
    boards > 1
      ? [store.actions.perform("@matomezu/taskboard:project-add", { name: "Q", prefix: "B-", storyPrefix: "C" })]
      : []
  const ids = [project, ...more].map(r => (r.ok ? (r.result as { project: string }).project : ""))
  render(
    <MatomezuProvider instance={store} layout={placeAdded(DEFAULT_LAYOUT, store.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  return { store, ids: ids as [string, ...string[]] }
}

const frames = () => [...document.querySelectorAll("[data-ex-frame]")]

test("プラグインフレームのスロットに置いたウィジェットが、そのボードのプロジェクトの id を受け取って並ぶ", () => {
  const { ids } = renderBoard(EX)
  expect(ids[0]).not.toBe("")
  expect(frames().map(f => f.getAttribute("data-ex-frame"))).toEqual([ids[0]])
  expect(frames()[0]?.getAttribute("data-top")).toBe("true")
})

test("ボードを 2 つ出すと、2 つ目のボードの枠は一番上のボードでないと受け取る", () => {
  const { store, ids } = renderBoard(EX, 2)
  act(() => {
    store.actions.perform("@matomezu/base:settings-set", {
      values: { "@matomezu/taskboard:shown-projects": ids, "@matomezu/taskboard:project-order": ids },
    })
  })
  expect(frames().map(f => `${f.getAttribute("data-ex-frame")} ${f.getAttribute("data-top")}`)).toEqual([
    `${ids[0]} true`,
    `${ids[1]} false`,
  ])
})

test("レーンのスロットに置いたウィジェットが、各レーンのチケットカードの並びの先頭に、プロジェクトとレーンの id を受け取って並ぶ", () => {
  const { store, ids } = renderBoard(EX)
  const projects = store.state.getState().records["@matomezu/taskboard:project"] ?? {}
  const lanes = (projects[ids[0] ?? ""] as { lanes: { id: string }[] } | undefined)?.lanes
  const shown = [...document.querySelectorAll("[data-ex-lane]")]
  expect(shown.map(f => f.getAttribute("data-ex-lane"))).toEqual(lanes?.map(l => l.id) ?? [])
  expect(shown.every(f => f.getAttribute("data-project") === ids[0] && f.getAttribute("data-top") === "true")).toBe(
    true,
  )
  expect(shown[0]?.previousElementSibling).toBeNull()
})

test("無効のプラグイン（名乗りと文言だけで組んだ物）は、ウィジェットを置かない", () => {
  renderBoard(withoutUi(EX))
  expect(document.querySelector("[data-ex-frame]")).toBeNull()
  expect(document.querySelector("[data-ex-lane]")).toBeNull()
})
