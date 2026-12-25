// ステージのホイールによるスライドめくり（DOM 操作: 一続きで 1 枚・横の回しでは移らない・KEEP_INSIDE で止まる）

import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { HOME_ID } from "../../../web/src/core/folders"
import { shownPageId } from "../../../web/src/core/stage"
import { stageIn } from "../../../web/src/core/window"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { createBookIn } from "../../../web/src/plugins/base"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"
import { showFirstBook } from "../../support"

afterEach(cleanup)

type Perform = {
  perform(id: string, a: object, on: { book: string }): { ok: boolean; result?: { binder?: string; page?: string } }
}

function setupSlides(count: number) {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    partial: true,
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
  })
  showFirstBook(instance)
  render(
    <MatomezuProvider instance={instance} layout={DEFAULT_LAYOUT}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  act(() => {
    createBookIn(instance, "s1", { into: HOME_ID, title: "ブック" })
  })
  const book = Object.keys(instance.state.getState().books)[0] as string
  let binder: string | undefined
  const ids: string[] = []
  for (let i = 1; i <= count; i++) {
    act(() => {
      const into = binder === undefined ? { into: { newBinder: "スライド" } } : { into: { binder } }
      const done = (instance.actions as unknown as Perform).perform(
        "@matomezu/base:page-add",
        { type: "@matomezu/slide-page:slide", title: `スライド${i}`, ...into },
        { book },
      )
      if (binder === undefined) binder = done.result?.binder
      if (done.result?.page) ids.push(done.result.page)
    })
  }
  act(() => {
    instance.actions.openPage("s1", ids[0]!)
    instance.actions.resizeStage("s1", { w: 1400, h: 900 })
  })
  return { instance, ids }
}

describe("ステージのホイールめくり", () => {
  test("縦のホイールで次のスライドへ移り、一続きの回しでは 1 枚だけ", () => {
    const { instance, ids } = setupSlides(3)
    const stage = document.querySelector<HTMLElement>('[data-stage="s1"]')!
    const current = () => shownPageId(stageIn(instance.state.getState().window, "s1")!.opened)
    expect(current()).toBe(ids[0]!)

    const at = performance.now()
    const clock = spyOn(performance, "now").mockReturnValue(at)
    try {
      fireEvent.wheel(stage, { deltaX: 0, deltaY: 120 })
      expect(current()).toBe(ids[1]!)
      fireEvent.wheel(stage, { deltaX: 0, deltaY: 120 })
      expect(current()).toBe(ids[1]!)
    } finally {
      clock.mockRestore()
    }
    expect(screen.getByRole("button", { name: "スライド2" }).getAttribute("aria-current")).toBe("page")
  })

  test("横の回しではページをめくらない", () => {
    const { instance, ids } = setupSlides(2)
    const stage = document.querySelector<HTMLElement>('[data-stage="s1"]')!
    const current = () => shownPageId(stageIn(instance.state.getState().window, "s1")!.opened)

    fireEvent.wheel(stage, { deltaX: 120, deltaY: 0 })
    expect(current()).toBe(ids[0]!)
    fireEvent.wheel(stage, { deltaX: 0, deltaY: 120, shiftKey: true })
    expect(current()).toBe(ids[0]!)
  })

  test("中でホイールを止める要素（スタンドなど）の上ではページをめくらない", () => {
    const { instance, ids } = setupSlides(2)
    const stage = document.querySelector<HTMLElement>('[data-stage="s1"]')!
    const stopper = document.createElement("div")
    stopper.addEventListener("wheel", e => e.stopPropagation())
    stage.appendChild(stopper)
    const current = () => shownPageId(stageIn(instance.state.getState().window, "s1")!.opened)

    fireEvent.wheel(stopper, { deltaX: 0, deltaY: 120 })
    expect(current()).toBe(ids[0]!)
  })
})
