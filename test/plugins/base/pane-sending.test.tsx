// 内蔵ブラウザの窓が送れるかの見え方: もう送れなければ窓の上に帯を出し、AI がツールを動かしている間は帯を出さずに送るボタンだけを押せなくする
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { CommitTextField } from "../../../web/src/plugins/base/dialog-host/CommitTextField"
import { NumberInput } from "../../../web/src/plugins/base/dialog-host/NumberInput"
import { useCanSend } from "../../../web/src/plugins/base/window-io/hooks"
import { PANE_LOST_BAND } from "../../../web/src/plugins/base/window-io/ui"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import type { PaneSending } from "../../../web/src/store/options"
import { defineLayout } from "../../../web/src/ui/layout"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"

afterEach(cleanup)

const LAYOUT = defineLayout({ id: "t", slots: { root: [PANE_LOST_BAND.id] }, menus: {} })

function Send() {
  return (
    <button type="button" disabled={!useCanSend()}>
      send
    </button>
  )
}

// first が無ければ、ふつうの窓
function show(first?: PaneSending, field?: ReactNode) {
  let now = first
  const listeners = new Set<() => void>()
  const watch = (listener: () => void) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }
  const paneHost = {
    sending: () => now ?? "ready",
    watch,
    press: () => "taken" as const,
    openUsualBrowser: async () => {},
  }
  const instance = createMatomezu({ plugins: BUILTIN_UI, lang: "ja", ...(first ? { paneHost } : {}) })
  render(
    <MatomezuProvider instance={instance} layout={LAYOUT} warnings={[]}>
      <WindowRoot />
      <Send />
      {field}
    </MatomezuProvider>,
  )
  return (next: PaneSending) =>
    act(() => {
      now = next
      for (const tell of listeners) tell()
    })
}
const canSend = () => !screen.getByRole<HTMLButtonElement>("button", { name: "send" }).disabled

test("AI がツールを動かしている間は送るボタンだけを押せなくし、終われば押せる", () => {
  const change = show("ready")
  expect(canSend()).toBe(true)
  change("busy")
  expect(canSend()).toBe(false)
  expect(screen.queryByRole("alert")).toBeNull()
  change("ready")
  expect(canSend()).toBe(true)
})

test("もう送れなければ、開き直す頼み方を帯で出し、送るボタンを押せなくする", () => {
  const change = show("ready")
  change("lost")
  expect(screen.getByRole("alert").textContent).toBe(
    "このタブからは送れなくなりましたAI に「matomezu を横で開いて」と頼むと、また送れます",
  )
  expect(canSend()).toBe(false)
})

test("ふつうの窓では帯を出さず、送るボタンは押せる", () => {
  show()
  expect(screen.queryByRole("alert")).toBeNull()
  expect(canSend()).toBe(true)
})

test("帯は、窓の中身を隠さずに下げるよう、窓より先に置く", () => {
  const root: readonly string[] = DEFAULT_LAYOUT.slots.root
  expect(root.indexOf(PANE_LOST_BAND.id)).toBeLessThan(root.indexOf("@matomezu/base:window"))
  expect(root).toContain(PANE_LOST_BAND.id)
})

// AI が打った字を、ダイアログを閉じるときに利用者の物として書かない
test("すぐ書く名前の入力Form は、AI が打った字をツールの終わりに戻し、閉じても書かない。利用者が打った字は閉じるときに書く", () => {
  const written: string[] = []
  const change = show(
    "ready",
    <CommitTextField
      label="名前"
      value="元の名前"
      onCommit={text => {
        written.push(text)
        return { ok: true }
      }}
    />,
  )
  const field = () => screen.getByRole<HTMLInputElement>("textbox", { name: "名前" })
  change("typing")
  fireEvent.change(field(), { target: { value: "AI の名前" } })
  change("ready")
  expect(field().value).toBe("元の名前")

  fireEvent.change(field(), { target: { value: "利用者の名前" } })
  change("typing")
  fireEvent.change(field(), { target: { value: "AI の名前" } })
  change("ready")
  expect(field().value).toBe("利用者の名前")
  expect(written).toEqual([])
  cleanup()
  expect(written).toEqual(["利用者の名前"])
})

test("数の入力Form は、AI が打った字を戻したら、打つたびに受け取っていた親の数も戻す", () => {
  let size = 10
  const set = (n: number) => {
    size = n
  }
  const change = show("ready", <NumberInput label="大きさ" value={10} onTyped={set} onUndone={set} />)
  const field = () => screen.getByRole<HTMLInputElement>("spinbutton", { name: "大きさ" })
  fireEvent.change(field(), { target: { value: "12" } })
  fireEvent.change(field(), { target: { value: "" } })
  change("typing")
  fireEvent.change(field(), { target: { value: "99" } })
  expect(size).toBe(99)
  change("ready")
  expect([field().value, size]).toEqual(["", 12])
})
