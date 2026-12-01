// コントロールセンターの枠を退かせる名乗り: 枠が隠している中身（ControlCenterMaximizeScope が false）と枠の外の名乗りは数えず、枠の中で見えれば数える
import { expect, test } from "bun:test"
import { renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { useControlCenterCover } from "../../../web/src/plugins/base/window/maximize"
import {
  ControlCenterMaximizeScope,
  useControlCenterCovered,
  useControlCenterMaximize,
  useControlCenterMaximized,
} from "../../../web/src/plugins/base/window/ui"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"

test("隠している中身の名乗りは数えず、見えるようになれば数える", () => {
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI })
  let shown = false
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <ControlCenterMaximizeScope shown={shown}>{children}</ControlCenterMaximizeScope>
    </MatomezuProvider>
  )
  const hook = renderHook(
    () => {
      useControlCenterMaximize(true)
      return useControlCenterMaximized()
    },
    { wrapper },
  )
  expect(hook.result.current).toBe(false)
  shown = true
  hook.rerender()
  expect(hook.result.current).toBe(true)
  shown = false
  hook.rerender()
  expect(hook.result.current).toBe(false)
})

test("覆う名乗りは、コントロールセンターの枠の中で見えている物だけを数える（隠している中身と、枠の外の物は数えない）", () => {
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI })
  let shown = true
  let inside = true
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      {inside ? <ControlCenterMaximizeScope shown={shown}>{children}</ControlCenterMaximizeScope> : children}
    </MatomezuProvider>
  )
  const hook = renderHook(
    () => {
      useControlCenterCover(true)
      return useControlCenterCovered()
    },
    { wrapper },
  )
  expect(hook.result.current).toBe(true)
  shown = false
  hook.rerender()
  expect(hook.result.current).toBe(false)
  shown = true
  inside = false
  hook.rerender()
  expect(hook.result.current).toBe(false)
})

test("最大化の名乗りも、コントロールセンターの枠の外の物は数えない", () => {
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI })
  let inside = false
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      {inside ? <ControlCenterMaximizeScope shown={true}>{children}</ControlCenterMaximizeScope> : children}
    </MatomezuProvider>
  )
  const hook = renderHook(
    () => {
      useControlCenterMaximize(true)
      return useControlCenterMaximized()
    },
    { wrapper },
  )
  expect(hook.result.current).toBe(false)
  inside = true
  hook.rerender()
  expect(hook.result.current).toBe(true)
})
