// 画面のスキンの明暗（ui/skins/scheme.ts の useSkinScheme）: 設定のスキンがインスタンスに在ればその明暗、"auto" とインスタンスに無いスキンは OS の明暗
import { afterEach, expect, test } from "bun:test"
import { act, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../web/src/plugins/ui"
import { createMatomezu } from "../../web/src/store/create"
import { useSkinScheme } from "../../web/src/ui/skins/scheme"
import { MatomezuProvider } from "../../web/src/ui/store-context"

const SKIN = "@matomezu/base:skin"
const media = globalThis.matchMedia
afterEach(() => {
  globalThis.matchMedia = media
})
// OS の明暗を dark にする
const osDark = (dark: boolean) => {
  globalThis.matchMedia = (query: string) =>
    Object.defineProperty(media(query), "matches", { value: dark && query.includes("dark") })
}

function setup() {
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      {children}
    </MatomezuProvider>
  )
  const scheme = renderHook(() => useSkinScheme(), { wrapper })
  const choose = (skin: string) =>
    act(() => {
      store.actions.perform("@matomezu/base:settings-set", { values: { [SKIN]: skin } })
    })
  return { scheme, choose }
}

test("自動のスキンは OS の明暗", () => {
  osDark(true)
  expect(setup().scheme.result.current).toBe("dark")
  osDark(false)
  expect(setup().scheme.result.current).toBe("light")
})

test("選んだスキンの明暗は OS に依らない", () => {
  osDark(true)
  const { scheme, choose } = setup()
  choose("@matomezu/base:light")
  expect(scheme.result.current).toBe("light")
  osDark(false)
  choose("@matomezu/base:dark")
  expect(scheme.result.current).toBe("dark")
})
