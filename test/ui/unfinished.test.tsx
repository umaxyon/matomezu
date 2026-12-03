// 書きかけを預けるフック useUnfinishedText: 保存した値と違う間だけ書きかけ置き場に預け、読み直した窓（運んだ書きかけで作ったインスタンス）で戻る。
// 閉じたら外し、書いていない間に保存した値が変われば合わせる。値をほかの所に持つテキストForm（kept）には、描いたときに戻った書きかけを入れる
import { expect, test } from "bun:test"
import { act, renderHook } from "@testing-library/react"
import { type ReactNode, useState } from "react"
import type { Unfinished } from "../../web/src/core/unfinished"
import { BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { kit } from "../../web/src/plugins/base/kit"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../web/src/plugins/ui"
import { createMatomezu } from "../../web/src/store/create"
import { MatomezuProvider } from "../../web/src/ui/store-context"
import { useUnfinishedText } from "../../web/src/ui/unfinished-hooks"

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

test("保存した値と違う間だけ預け、読み直した窓で戻る。閉じたら外す", () => {
  const first = setup()
  const hook = renderHook(({ saved }) => useUnfinishedText(kit, AT, saved), {
    wrapper: first.wrapper,
    initialProps: { saved: "" },
  })
  act(() => hook.result.current[1]("こんにち"))
  const carried = first.store.unfinishedToCarry()
  expect(carried).toEqual([{ plugin: kit.id, form: "letter", text: "こんにち", base: "" }])
  act(() => hook.result.current[1](""))
  expect(first.store.unfinishedToCarry()).toEqual([])

  const second = setup(carried)
  const again = renderHook(() => useUnfinishedText(kit, AT, ""), { wrapper: second.wrapper })
  expect(again.result.current[0]).toBe("こんにち")
  expect(second.store.unfinishedToCarry().map(u => u.text)).toEqual(["こんにち"])
  again.unmount()
  expect(second.store.unfinishedToCarry()).toEqual([])
})

test("書いていない間に保存した値が変われば合わせ、書いている間は書いた値のまま。確定したら外す", () => {
  const { store, wrapper } = setup()
  const hook = renderHook(({ saved }) => useUnfinishedText(kit, AT, saved), { wrapper, initialProps: { saved: "a" } })
  hook.rerender({ saved: "b" })
  expect(hook.result.current[0]).toBe("b")
  act(() => hook.result.current[1]("bc"))
  hook.rerender({ saved: "x" })
  expect(hook.result.current[0]).toBe("bc")
  expect(store.unfinishedToCarry().map(u => [u.text, u.base])).toEqual([["bc", "b"]])
  act(() => hook.result.current[2]())
  expect(store.unfinishedToCarry()).toEqual([])
})

test("値をほかの所に持つテキストForm には、描いたときに戻った書きかけを入れ、まだ書いた物があれば入れない", () => {
  const carried = [{ plugin: kit.id, form: "letter", text: "戻った", base: "" }]
  const { wrapper } = setup(carried)
  const hook = renderHook(
    () => {
      const [text, setText] = useState("")
      return useUnfinishedText(kit, AT, "", { text, setText })
    },
    { wrapper },
  )
  expect(hook.result.current[0]).toBe("戻った")
  const kept = setup(carried)
  const writing = renderHook(
    () => {
      const [text, setText] = useState("書いていた")
      return useUnfinishedText(kit, AT, "", { text, setText })
    },
    { wrapper: kept.wrapper },
  )
  expect(writing.result.current[0]).toBe("書いていた")
  expect(kept.store.unfinishedToCarry().map(u => u.text)).toEqual(["書いていた"])
})
