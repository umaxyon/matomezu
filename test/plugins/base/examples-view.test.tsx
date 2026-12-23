// サンプルの画面が、絵に描かないタイプ（プレゼンテーションの drawn: false）の作例を大きく出す所: ビューの exampleView で描き、無ければタイプのアイコンと名前を出す
import { afterEach, beforeEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import type { ReactNode } from "react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { ExamplesView } from "../../../web/src/plugins/base/examples/ExamplesView"
import { examplesOf } from "../../../web/src/plugins/base/examples/examples"
import { LIBRARY_PICKED } from "../../../web/src/plugins/base/library/state"
import { DATASET_PRESENTATION } from "../../../web/src/plugins/page-types/data/dataset"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { takeStoppedViews } from "../../../web/src/testing"
import { assembleUi } from "../../../web/src/ui/plugin"
import { ActsOnScope } from "../../../web/src/ui/scope"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { CORE_CATALOG } from "../../support"

const sizes = ["clientWidth", "clientHeight"] as const
const before = sizes.map(name => Object.getOwnPropertyDescriptor(HTMLElement.prototype, name))
beforeEach(() => {
  for (const name of sizes) Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => 500 })
})
afterEach(() => {
  cleanup()
  sizes.forEach((name, i) => {
    const was = before[i]
    if (was) Object.defineProperty(HTMLElement.prototype, name, was)
    else Reflect.deleteProperty(HTMLElement.prototype, name)
  })
})

// 作例 example を大きく出した画面（changed を渡すと、データセットのビューの exampleView をそれに替える。undefined なら外す）
function look(example: string, changed?: { exampleView: (() => ReactNode) | undefined }) {
  const plugins = BUILTIN_UI.map(p => {
    const view = (p.ui.presentationViews as Record<string, object> | undefined)?.[DATASET_PRESENTATION.id]
    if (!changed || !view) return p
    return { ...p, ui: { ...p.ui, presentationViews: { [DATASET_PRESENTATION.id]: { ...view, ...changed } } } }
  }) as unknown as typeof BUILTIN_UI
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins })
  const at = store.state.getState().window.screens[0]?.id as string
  const pick = (id: string) => act(() => store.setPluginState(LIBRARY_PICKED.id, at, id))
  pick(example)
  const shown = render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <ActsOnScope at={at}>
        <ExamplesView />
      </ActsOnScope>
    </MatomezuProvider>,
  ).container
  return { shown, pick }
}

test("ビルトインの作例のうち、絵に描かないタイプの物は、どれもビューに exampleView がある", () => {
  const views = assembleUi(BUILTIN_UI).presentationViews
  const undrawn = new Set(
    examplesOf(CORE_CATALOG).flatMap(e => {
      const id = CORE_CATALOG.pageTypes.get(e.type)?.presentation as string
      return CORE_CATALOG.presentations.get(id)?.drawn === false ? [id] : []
    }),
  )
  expect(undrawn.size).toBeGreaterThan(0)
  expect([...undrawn].filter(id => !views.get(id)?.exampleView)).toEqual([])
})

test("データセットの作例は、説明と、列の名前・型・行番号・セルを見るだけの表で出す", () => {
  const { shown } = look("@matomezu/data:option-scores")
  expect(shown.textContent).toContain("図面に置くチャートの元になる表です")
  const rows = [...shown.querySelectorAll("tr")].map(r => [...r.children].map(c => c.textContent))
  expect(rows[0]).toEqual(["", "文字見る点", "数案 A 自社で作る", "数案 B 既製品を使う", "数案 C 外に頼む"])
  expect(rows[1]).toEqual(["1", "費用", "2", "4", "3"])
  expect(rows).toHaveLength(6)
  expect(shown.querySelectorAll("table input, [data-example-drawn] :is(input, button)")).toHaveLength(0)
  // 右クリックしても、行のメニューは開かない
  fireEvent.contextMenu(shown.querySelector("tbody th") as Element)
  expect(document.querySelectorAll('[role="menu"]')).toHaveLength(0)
})

test("exampleView の無いタイプの作例は、白紙でなく、タイプのアイコンと名前を出す", () => {
  const { shown } = look("@matomezu/data:option-scores", { exampleView: undefined })
  const mark = shown.querySelector("[data-example-type-mark]")
  expect(mark?.textContent).toBe("データセット")
  expect(mark?.querySelector("svg")).toBeTruthy()
  expect(shown.querySelector("table")).toBeNull()
})

test("作例を切り替えると、前の作例で止まったビューを引き継がずに描く", () => {
  let broken = true
  const { shown, pick } = look("@matomezu/data:option-scores", {
    exampleView: () => {
      if (broken) throw new Error("broken example")
      return <b>drawn</b>
    },
  })
  expect(shown.querySelector("b")).toBeNull()
  expect(takeStoppedViews()).toHaveLength(1)
  broken = false
  pick("@matomezu/data:inquiries-by-month")
  expect(shown.querySelector("b")?.textContent).toBe("drawn")
})
