// 入力補助パネル（base/text の assist.tsx・TextField.tsx・text-target.tsx・focus.ts）: 焦点がある間の右の端のボタンと、範囲 text のキー（補助を足すプラグインが textAssistCommand で作ったコマンド）で補助を開き、
// パネルから挿した字は書く所に入る。補助へ焦点が移っても呼ぶ側の onBlur は呼ばず、補助から外へ焦点が移ったら呼ぶ。: の入力サジェストは ↓・Enter で選び、前の字を置き換える

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { useState, useSyncExternalStore } from "react"
import { defineMessages } from "../../../web/src/core/i18n/messages"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { textAssistCommand } from "../../../web/src/plugins/base"
import { focusedTextTarget, NO_TEXT_TARGET } from "../../../web/src/plugins/base/text/focus"
import { widenedBy } from "../../../web/src/plugins/base/text/text-target"
import {
  defineTextAssist,
  defineTextSuggester,
  NO_SUGGESTIONS,
  RichBody,
  RichInput,
  type TextAssistPanelProps,
  TextField,
} from "../../../web/src/plugins/base/ui"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { pluginKit } from "../../../web/src/store/kit"
import { KeyListener } from "../../../web/src/ui/keys"
import { definePluginUi } from "../../../web/src/ui/plugin"
import { MatomezuProvider } from "../../../web/src/ui/store-context"

afterEach(cleanup)

test("置き換える範囲は、前の字が replaces で終わるときだけ前へ広げる", () => {
  expect(widenedBy({ start: 5, end: 5 }, "abc:sm", ":sm")).toEqual({ start: 2, end: 5 })
  expect(widenedBy({ start: 5, end: 7 }, "abc:sm", ":sm")).toEqual({ start: 2, end: 7 })
  expect(widenedBy({ start: 5, end: 5 }, "abc:sx", ":sm")).toEqual({ start: 5, end: 5 })
  expect(widenedBy({ start: 5, end: 5 }, "abc:sm", undefined)).toEqual({ start: 5, end: 5 })
})

const kit = pluginKit("t", defineMessages({ Smile: { en: "Smile", ja: "笑顔" } }))
const ASSIST = "t:smile"

function SmilePanel({ target, close }: TextAssistPanelProps) {
  return (
    <div>
      <input aria-label="探す" />
      <button
        type="button"
        onClick={() => {
          target.insert("😀")
          close()
        }}
      >
        笑顔を挿す
      </button>
    </div>
  )
}

// 補助を足すプラグインは、textAssistCommand で自分のコマンドを作り、そこにキーを結ぶ（追加プラグインとして足すので、ほかのコマンドには結べない）
const SMILE_OPEN = kit.defineScreenCommand({ id: "smile-open", title: "Smile", ...textAssistCommand(ASSIST) })
const plugin = kit.plugin({
  commands: [SMILE_OPEN],
  keys: [kit.defineKey({ id: "smile", key: "Alt+;", command: SMILE_OPEN.id as never, scope: "text" })],
})
const ui = definePluginUi(plugin, {
  widgets: [
    defineTextAssist({ id: ASSIST, title: "t:Smile" as never, Icon: () => "😀", Panel: SmilePanel }),
    defineTextSuggester({
      id: "t:colon",
      useSuggest: () => before => {
        const m = /:[a-z]{2,}$/.exec(before)
        return m
          ? {
              replaces: m[0],
              items: [
                { id: "a", text: "😺", label: ":smiley_cat:" },
                { id: "b", text: "😄", label: ":smile:" },
              ],
              chosen: item => chosen.push(item.id),
            }
          : NO_SUGGESTIONS
      },
    }),
    // 答えが遅れて届く入力サジェスト（= と英字 2 字。届くまで何も出さない）
    defineTextSuggester({
      id: "t:late",
      useSuggest: () => {
        const ready = useSyncExternalStore(
          l => {
            late.listeners.add(l)
            return () => late.listeners.delete(l)
          },
          () => late.ready,
        )
        return before => {
          const m = /=[a-z]{2,}$/.exec(before)
          return m && ready
            ? { replaces: m[0], items: [{ id: "c", text: "🍣", label: "=sushi" }], chosen: () => {} }
            : NO_SUGGESTIONS
        }
      },
    }),
  ],
})
const chosen: string[] = []
const late = { ready: false, listeners: new Set<() => void>() }
const arrive = () =>
  act(() => {
    late.ready = true
    for (const l of late.listeners) l()
  })
// テストのウィジェットは表（WidgetTable）に無いので、型を通さずに置く
const layout = {
  ...DEFAULT_LAYOUT,
  slots: {
    ...DEFAULT_LAYOUT.slots,
    "@matomezu/base:text-assists": [ASSIST],
    "@matomezu/base:text-suggesters": ["t:colon", "t:late"],
  },
}

function Field({ blurs }: { blurs: string[] }) {
  const [value, setValue] = useState("ab")
  return (
    <>
      <TextField
        aria-label="題名"
        value={value}
        onChange={e => setValue(e.target.value)}
        onBlur={() => blurs.push(value)}
      />
      <button type="button">ほか</button>
    </>
  )
}

function setup() {
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    plugins: [...BUILTIN_UI],
    partial: true,
  })
  store.use([ui])
  const blurs: string[] = []
  render(
    <MatomezuProvider instance={store} layout={layout as never}>
      <KeyListener />
      <Field blurs={blurs} />
    </MatomezuProvider>,
  )
  return { blurs, field: screen.getByLabelText("題名") as HTMLInputElement }
}

test("焦点がある間だけ右の端にボタンを出し、Alt+; でパネルを開く。挿すと書く所に入り、パネルへ移っても onBlur は呼ばない", () => {
  const { blurs, field } = setup()
  expect(screen.queryByRole("button", { name: "笑顔" })).toBeNull()
  act(() => field.focus())
  expect(focusedTextTarget()).not.toBe(NO_TEXT_TARGET)
  expect(screen.getByRole("button", { name: "笑顔" })).toBeTruthy()
  field.setSelectionRange(1, 1)
  fireEvent.keyDown(field, { key: ";", code: "Semicolon", altKey: true })
  const search = screen.getByLabelText("探す")
  // 焦点がパネルへ移っても、離れたと扱わない
  act(() => search.focus())
  expect(blurs).toEqual([])
  fireEvent.click(screen.getByRole("button", { name: "笑顔を挿す" }))
  expect(field.value).toBe("a😀b")
  expect(screen.queryByLabelText("探す")).toBeNull()
  expect(document.activeElement).toBe(field)
  expect(blurs).toEqual([])
})

test("パネルの中から外へ焦点が移ったら（Tab・焦点を受ける物を押す）、パネルを閉じ、呼ばなかった onBlur を呼ぶ", () => {
  const { blurs, field } = setup()
  act(() => field.focus())
  fireEvent.click(screen.getByRole("button", { name: "笑顔" }))
  const search = screen.getByLabelText("探す")
  act(() => search.focus())
  expect(blurs).toEqual([])
  act(() => screen.getByRole("button", { name: "ほか" }).focus())
  expect(screen.queryByLabelText("探す")).toBeNull()
  expect(blurs).toEqual(["ab"])
})

test("パネルの中から、何も焦点を受けない所を押して焦点が外れても、離れたと扱う", () => {
  const { blurs, field } = setup()
  act(() => field.focus())
  fireEvent.click(screen.getByRole("button", { name: "笑顔" }))
  const search = screen.getByLabelText("探す")
  act(() => search.focus())
  act(() => search.blur())
  expect(screen.queryByLabelText("探す")).toBeNull()
  expect(blurs).toEqual(["ab"])
})

test("パネルに焦点があるときに補助を開くボタンへ焦点が移っても離れたと扱わず、押すと閉じて入力Form に焦点を戻す", () => {
  const { blurs, field } = setup()
  act(() => field.focus())
  const button = screen.getByRole("button", { name: "笑顔" })
  fireEvent.click(button)
  act(() => screen.getByLabelText("探す").focus())
  act(() => button.focus())
  expect(blurs).toEqual([])
  expect(screen.getByLabelText("探す")).toBeTruthy()
  act(() => screen.getByLabelText("探す").focus())
  fireEvent.click(button)
  expect(screen.queryByLabelText("探す")).toBeNull()
  expect(document.activeElement).toBe(field)
  expect(blurs).toEqual([])
})

test("textAssistCommand で作ったコマンドは、もう一度行うと閉じる。焦点に入力Form が無ければ出さない", () => {
  const { field } = setup()
  fireEvent.keyDown(document.body, { key: ";", code: "Semicolon", altKey: true })
  expect(screen.queryByLabelText("探す")).toBeNull()
  act(() => field.focus())
  fireEvent.keyDown(field, { key: ";", code: "Semicolon", altKey: true })
  expect(screen.getByLabelText("探す")).toBeTruthy()
  fireEvent.keyDown(field, { key: ";", code: "Semicolon", altKey: true })
  expect(screen.queryByLabelText("探す")).toBeNull()
})

test(": の入力サジェストは打つと書いている所の下に出し、↓ と Enter で選んだ行の字に前の字を置き換える。Escape で閉じ、キーバインドには渡さない", () => {
  const { field } = setup()
  act(() => field.focus())
  fireEvent.input(field, { target: { value: "ab:sm" } })
  field.setSelectionRange(5, 5)
  fireEvent.input(field, { target: { value: "ab:sm" } })
  expect(screen.getAllByRole("option").map(o => o.textContent)).toEqual([":smiley_cat:", ":smile:"])
  fireEvent.keyDown(field, { key: "ArrowDown" })
  chosen.length = 0
  fireEvent.keyDown(field, { key: "Enter" })
  expect(field.value).toBe("ab😄")
  expect(chosen).toEqual(["b"])
  expect(screen.queryByRole("listbox")).toBeNull()
  fireEvent.input(field, { target: { value: "ab😄:sm" } })
  expect(screen.getByRole("listbox")).toBeTruthy()
  fireEvent.keyDown(field, { key: "Escape" })
  expect(screen.queryByRole("listbox")).toBeNull()
})

test("入力サジェストを出している間に書く所を動かすと聞き直す（入力サジェストが無ければ閉じる）。並びの中の ↓ では閉じない", () => {
  const { field } = setup()
  act(() => field.focus())
  fireEvent.input(field, { target: { value: "ab:sm" } })
  expect(screen.getByRole("listbox")).toBeTruthy()
  fireEvent.keyDown(field, { key: "ArrowDown" })
  fireEvent.keyUp(field, { key: "ArrowDown" })
  expect(screen.getAllByRole("option")[1]?.getAttribute("aria-selected")).toBe("true")
  field.setSelectionRange(1, 1)
  fireEvent.keyUp(field, { key: "ArrowLeft" })
  expect(screen.queryByRole("listbox")).toBeNull()
})

function Rich({ blurs, values }: { blurs: string[]; values: string[] }) {
  const [value, setValue] = useState("ab")
  values.push(value)
  return (
    <RichInput marks="rich" label="本文" multiline value={value} onChange={setValue} onBlur={() => blurs.push(value)} />
  )
}

test("見たまま編集の入力Form（RichInput）も、Alt+; でパネルを開き、挿した字を本文に入れる。パネルへ移っても onBlur は呼ばない", () => {
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    plugins: [...BUILTIN_UI],
    partial: true,
  })
  store.use([ui])
  const blurs: string[] = []
  const values: string[] = []
  render(
    <MatomezuProvider instance={store} layout={layout as never}>
      <KeyListener />
      <Rich blurs={blurs} values={values} />
    </MatomezuProvider>,
  )
  const box = screen.getByRole("textbox", { name: "本文" })
  act(() => box.focus())
  fireEvent.keyDown(box, { key: ";", code: "Semicolon", altKey: true })
  act(() => screen.getByLabelText("探す").focus())
  expect(blurs).toEqual([])
  fireEvent.click(screen.getByRole("button", { name: "笑顔を挿す" }))
  expect(values.at(-1)).toContain("😀")
  expect(blurs).toEqual([])
})

test("本文の入力Form（RichBody）は、書けなくなると開いていたパネルを閉じ、キーでも開かず、装飾のボックスのボタンはどれも押せない。書けるようになってもパネルは開き直さない", () => {
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    plugins: [...BUILTIN_UI],
    partial: true,
  })
  store.use([ui])
  const view = (disabled: boolean) => (
    <MatomezuProvider instance={store} layout={layout as never}>
      <KeyListener />
      <RichBody id="b" label="本文" rows={2} maxLength={100} value="ab" onChange={() => {}} disabled={disabled} />
    </MatomezuProvider>
  )
  const { rerender } = render(view(false))
  const box = screen.getByRole("textbox", { name: "本文" })
  const press = () => fireEvent.keyDown(box, { key: ";", code: "Semicolon", altKey: true })
  const enabled = () =>
    within(screen.getByRole("toolbar"))
      .getAllByRole("button")
      .filter(b => !b.closest("fieldset")?.disabled)
  act(() => box.focus())
  press()
  act(() => screen.getByLabelText("探す").focus())
  expect(enabled().length).toBeGreaterThan(0)

  rerender(view(true))
  expect(screen.queryByLabelText("探す")).toBeNull()
  expect(document.activeElement).toBe(box)
  expect(enabled()).toEqual([])
  press()
  expect(screen.queryByLabelText("探す")).toBeNull()

  rerender(view(false))
  expect(screen.queryByLabelText("探す")).toBeNull()
  press()
  expect(screen.getByLabelText("探す")).toBeTruthy()
})

test("入力サジェストの答えが遅れて届いたら、最後に聞いた所から動いていなければ聞き直して出す。離れて焦点を戻しただけでは出さない", () => {
  late.ready = false
  const { field } = setup()
  act(() => field.focus())
  fireEvent.input(field, { target: { value: "ab=su" } })
  field.setSelectionRange(5, 5)
  fireEvent.input(field, { target: { value: "ab=su" } })
  expect(screen.queryByRole("listbox")).toBeNull()
  arrive()
  expect(screen.getAllByRole("option").map(o => o.textContent)).toEqual(["=sushi"])
  cleanup()

  late.ready = false
  const again = setup()
  act(() => again.field.focus())
  fireEvent.input(again.field, { target: { value: "ab=su" } })
  again.field.setSelectionRange(5, 5)
  act(() => (screen.getByRole("button", { name: "ほか" }) as HTMLButtonElement).focus())
  act(() => again.field.focus())
  arrive()
  expect(screen.queryByRole("listbox")).toBeNull()
})
