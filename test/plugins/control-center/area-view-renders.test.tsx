// コンテンツエリアに出す画面の中身は、コントロールセンターの幅が狭い窓の並びとの境目をまたいでも、描き直さない
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, render } from "@testing-library/react"
import { defineMessages } from "../../../web/src/core/i18n/messages"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { CONTENT_AREAS } from "../../../web/src/plugins/control-center/slots"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { pluginKit } from "../../../web/src/store/kit"
import { defineWidget, placeAdded } from "../../../web/src/ui/layout"
import { definePluginUi } from "../../../web/src/ui/plugin"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"

const realObserver = globalThis.ResizeObserver
const realWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth")
afterEach(() => {
  cleanup()
  globalThis.ResizeObserver = realObserver
  if (realWidth) Object.defineProperty(HTMLElement.prototype, "clientWidth", realWidth)
  else Reflect.deleteProperty(HTMLElement.prototype, "clientWidth")
})

test("幅が境目をまたいで並びが替わっても、画面の中身は描き直さない", () => {
  let width = 1200
  const measures = new Set<() => void>()
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => width })
  globalThis.ResizeObserver = class {
    readonly #run: () => void
    constructor(run: ResizeObserverCallback) {
      this.#run = () => run([], this as unknown as ResizeObserver)
    }
    observe() {
      measures.add(this.#run)
    }
    unobserve() {}
    disconnect() {
      measures.delete(this.#run)
    }
  } as unknown as typeof ResizeObserver

  let drawn = 0
  const kit = pluginKit("@ex/area", defineMessages({ Extra: { en: "Extra", ja: "足した物" } }))
  const AREA = defineWidget({
    id: kit.name("area"),
    title: kit.message("Extra") as never,
    slots: [CONTENT_AREAS],
    place: CONTENT_AREAS,
    "@matomezu/control-center:content-area-tile": { title: kit.message("Extra") as never, icon: <span>E</span> },
    view: () => {
      drawn++
      return <div>extra</div>
    },
  })
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    plugins: BUILTIN_UI,
    added: [definePluginUi(kit.plugin({}), { widgets: [AREA] })] as never,
  })
  const { container } = render(
    <MatomezuProvider instance={store} layout={placeAdded(DEFAULT_LAYOUT, store.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  const compact = () => container.querySelector("[data-compact]")?.getAttribute("data-compact")
  expect(compact()).toBe("false")
  const before = drawn
  expect(before).toBeGreaterThan(0)
  width = 800
  act(() => {
    for (const m of [...measures]) m()
  })
  expect(compact()).toBe("true")
  expect(drawn).toBe(before)
})
