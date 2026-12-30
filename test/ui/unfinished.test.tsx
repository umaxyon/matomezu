// 書きかけを預けるフック: 保存した値と違う間だけ書きかけ置き場に預け、読み直した窓（運んだ書きかけで作ったインスタンス）で戻る。閉じたら外し、保存した値に追いついたら外す。
// 書いていない間に保存した値が変われば合わせる。値をほかの所に持つテキストForm（useHoldUnfinished）には、描いたときに戻った書きかけを入れ、もう書いていれば入れない。
// 同じテキストForm を 2 か所に描いて片方を閉じても、もう片方の書きかけは残る
import { expect, test } from "bun:test"
import { act, renderHook } from "@testing-library/react"
import { type ReactNode, useState } from "react"
import type { Unfinished } from "../../web/src/core/unfinished"
import { BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { kit } from "../../web/src/plugins/base/kit"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../web/src/plugins/ui"
import { createMatomezu } from "../../web/src/store/create"
import type { PanePress, PaneSending } from "../../web/src/store/options"
import type { Owner } from "../../web/src/ui/at-hooks"
import { MatomezuProvider } from "../../web/src/ui/store-context"
import { useHoldUnfinished, useUnfinishedText } from "../../web/src/ui/unfinished-hooks"

// 書きかけとプラグイン状態の持ち主は、どのプラグインの kit も受け、id だけの物は受けない
export const kitOwns: Owner = kit
// @ts-expect-error kit でない、id だけの物
export const idOnlyOwns: Owner = { id: kit.id }

function setup(unfinished?: readonly Unfinished[]) {
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    plugins: BUILTIN_UI,
    ...(unfinished ? { unfinished } : {}),
  })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      {children}
    </MatomezuProvider>
  )
  return { store, wrapper }
}

const AT = { form: "letter" }
const texts = (store: ReturnType<typeof setup>["store"]) => store.unfinishedToCarry().map(u => u.text)

for (const reactStrictMode of [false, true])
  test(`保存した値と違う間だけ預け、読み直した窓で戻る。閉じたら外す${reactStrictMode ? "（StrictMode）" : ""}`, () => {
    const first = setup()
    const hook = renderHook(() => useUnfinishedText(kit, AT, ""), { wrapper: first.wrapper, reactStrictMode })
    act(() => hook.result.current[1]("こんにち"))
    const carried = first.store.unfinishedToCarry()
    expect(carried).toEqual([{ plugin: kit.id, form: "letter", text: "こんにち" }])
    act(() => hook.result.current[1](""))
    expect(texts(first.store)).toEqual([])

    const second = setup(carried)
    const again = renderHook(() => useUnfinishedText(kit, AT, ""), { wrapper: second.wrapper, reactStrictMode })
    expect(again.result.current[0]).toBe("こんにち")
    expect(texts(second.store)).toEqual(["こんにち"])
    again.unmount()
    expect(texts(second.store)).toEqual([])
  })

test("書いていない間に保存した値が変われば合わせ、書いている間は書いた値のまま。保存した値が追いついたら外し、そのあとは保存した値に合わせる", () => {
  const { store, wrapper } = setup()
  const hook = renderHook(({ saved }) => useUnfinishedText(kit, AT, saved), { wrapper, initialProps: { saved: "a" } })
  hook.rerender({ saved: "b" })
  expect(hook.result.current[0]).toBe("b")
  act(() => hook.result.current[1]("bc"))
  hook.rerender({ saved: "x" })
  expect(hook.result.current[0]).toBe("bc")
  expect(texts(store)).toEqual(["bc"])
  hook.rerender({ saved: "bc" })
  expect(texts(store)).toEqual([])
  hook.rerender({ saved: "y" })
  expect(hook.result.current[0]).toBe("y")
  expect(texts(store)).toEqual([])
})

test("値をほかの所に持つテキストForm には、描いたときに戻った書きかけを入れ、もう書いていれば入れない。保存した値が追いついたら外す", () => {
  const carried = [{ plugin: kit.id, form: "letter", text: "戻った" }]
  const restored = setup(carried)
  const hook = renderHook(
    ({ saved }) => {
      const [text, setText] = useState(saved)
      useHoldUnfinished(kit, AT, saved, text, setText)
      return text
    },
    { wrapper: restored.wrapper, initialProps: { saved: "" } },
  )
  expect(hook.result.current).toBe("戻った")
  expect(texts(restored.store)).toEqual(["戻った"])
  hook.rerender({ saved: "戻った" })
  expect(texts(restored.store)).toEqual([])

  const kept = setup(carried)
  const writing = renderHook(
    () => {
      const [text, setText] = useState("書いていた")
      useHoldUnfinished(kit, AT, "", text, setText)
      return text
    },
    { wrapper: kept.wrapper },
  )
  expect(writing.result.current).toBe("書いていた")
  expect(texts(kept.store)).toEqual(["書いていた"])
})

test("同じ窓のほかの所で書いている物は、あとから描いた同じテキストForm に入れない。書いている所の書きかけは残る", () => {
  const { store, wrapper } = setup()
  const one = renderHook(() => useUnfinishedText(kit, AT, ""), { wrapper })
  act(() => one.result.current[1]("一"))
  const other = renderHook(() => useUnfinishedText(kit, AT, ""), { wrapper })
  expect(other.result.current[0]).toBe("")
  other.unmount()
  expect(one.result.current[0]).toBe("一")
  expect(texts(store)).toEqual(["一"])
})

test("同じテキストForm を 2 か所に描いて片方を閉じても、もう片方の書きかけは残る", () => {
  const { store, wrapper } = setup()
  const one = renderHook(() => useUnfinishedText(kit, AT, ""), { wrapper })
  const other = renderHook(() => useUnfinishedText(kit, AT, ""), { wrapper })
  act(() => one.result.current[1]("一"))
  act(() => other.result.current[1]("二"))
  one.unmount()
  expect(texts(store)).toEqual(["二"])
  other.unmount()
  expect(texts(store)).toEqual([])
})

// 内蔵ブラウザの窓
function pane(unfinished?: readonly Unfinished[]) {
  let sending: PaneSending = "ready"
  let press: PanePress = "taken"
  const listeners = new Set<() => void>()
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    plugins: BUILTIN_UI,
    ...(unfinished ? { unfinished } : {}),
    paneHost: {
      sending: () => sending,
      press: () => press,
      watch: l => {
        listeners.add(l)
        return () => listeners.delete(l)
      },
      openUsualBrowser: async () => {},
    },
  })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      {children}
    </MatomezuProvider>
  )
  const turn = (next: PaneSending) =>
    act(() => {
      sending = next
      for (const l of listeners) l()
    })
  return {
    store,
    wrapper,
    turn,
    pressIs: (next: PanePress) => {
      press = next
    },
  }
}

for (const reactStrictMode of [false, true])
  test(`AI がツールを動かしている間に変わった値は運ばず、終わったら前の値に戻す${reactStrictMode ? "（StrictMode）" : ""}`, () => {
    const { store, wrapper, turn } = pane()
    const hook = renderHook(() => useUnfinishedText(kit, AT, ""), { wrapper, reactStrictMode })
    act(() => hook.result.current[1]("利用者"))
    turn("typing")
    act(() => hook.result.current[1]("利用者と AI"))
    expect(texts(store)).toEqual(["利用者"])
    turn("ready")
    expect(hook.result.current[0]).toBe("利用者")
    expect(texts(store)).toEqual(["利用者"])
    expect(store.state.getState().toasts).toHaveLength(1)
    act(() => hook.result.current[1]("利用者の続き"))
    expect(texts(store)).toEqual(["利用者の続き"])

    // 運んだ書きかけは、ツールが動いている間に描いても戻る
    const next = pane(store.unfinishedToCarry())
    next.turn("typing")
    const again = renderHook(() => useUnfinishedText(kit, AT, ""), { wrapper: next.wrapper, reactStrictMode })
    expect(again.result.current[0]).toBe("利用者の続き")
    act(() => again.result.current[1]("AI"))
    next.turn("ready")
    expect(again.result.current[0]).toBe("利用者の続き")
  })

test("AI が見るだけのツールを動かしている間に、利用者が書いた物は残る", () => {
  const { store, wrapper, turn } = pane()
  const hook = renderHook(() => useUnfinishedText(kit, AT, ""), { wrapper })
  turn("busy")
  act(() => hook.result.current[1]("書いた"))
  turn("ready")
  expect(hook.result.current[0]).toBe("書いた")
  expect(texts(store)).toEqual(["書いた"])
  expect(store.state.getState().toasts).toHaveLength(0)
})

test("書いていないテキストForm は、AI がツールを動かしている間に保存した値が変われば、その値のまま", () => {
  const { store, wrapper, turn } = pane()
  const hook = renderHook(({ saved }) => useUnfinishedText(kit, AT, saved), { wrapper, initialProps: { saved: "前" } })
  turn("typing")
  hook.rerender({ saved: "後" })
  turn("ready")
  expect(hook.result.current[0]).toBe("後")
  turn("typing")
  act(() => hook.result.current[1]("AI"))
  hook.rerender({ saved: "もっと後" })
  turn("ready")
  expect(hook.result.current[0]).toBe("もっと後")
  expect(texts(store)).toEqual([])
})

test("押したあとに AI がツールを動かしていれば、アクションを行わずに断り、利用者が押した物だけトーストで知らせる", () => {
  const { store, pressIs } = pane()
  const act = () =>
    store.actions.perform("@matomezu/base:settings-change" as never, {} as never, {} as never) as {
      ok: boolean
      detail?: string
    }
  const refused = { ok: false, detail: "the user has not pressed since the AI used it" }
  const toasts = () => store.state.getState().toasts.length
  pressIs("none")
  expect(act()).toMatchObject(refused)
  expect(toasts()).toBe(0)
  pressIs("stale")
  expect(act()).toMatchObject(refused)
  expect(act()).toMatchObject(refused)
  expect(toasts()).toBe(1)
  pressIs("undone")
  expect(act()).toMatchObject(refused)
  expect(toasts()).toBe(2)
  pressIs("taken")
  expect(act()).not.toMatchObject(refused)
})
