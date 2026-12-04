// 鳥から戻る（base の tool-switch/bird-back.ts）: 道具を替えるコマンドが鳥にする前の道具を覚え、ステージの Escape（stage-cancel）・スクリーンの Escape（screen-cancel）と bird-back がその道具に戻す
import { expect, test } from "bun:test"
import { z } from "zod"
import { USER, VISITOR } from "../../../web/src/core/actor"
import { defineMessages } from "../../../web/src/core/i18n/messages"
import { NO_PLACING } from "../../../web/src/core/stage"
import { screenOf, stageToolOf } from "../../../web/src/core/window"
import { currentStage } from "../../../web/src/core/workspace"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { BIRD_BACK, TOOL_BEFORE_BIRD } from "../../../web/src/plugins/base/tool-switch"
import { STAGE_CANCEL } from "../../../web/src/plugins/base/toolbox"
import { pluginKit } from "../../../web/src/store/kit"
import { createMatomezuInstance } from "../../../web/src/store/store"
import { joinedWorkroom, newStore } from "../../support"

const SELECT = "@matomezu/base:select"
const HAND = "@matomezu/base:hand"
const BIRD = "@matomezu/base:bird"
const SET = "k:three"

// 選択・手のひら・鳥の組を、いつも使うスクリーンを開いた窓（参加中の AI がいる）
function withThreeTools() {
  const kit = pluginKit("k", defineMessages({ Shelf: { en: "Shelf", ja: "たな" } }))
  const set = kit.defineToolSet({ id: "three", tools: [SELECT, HAND, BIRD] })
  const screen = kit.defineScreen({
    id: "shelf-screen",
    title: "Shelf",
    aiDescription: "A shelf.",
    props: z.strictObject({}),
    tools: set.id as never,
  })
  const m = createMatomezuInstance({
    plugins: BUILTIN,
    added: [kit.plugin({ toolSets: [set], screens: [screen] })],
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
  })
  m.actions.openScreen("k:shelf-screen" as never, {} as never)
  const at = m.state.getState().window.screens.find(s => s.def === "k:shelf-screen")?.id ?? ""
  joinedWorkroom(m)
  const tool = () => m.state.getState().window.screens.find(s => s.id === at)?.tools?.[SET]
  return { m, at, tool }
}

test("ステージの Escape: 置こうとしていれば置くのをやめるのが先、そうでなく鳥なら、鳥にする前の道具に戻す", () => {
  const store = newStore()
  joinedWorkroom(store)
  const tool = () => stageToolOf(store.catalog.core, store.state.getState().window, "s1", store.state.getState(), USER)
  store.actions.command("s1", "@matomezu/base:tool-set", BIRD)
  expect(tool()).toBe(BIRD)
  store.actions.togglePlacing("s1", "@matomezu/paper:rect" as never)
  expect(store.actions.pressKey("Escape")).toBe(true)
  expect(currentStage(screenOf(store.state.getState().window)).placing).toBe(NO_PLACING)
  // 置こうとすると置く道具になる。そこから手のひら、鳥にして Escape なら、手のひらに戻る
  store.actions.command("s1", "@matomezu/base:tool-set", HAND)
  store.actions.command("s1", "@matomezu/base:tool-set", BIRD)
  expect(store.actions.pressKey("Escape")).toBe(true)
  expect(tool()).toBe(HAND)
  // 鳥でなければ受けない
  expect(store.actions.command("s1", STAGE_CANCEL.id)).toBe(false)
})

test("鳥にする前の道具を、tool-next で鳥になったときも覚える。覚えた道具が組に無ければ、鳥の次の使える道具に戻る", () => {
  const { m, at, tool } = withThreeTools()
  m.actions.command(at, "@matomezu/base:tool-set", HAND)
  m.actions.command(at, "@matomezu/base:tool-next")
  expect(tool()).toBe(BIRD)
  expect(m.actions.command(at, BIRD_BACK.id)).toBe(true)
  expect(tool()).toBe(HAND)
  expect(m.actions.command(at, BIRD_BACK.id)).toBe(false)
  // 覚えた道具が組に無い（組の道具が変わった）なら、鳥の次（選択）
  m.actions.command(at, "@matomezu/base:tool-set", BIRD)
  m.setPluginState(TOOL_BEFORE_BIRD.id, at, { [SET]: "@matomezu/tree:edit" })
  m.actions.command(at, BIRD_BACK.id)
  expect(tool()).toBe(SELECT)
})

test("スクリーンの Escape: 鳥なら鳥にする前の道具に戻るのが先。鳥でなく分けてもいなければ受けない", () => {
  const { m, at, tool } = withThreeTools()
  m.actions.command(at, "@matomezu/base:tool-set", HAND)
  m.actions.command(at, "@matomezu/base:tool-set", BIRD)
  const before = m.state.getState().backRequests
  expect(m.actions.pressKey("Escape")).toBe(true)
  expect(tool()).toBe(HAND)
  expect(m.state.getState().backRequests).toBe(before)
  expect(m.actions.command(at, "@matomezu/base:screen-cancel")).toBe(false)
})

test("ビジターの窓では置こうとしない（stage-cancel も受けない）", () => {
  const store = newStore({ actor: VISITOR })
  store.actions.togglePlacing("s1", "@matomezu/paper:rect" as never)
  expect(currentStage(screenOf(store.state.getState().window)).placing).toBe(NO_PLACING)
  expect(store.actions.command("s1", STAGE_CANCEL.id)).toBe(false)
})
