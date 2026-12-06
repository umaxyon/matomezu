// store の窓とステージの操作（知らせ・ずらす量・分割・右クリックのメニュー・右プレスメニュー・トースト）と、インスタンスだけが持つ receive
import { expect, test } from "bun:test"
import type { CommandId } from "../../web/src/core/catalog"
import { shownPageId } from "../../web/src/core/stage"
import { screenOf, screenOfStage } from "../../web/src/core/window"
import { currentStage } from "../../web/src/core/workspace"
import { isShown } from "../../web/src/store/commands"
import { NO_STAGE } from "../../web/src/store/dialogs"
import { pluginKit } from "../../web/src/store/kit"
import { definePlugin } from "../../web/src/store/plugin"
import { newStore, sizedStore } from "../support"

test("変わらない操作では知らせない", () => {
  const { state, actions } = newStore()
  let calls = 0
  const off = state.subscribe(() => calls++)
  actions.focusStage("s1")
  actions.unsplit("s1")
  off()
  expect(calls).toBe(0)
})

test("store が持つずらす量は、表示領域の大きさで範囲に収めた値", () => {
  const { state, actions } = newStore()
  actions.resizeStage("s1", { w: 400, h: 300 })
  actions.panStageBy("s1", 500, 500)
  expect(screenOf(state.getState().window).stages[0]!.pan).toEqual({ x: 0, y: 0 })
})

test("閉じたステージへの分割と分割の取りやめは、ほかのステージにかけない", () => {
  const { state, actions } = newStore()
  actions.split("s1")
  actions.closeStage("s2")
  actions.split("s1")
  const before = screenOf(state.getState().window)
  actions.unsplit("s2")
  actions.split("s2")
  expect(screenOf(state.getState().window)).toBe(before)
  expect(before.stages.map(s => s.id)).toEqual(["s1", "s3"])
})

test("右クリックのメニューは 1 つだけ出し、開いたステージが無くなれば閉じる。無いステージでは開かない。ステージを持たないスクリーンでも開く", () => {
  const { state, actions } = newStore()
  actions.split("s1")
  actions.openContextMenu("s1", "@matomezu/paper:paper-context", {}, { x: 10, y: 20 })
  actions.openContextMenu("s2", "@matomezu/paper:paper-context", {}, { x: 30, y: 40 })
  expect(state.getState().contextMenu).toEqual({
    id: "@matomezu/paper:paper-context",
    stage: "s2",
    screen: screenOfStage(state.getState().window, "s2")?.id as string,
    target: {},
    at: { x: 30, y: 40 },
    opens: "down",
  })
  actions.closeStage("s2")
  expect(state.getState().contextMenu).toBeNull()
  actions.openContextMenu("s9", "@matomezu/paper:paper-context", {}, { x: 0, y: 0 })
  expect(state.getState().contextMenu).toBeNull()
  actions.openContextMenu("s1", "@matomezu/paper:paper-context", {}, { x: 0, y: 0 })
  actions.closeContextMenu()
  expect(state.getState().contextMenu).toBeNull()
  // ステージを持たないスクリーン（コントロールセンター）から開くと、ステージは NO_STAGE で、スクリーンを持つ。Escape はそのスクリーンから閉じる
  const center = state.getState().window.screens.find(s => s.stages === undefined)?.id as string
  actions.makeScreenCurrent(center)
  actions.openContextMenu(center, "@matomezu/paper:paper-context", {}, { x: 0, y: 0 })
  expect(state.getState().contextMenu).toMatchObject({ stage: NO_STAGE, screen: center })
  expect(actions.pressKey("Escape")).toBe(true)
  expect(state.getState().contextMenu).toBeNull()
})

test("右クリックのメニューと右プレスメニューは同時に開かない。Escape と Space は、開いている方を閉じる", () => {
  const { state, actions } = sizedStore()
  const picking = () => state.getState().picker
  actions.openPicker("s1", null)
  expect(picking()).not.toBeNull()
  actions.openContextMenu("s1", "@matomezu/paper:paper-context", {}, { x: 10, y: 20 })
  expect(state.getState().contextMenu).not.toBeNull()
  expect(picking()).toBeNull()
  actions.openPicker("s1", null)
  expect(picking()).not.toBeNull()
  expect(state.getState().contextMenu).toBeNull()
  // 右プレスメニューが開いている間は、範囲 picker の tool-picker-close が受ける
  expect(actions.pressKey("Escape")).toBe(true)
  expect(picking()).toBeNull()
  actions.openPicker("s1", null)
  expect(actions.pressKey("Space")).toBe(true)
  expect(picking()).toBeNull()
  // 右クリックのメニューが開いている間は、範囲 menu の menu-close が受ける
  actions.openContextMenu("s1", "@matomezu/paper:paper-context", {}, { x: 10, y: 20 })
  expect(actions.pressKey("Space")).toBe(true)
  expect(state.getState().contextMenu).toBeNull()
  // どちらも開いていなければ、どちらのコマンドも使えない
  expect(actions.command("s1", "@matomezu/base:menu-close")).toBe(false)
  expect(actions.command("s1", "@matomezu/base:tool-picker-close")).toBe(false)
})

test("ステージを持たないスクリーンで開いたメニューには、スクリーンから呼ぶコマンドの行だけ出る（ステージで呼ぶコマンドの行は出ない）", () => {
  const store = newStore()
  const { state, actions } = store
  const center = state.getState().window.screens.find(s => s.stages === undefined)?.id as string
  actions.makeScreenCurrent(center)
  actions.openContextMenu(center, "@matomezu/base:library-entry-context", { entry: "b1" }, { x: 0, y: 0 })
  const shown = (id: string) => isShown(store, state.getState(), center, id as CommandId, { entry: "b1" })
  expect(shown("@matomezu/base:library-entry-rename")).toBe(true)
  expect(shown("@matomezu/base:library-entry-open")).toBe(true)
  expect(shown("@matomezu/base:library-book-new")).toBe(false) // ブックの中には作らない
  expect(shown("@matomezu/base:page-delete")).toBe(false)
  expect(shown("@matomezu/paper:paper-paste")).toBe(false)
  // ステージでは、ステージで呼ぶコマンドは出る（比べる相手）
  expect(isShown(store, state.getState(), "s1", "@matomezu/paper:paper-paste" as CommandId)).toBe(true)
})

test("ホストとの同期（receive）はインスタンスにあり、プラグインに渡す actions には無い（アクションを通さずに世界を入れ替えられないように）", () => {
  const instance = newStore()
  expect("receive" in instance.actions).toBe(false)
  expect(typeof instance.receive).toBe("function")
})

test("トーストは出した順に積み、id で消す（もう無い id なら何もしない）", () => {
  const { state, actions } = newStore()
  const a = actions.showToast({ kind: "warn", message: "@matomezu/flowchart:Does not fit on the paper" })
  const b = actions.showToast({ kind: "info", message: "@matomezu/flowchart:Auto align" })
  expect(a).not.toBe(b)
  expect(state.getState().toasts.map(t => t.id)).toEqual([a, b])
  actions.dismissToast(a)
  actions.dismissToast(a)
  expect(state.getState().toasts.map(t => t.id)).toEqual([b])
  // マーキーは info と success だけ（型で止める）
  actions.showToast({ kind: "info", form: "marquee", message: "@matomezu/flowchart:Auto align" })
  // @ts-expect-error 断りの知らせはマーキーにできない
  actions.showToast({ kind: "warn", form: "marquee", message: "@matomezu/flowchart:Auto align" })
})

test("右プレスメニューは窓に 1 つ。右プレスボタンが無ければ、開いたステージのページが替わる・印刷プレビューにする・道具の組の無い所では閉じる・開かない", () => {
  const store = sizedStore()
  const { state, actions } = store
  actions.openPicker("s1", { x: 10, y: 20 })
  expect(state.getState().picker).toMatchObject({ stage: "s1", at: { x: 10, y: 20 } })
  // 開いたステージが別のブックを開く
  actions.openBook("s1", "b2")
  expect(shownPageId(currentStage(screenOf(state.getState().window)).opened)).toBe("b2-p1")
  expect(state.getState().picker).toBeNull()
  actions.openPicker("s1", null)
  actions.openPrintPreview("s1")
  expect(state.getState().picker).toBeNull()
  actions.openPicker("s1", null)
  expect(state.getState().picker).toBeNull()
  // 道具を使わない所では開かない（コントロールセンターは、書庫を出している間は道具を使わない）
  const center = state.getState().window.screens.find(s => s.stages === undefined)?.id as string
  store.setPluginState("@matomezu/control-center:content-area", center, "@matomezu/control-center:library-area")
  actions.openPicker(center, null)
  expect(state.getState().picker).toBeNull()
})

const MAILBOX_GO = "@matomezu/control-center:mailbox-area-go"
const PICKER_OPEN_COMMAND = "@matomezu/base:tool-picker" as CommandId
const CONTENT_AREA = "@matomezu/control-center:content-area"

test("道具の組の無い所でも、右プレスボタンのどれかが出ていれば右プレスメニューを開け、開くコマンドも出す。見せていた物が替わる・並びが空になると閉じる", () => {
  const store = sizedStore()
  const { state, actions } = store
  const center = state.getState().window.screens.find(s => s.stages === undefined)?.id as string
  store.setPluginState(CONTENT_AREA, center, "@matomezu/control-center:library-area")
  expect(isShown(store as never, state.getState(), center, PICKER_OPEN_COMMAND)).toBe(false)
  store.setPickerMenu([MAILBOX_GO as CommandId])
  // 書庫の画面（道具を使わない）でも開ける
  expect(isShown(store as never, state.getState(), center, PICKER_OPEN_COMMAND)).toBe(true)
  actions.openPicker(center, null)
  expect(state.getState().picker).toMatchObject({ stage: NO_STAGE, screen: center })
  // 郵便の画面へ替えても、道具を使わないままなので開いたまま。プロジェクトの画面（道具を使う）へ替えると閉じる
  store.setPluginState(CONTENT_AREA, center, "@matomezu/control-center:mailbox-area")
  expect(state.getState().picker).not.toBeNull()
  store.setPluginState(CONTENT_AREA, center, "@matomezu/control-center:projects-area")
  expect(state.getState().picker).toBeNull()
  // 印刷プレビューのステージでも、右プレスボタンだけで開ける。並びが空になると閉じる
  actions.openPrintPreview("s1")
  actions.openPicker("s1", null)
  expect(state.getState().picker).toMatchObject({ stage: "s1" })
  store.setPickerMenu([])
  expect(state.getState().picker).toBeNull()
})

test("右プレスボタンに、右プレスメニューを開くコマンド自身を並べても、開けるかを求め続けない（それだけなら開けない）", () => {
  const store = sizedStore()
  const { state } = store
  const center = state.getState().window.screens.find(s => s.stages === undefined)?.id as string
  store.setPluginState(CONTENT_AREA, center, "@matomezu/control-center:library-area")
  store.setPickerMenu([PICKER_OPEN_COMMAND])
  expect(isShown(store as never, state.getState(), center, PICKER_OPEN_COMMAND)).toBe(false)
  // ほかのボタンと並べれば、内側の問いが外側の答えを消さない
  store.setPickerMenu([PICKER_OPEN_COMMAND, MAILBOX_GO as CommandId])
  expect(isShown(store as never, state.getState(), center, PICKER_OPEN_COMMAND)).toBe(true)
})

test("右プレスボタンが出ていても、開いたステージのページが替わる・印刷プレビューにすると閉じる", () => {
  const store = sizedStore()
  const { state, actions } = store
  store.setPickerMenu([MAILBOX_GO as CommandId])
  actions.openPicker("s1", null)
  actions.openBook("s1", "b2")
  expect(state.getState().picker).toBeNull()
  actions.openPicker("s1", null)
  expect(state.getState().picker).not.toBeNull()
  actions.openPrintPreview("s1")
  expect(state.getState().picker).toBeNull()
})

const probe = pluginKit("probe", { Probe: { en: "Probe" } })

test("右プレスボタンの when が窓とプラグイン状態のほかを読んでも、出なくなれば閉じる（ボタンが 1 つも無い右プレスメニューを残さない）", () => {
  const store = sizedStore()
  const { state, actions } = store
  const first = state.getState().settings
  const go = probe.defineScreenCommand({ id: "go", title: "Probe", run: () => {}, when: ctx => ctx.settings === first })
  store.use([definePlugin(probe.plugin({ commands: [go] }))])
  const center = state.getState().window.screens.find(s => s.stages === undefined)?.id as string
  store.setPluginState(CONTENT_AREA, center, "@matomezu/control-center:library-area")
  store.setPickerMenu([go.id as CommandId])
  actions.openPicker(center, null)
  expect(state.getState().picker).not.toBeNull()
  const now = state.getState()
  store.receive(
    {
      pages: Object.values(now.pages),
      folders: Object.values(now.folders),
      settings: { "@matomezu/base:tool-picker-hold": 500 },
    },
    [],
  )
  expect(state.getState().settings).not.toBe(first)
  expect(state.getState().picker).toBeNull()
})

test("右プレスボタンだけで開いた右プレスメニューも、開いたスクリーンを閉じると閉じる（カレントスクリーンのボタンで開いたままにしない）", () => {
  const store = sizedStore()
  const { state, actions } = store
  store.setPickerMenu([MAILBOX_GO as CommandId])
  actions.command("s1", "@matomezu/base:library-open")
  const library = state.getState().window.screens.find(s => s.def === "@matomezu/base:library-screen")?.id as string
  actions.openPicker(library, null)
  expect(state.getState().picker).toMatchObject({ stage: NO_STAGE, screen: library })
  actions.command(library, "@matomezu/base:library-screen-close")
  expect(state.getState().window.screens.some(s => s.id === library)).toBe(false)
  expect(state.getState().picker).toBeNull()
})
