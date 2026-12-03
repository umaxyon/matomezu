// ステージを並べないスクリーンの道具: 定義が道具の組を名指せば、道具の 4 つのコマンドをそのスクリーンからも呼べ、Space で道具のアイコンを開き、Escape で閉じる。
// 定義の toolsOn が答えるレコードで、鳥（伝言・マーク）を使えるかを問う（行うときと同じに、そのレコードのアノテーションとして）
import { expect, test } from "bun:test"
import { z } from "zod"
import { type Actor, USER, VISITOR } from "../../web/src/core/actor"
import { defineMessages } from "../../web/src/core/i18n/messages"
import { NO_RECORD } from "../../web/src/core/records"
import { NO_PLACING } from "../../web/src/core/stage"
import { screenOf, stageToolOf } from "../../web/src/core/window"
import { currentStage } from "../../web/src/core/workspace"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { NO_STAGE } from "../../web/src/store/dialogs"
import { pluginKit } from "../../web/src/store/kit"
import { createMatomezuInstance } from "../../web/src/store/store"
import { joinedWorkroom, newStore } from "../support"

const SET = "@matomezu/base:select-bird"
const SELECT = "@matomezu/base:select"
const BIRD = "@matomezu/base:bird"
const PROJECT = "@matomezu/taskboard:project"

type Perform = (id: string, args: unknown, on?: { record: string }) => { ok: boolean; result: Record<string, string> }

// 見せているプロジェクト（プラグイン状態 shown。空なら見せていない）で道具を問うスクリーンを開いた窓
function withToolScreen(actor: Actor = USER) {
  const kit = pluginKit("k", defineMessages({ Shelf: { en: "Shelf", ja: "たな" } }))
  const shown = kit.definePluginStateOf<string>()({ id: "shown", scope: "screen" })
  const screen = kit.defineScreen({
    id: "shelf-screen",
    title: "Shelf",
    aiDescription: "A shelf.",
    props: z.strictObject({}),
    tools: SET,
    shownToVisitors: true,
    toolsOn: read => {
      const id = read(shown)
      return typeof id === "string" && id !== "" ? { kind: PROJECT, id } : NO_RECORD
    },
  })
  const m = createMatomezuInstance({
    plugins: BUILTIN,
    added: [kit.plugin({ pluginStates: [shown], screens: [screen] })],
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    actor,
  })
  m.actions.openScreen("k:shelf-screen" as never, {} as never)
  const at = m.state.getState().window.screens.find(s => s.def === "k:shelf-screen")?.id ?? ""
  m.actions.makeScreenCurrent(at)
  const show = (project: string) => m.setPluginState(shown.id, at, project)
  const perform = m.actions.perform as unknown as Perform
  const tools = () => m.state.getState().window.screens.find(s => s.id === at)?.tools
  return { m, at, show, perform, tools }
}

// 利用者の窓で、プロジェクトを 1 つ作って見せたスクリーン
function showing() {
  const t = withToolScreen()
  const project = t.perform("@matomezu/taskboard:project-add", { name: "P", prefix: "P-" }).result.project as string
  t.show(project)
  return { ...t, project }
}

test("道具を問うレコードを見せていなければ、道具を使わない（コマンドも Space も効かない）", () => {
  const { m, at } = withToolScreen()
  expect(m.actions.command(at, "@matomezu/base:tool-picker")).toBe(false)
  expect(m.actions.pressKey("Space")).toBe(false)
  expect(m.state.getState().picker).toBeNull()
})

test("Space で道具のアイコンを開き、Escape・Space で閉じる。見せているレコードが替わる・無くなると閉じる", () => {
  const { m, at, show, perform, project } = showing()
  expect(m.actions.pressKey("Space")).toBe(true)
  expect(m.state.getState().picker).toMatchObject({ stage: NO_STAGE, screen: at })
  expect(m.actions.pressKey("Escape")).toBe(true)
  expect(m.state.getState().picker).toBeNull()
  m.actions.pressKey("Space")
  expect(m.actions.pressKey("Space")).toBe(true)
  expect(m.state.getState().picker).toBeNull()
  const other = perform("@matomezu/taskboard:project-add", { name: "Q", prefix: "Q-" }).result.project as string
  m.actions.pressKey("Space")
  show(other)
  expect(m.state.getState().picker).toBeNull()
  m.actions.pressKey("Space")
  show("")
  expect(m.state.getState().picker).toBeNull()
  show(project)
  expect(m.state.getState().picker).toBeNull()
})

test("道具を替えるコマンドは、呼ばれたスクリーンの道具を替える。組に無い道具には替えず、組の無いスクリーンには出さない", () => {
  const { m, at, tools } = showing()
  expect(m.actions.command(at, "@matomezu/base:tool-set", SELECT)).toBe(true)
  expect(tools()).toEqual({ [SET]: SELECT })
  m.actions.command(at, "@matomezu/base:tool-set", "@matomezu/tree:edit" as never)
  expect(tools()).toEqual({ [SET]: SELECT })
  const center = m.state.getState().window.screens.find(s => s.def === "@matomezu/control-center:screen")?.id ?? ""
  expect(m.actions.command(center, "@matomezu/base:tool-picker")).toBe(false)
  expect(m.actions.command(center, "@matomezu/base:tool-next")).toBe(false)
})

test("鳥は、見せているレコードに伝言を付けられるときだけ使える: 参加中の AI がいなければ使えず、いれば使える。閉じたプロジェクトでも使える", () => {
  const { m, at, perform, project, tools } = showing()
  m.actions.command(at, "@matomezu/base:tool-set", BIRD)
  expect(tools()?.[SET]).toBeUndefined()
  // 次の使える道具が無ければ、今の道具のまま
  expect(m.actions.command(at, "@matomezu/base:tool-next")).toBe(true)
  expect(tools()?.[SET] ?? SELECT).toBe(SELECT)
  const room = joinedWorkroom(m)
  m.actions.command(at, "@matomezu/base:tool-set", BIRD)
  expect(tools()?.[SET]).toBe(BIRD)
  // 行うときも同じ答え: 見せているプロジェクトのレーンに伝言を付けられる
  const held = m.state.getState().records[PROJECT]?.[project] as { lanes: { kind: string; id?: string }[] } | undefined
  const lane = held?.lanes.find(l => l.kind === "lane")?.id ?? ""
  const note = { workroom: room, anchors: [lane], text: "見て" }
  const on = { record: project, subject: PROJECT } as never
  expect(perform("@matomezu/base:note-add", note, on).ok).toBe(true)
  expect(perform("@matomezu/taskboard:project-close", {}, { record: project }).ok).toBe(true)
  m.actions.command(at, "@matomezu/base:tool-set", SELECT)
  m.actions.command(at, "@matomezu/base:tool-set", BIRD)
  expect(tools()?.[SET]).toBe(BIRD)
})

test("ビジターの窓では、鳥を使えない", () => {
  const { m, at, tools } = withToolScreen(VISITOR)
  m.setPluginState("k:shown", at, "p1")
  expect(m.actions.command(at, "@matomezu/base:tool-picker")).toBe(true)
  m.actions.command(at, "@matomezu/base:tool-set", BIRD)
  expect(tools()?.[SET]).not.toBe(BIRD)
})

test("ステージの Escape: 置こうとしていれば置くのをやめるのが先、そうでなく鳥なら、鳥にする前の道具に戻す", () => {
  const store = newStore()
  joinedWorkroom(store)
  const tool = () => stageToolOf(store.catalog.core, store.state.getState().window, "s1", store.state.getState(), USER)
  const HAND = "@matomezu/base:hand"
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
  // 鳥でなければ、Escape は効かない（ステージの範囲で受けない）
  expect(store.actions.command("s1", "@matomezu/base:stage-cancel")).toBe(false)
})

test("スクリーンで鳥から戻る（覚えていなければ組の次の使える道具）", () => {
  const { m, at, tools } = showing()
  joinedWorkroom(m)
  m.actions.command(at, "@matomezu/base:tool-set", BIRD)
  expect(m.actions.command(at, "@matomezu/base:bird-back")).toBe(true)
  expect(tools()?.[SET]).toBe(SELECT)
  expect(m.actions.command(at, "@matomezu/base:bird-back")).toBe(false)
})
