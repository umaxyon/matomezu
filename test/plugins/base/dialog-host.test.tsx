// ダイアログの置き場（dialog-host）: 開いた場所に向けて中身を描く
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { NO_STATE } from "../../../web/src/core/def/plugin-state"
import { defineMessages } from "../../../web/src/core/i18n/messages"
import { currentScreen, screenOfStage, stageIn } from "../../../web/src/core/window"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { Dialog } from "../../../web/src/plugins/base/dialog-host/Dialog"
import { DialogHost } from "../../../web/src/plugins/base/dialog-host/DialogHost"
import { Form } from "../../../web/src/plugins/base/dialog-host/FormParts"
import { NOTE_STAND, NOTE_TEXT_KEY_SCOPE } from "../../../web/src/plugins/base/note"
import { NEW_NOTE } from "../../../web/src/plugins/base/note/ids"
import type { ShownContext } from "../../../web/src/plugins/base/utils/shown"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { pluginKit } from "../../../web/src/store/kit"
import { definePlugin } from "../../../web/src/store/plugin"
import { DialogViewScope } from "../../../web/src/ui/dialog-view-scope"
import { KeyListener } from "../../../web/src/ui/keys"
import { definePluginUi } from "../../../web/src/ui/plugin"
import { usePluginState, useSetPluginState } from "../../../web/src/ui/plugin-state-hooks"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { SAMPLE_BOOKS } from "../../sample-books"
import { dialogDef, showFirstBook } from "../../support"

afterEach(cleanup)

// スクリーンの範囲のプラグイン状態を、ダイアログの中から読み書きするテストのプラグイン
const kit = pluginKit("probe", defineMessages({}))
const PICKED = kit.definePluginStateOf<string>()({ id: "picked", scope: "screen" })
const SHOW = dialogDef({ id: "probe:show", title: "@matomezu/base:Settings" })
function ShowDialog() {
  const picked = usePluginState(kit, PICKED)
  const set = useSetPluginState(kit, PICKED)
  return (
    <button type="button" onClick={() => set("b")}>
      picked {picked === NO_STATE ? "none" : picked}
    </button>
  )
}
// 鳥レンジ表示対象の文脈を受け取ったら覚えるダイアログ（受けた文脈と同じ、開いたステージの物を鳥レンジ表示対象に返す）
let shownCtx: ShownContext | undefined
const SHOWN = dialogDef({
  id: "probe:shown",
  title: "@matomezu/base:Settings",
  content: (_a: undefined, ctx: ShownContext) => {
    shownCtx = ctx
    return ctx.stage
  },
})
function ShownDialog() {
  return (
    <Dialog title="見せる物" onClose={() => {}}>
      <span>中身</span>
    </Dialog>
  )
}
const probe = definePluginUi(definePlugin(kit.plugin({ pluginStates: [PICKED], dialogs: [SHOW, SHOWN] })), {
  dialogViews: { "probe:show": ShowDialog, "probe:shown": ShownDialog },
})

test("ステージを持たずにスクリーンから開いたダイアログは、そのスクリーンに向き、スクリーンの範囲のプラグイン状態を読み書きする", () => {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    added: [probe],
    partial: true,
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
  })
  render(
    <MatomezuProvider instance={instance} layout={DEFAULT_LAYOUT}>
      <DialogHost />
    </MatomezuProvider>,
  )
  const opener = instance.state.getState().window.screens[0]!.id
  act(() => instance.actions.openDialog(opener, "probe:show" as never, undefined as never))
  expect(instance.state.getState().dialog).toMatchObject({ stage: "none", screen: opener })
  fireEvent.click(screen.getByRole("button", { name: "picked none" }))
  expect(instance.state.getState().pluginValues.screens[opener]).toEqual({ "probe:picked": "b" })
  expect(screen.getByRole("button", { name: "picked b" })).toBeTruthy()
})

test("ダイアログに結んだビューの外で Dialog を描くと E137 で止める", () => {
  const instance = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI })
  const quiet = console.error
  console.error = () => {}
  try {
    expect(() =>
      render(
        <MatomezuProvider instance={instance} layout={DEFAULT_LAYOUT}>
          <Dialog title="終局" onClose={() => {}}>
            <span>盤</span>
          </Dialog>
        </MatomezuProvider>,
      ),
    ).toThrow("E137")
  } finally {
    console.error = quiet
  }
})

test("headless の Dialog は見出しの行を描かず、title はダイアログの読み上げの名前になる", () => {
  const instance = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI })
  const draw = (headless: boolean) =>
    render(
      <MatomezuProvider instance={instance} layout={DEFAULT_LAYOUT}>
        <DialogViewScope>
          <Dialog title="終局" headless={headless} onClose={() => {}}>
            <span>盤</span>
          </Dialog>
        </DialogViewScope>
      </MatomezuProvider>,
    )
  draw(true)
  expect(screen.getByRole("dialog", { name: "終局", hidden: true })).toBeTruthy()
  expect(screen.queryByRole("heading", { hidden: true })).toBeNull()
  cleanup()
  draw(false)
  expect(screen.getByRole("heading", { name: "終局", hidden: true })).toBeTruthy()
})

test("ステージから開いたダイアログは、そのステージを並べているスクリーンの範囲のプラグイン状態を読み書きする", () => {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    added: [probe],
    partial: true,
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
  })
  render(
    <MatomezuProvider instance={instance} layout={DEFAULT_LAYOUT}>
      <DialogHost />
    </MatomezuProvider>,
  )
  act(() => showFirstBook(instance))
  const holder = screenOfStage(instance.state.getState().window, "s1")!.id
  act(() => instance.actions.openDialog("s1", "probe:show" as never, undefined as never))
  expect(instance.state.getState().dialog).toMatchObject({ stage: "s1", screen: holder })
  fireEvent.click(screen.getByRole("button", { name: "picked none" }))
  expect(instance.state.getState().pluginValues.screens[holder]).toEqual({ "probe:picked": "b" })
  expect(screen.getByRole("button", { name: "picked b" })).toBeTruthy()
})

test("ダイアログの content は、書庫の表と、開いたステージが開いているブックを文脈に受ける", () => {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    added: [probe],
    controlCenter: BUILTIN_CONTROL_CENTER,
    partial: true,
    lang: "ja",
    books: SAMPLE_BOOKS,
  })
  render(
    <MatomezuProvider instance={instance} layout={DEFAULT_LAYOUT}>
      <DialogHost />
    </MatomezuProvider>,
  )
  act(() => showFirstBook(instance))
  shownCtx = undefined
  act(() => instance.actions.openDialog("s1", "probe:shown" as never, undefined as never))
  const state = instance.state.getState()
  const got = shownCtx as ShownContext | undefined
  expect(got?.folders).toBe(state.folders)
  const opened = stageIn(state.window, "s1")!.opened
  expect(opened).not.toBe("none")
  expect(got?.stage).toEqual({ kind: "book", id: (opened as { outermost: { id: string } }).outermost.id })
})

// 文を書くダイアログ（決めた回数を数える）
let submits = 0
const WRITE = dialogDef({ id: "probe:write", title: "@matomezu/base:Settings" })
function WriteDialog() {
  return (
    <Dialog title="文を書く" onClose={() => {}}>
      <Form ready onSubmit={() => submits++}>
        <textarea aria-label="文" />
        <textarea aria-label="伝言" data-key-scope={NOTE_TEXT_KEY_SCOPE.id} />
      </Form>
    </Dialog>
  )
}

test("ダイアログの複数行のテキストFormでは、Mod+Enter で決まり、Enter では決まらない。伝言を書いている間の Mod+Enter は、伝言を送れなくてもダイアログを決めない", () => {
  submits = 0
  const writes = definePluginUi(definePlugin(kit.plugin({ dialogs: [WRITE] })), {
    dialogViews: { "probe:write": WriteDialog },
  })
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    plugins: [...BUILTIN_UI, writes],
    partial: true,
  })
  showFirstBook(store)
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <KeyListener />
      <DialogHost />
    </MatomezuProvider>,
  )
  const screenId = currentScreen(store.state.getState().window).id
  act(() => store.actions.openDialog(screenId, "probe:write" as never, undefined as never))
  const press = (label: string, ctrlKey: boolean) =>
    act(() => {
      fireEvent.keyDown(screen.getByLabelText(label), { key: "Enter", ctrlKey })
    })
  press("文", false)
  expect(submits).toBe(0)
  press("文", true)
  expect(submits).toBe(1)
  // 文が空で送れない伝言のスタンド
  act(() => {
    store.setPluginState(NOTE_STAND.id, screenId, {
      on: { screen: { view: "@matomezu/base:book-screen" } },
      note: NEW_NOTE,
      anchors: {},
      texts: {},
      workroom: "",
      text: "",
      removeOnRead: true,
    })
  })
  press("伝言", true)
  expect(submits).toBe(1)
  // スタンドを開いている間は、ダイアログの文の中でも決めない
  press("文", true)
  expect(submits).toBe(1)
})
