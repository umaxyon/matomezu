// ステージを並べないスクリーンの道具: 定義が道具の組を名指せば、道具の 4 つのコマンドをそのスクリーンからも呼べ、Space で道具のアイコンを開き、Escape で閉じる
import { expect, test } from "bun:test"
import { z } from "zod"
import { defineMessages } from "../../web/src/core/i18n/messages"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { NO_STAGE } from "../../web/src/store/dialogs"
import { pluginKit } from "../../web/src/store/kit"
import { createMatomezuInstance } from "../../web/src/store/store"

const SET = "@matomezu/base:select-bird"
const SELECT = "@matomezu/base:select"

function withToolScreen() {
  const kit = pluginKit("k", defineMessages({ Shelf: { en: "Shelf", ja: "たな" } }))
  const screen = kit.defineScreen({
    id: "shelf-screen",
    title: "Shelf",
    aiDescription: "A shelf.",
    props: z.strictObject({}),
    tools: SET,
  })
  const m = createMatomezuInstance({
    plugins: BUILTIN,
    added: [kit.plugin({ screens: [screen] })],
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
  })
  m.actions.openScreen("k:shelf-screen" as never, {} as never)
  const at = m.state.getState().window.screens.find(s => s.def === "k:shelf-screen")?.id ?? ""
  m.actions.makeScreenCurrent(at)
  return { m, at }
}

test("道具の組を名指したスクリーンでは、Space で道具のアイコンを開き、Escape・Space で閉じる", () => {
  const { m, at } = withToolScreen()
  expect(m.actions.pressKey("Space")).toBe(true)
  expect(m.state.getState().picker).toMatchObject({ stage: NO_STAGE, screen: at })
  expect(m.actions.pressKey("Escape")).toBe(true)
  expect(m.state.getState().picker).toBeNull()
  m.actions.pressKey("Space")
  expect(m.actions.pressKey("Space")).toBe(true)
  expect(m.state.getState().picker).toBeNull()
})

test("道具を替えるコマンドは、呼ばれたスクリーンの道具を替える。組に無い道具には替えず、組の無いスクリーンには出さない", () => {
  const { m, at } = withToolScreen()
  const tools = () => m.state.getState().window.screens.find(s => s.id === at)?.tools
  expect(m.actions.command(at, "@matomezu/base:tool-set", SELECT)).toBe(true)
  expect(tools()).toEqual({ [SET]: SELECT })
  m.actions.command(at, "@matomezu/base:tool-set", "@matomezu/tree:edit" as never)
  expect(tools()).toEqual({ [SET]: SELECT })
  const center = m.state.getState().window.screens.find(s => s.def === "@matomezu/control-center:screen")?.id ?? ""
  expect(m.actions.command(center, "@matomezu/base:tool-picker")).toBe(false)
  expect(m.actions.command(center, "@matomezu/base:tool-next")).toBe(false)
})
