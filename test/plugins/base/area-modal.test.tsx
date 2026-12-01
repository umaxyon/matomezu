// 包んだ所の中にだけ重ねるモーダル（AreaModal）: 包んだ所の中に枠を出し、中身を押せなくし、覆う所を名乗る
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { AreaModal } from "../../../web/src/plugins/base/dialog-host/AreaModal"
import { ControlCenterMaximizeScope, useControlCenterCovered } from "../../../web/src/plugins/base/window/ui"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"

afterEach(cleanup)

const store = () => createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI })

function Provided({ children }: { children: ReactNode }) {
  return (
    <MatomezuProvider instance={store()} layout={DEFAULT_LAYOUT}>
      {children}
    </MatomezuProvider>
  )
}

test("出している間、包んだ所の中に枠を出し（窓の全体の dialog は開かない）、中身を押せなくする。焦点は移さない", () => {
  const { container } = render(
    <Provided>
      <AreaModal
        shown
        message="sub5_work の勝ち"
        detail={["34 対 30"]}
        actions={<button type="button">選手を選ぶ</button>}
      >
        <button type="button">盤</button>
      </AreaModal>
    </Provided>,
  )
  const card = screen.getByRole("alertdialog", { name: "sub5_work の勝ち" })
  expect(container.contains(card)).toBe(true)
  expect(container.querySelector("dialog")).toBeNull()
  expect(screen.getByText("盤").closest("[inert]")).not.toBeNull()
  expect(card.textContent).toContain("34 対 30")
  expect(document.activeElement).toBe(document.body)
})

test("出していない間は、中身だけを描き押せる", () => {
  render(
    <Provided>
      <AreaModal shown={false}>
        <button type="button">盤</button>
      </AreaModal>
    </Provided>,
  )
  expect(screen.queryByRole("alertdialog")).toBeNull()
  expect(screen.getByText("盤").closest("[inert]")).toBeNull()
})

test("Escape は onClose を渡したときだけ呼び、後ろのキーバインドには渡さない", () => {
  const closed: string[] = []
  const behind: string[] = []
  const listen = (e: KeyboardEvent) => behind.push(e.key)
  document.addEventListener("keydown", listen)
  try {
    render(
      <Provided>
        <AreaModal
          shown
          message="反応がありません"
          actions={<button type="button">はい</button>}
          onClose={() => closed.push("x")}
        >
          <span>盤</span>
        </AreaModal>
        <AreaModal shown message="終わりました" actions={<button type="button">選ぶ</button>}>
          <span>盤</span>
        </AreaModal>
      </Provided>,
    )
    fireEvent.keyDown(screen.getByText("はい"), { key: "Escape" })
    fireEvent.keyDown(screen.getByText("選ぶ"), { key: "Escape" })
  } finally {
    document.removeEventListener("keydown", listen)
  }
  expect(closed).toEqual(["x"])
  expect(behind).toEqual([])
})

test("covers が content-area の物は、出している間だけコンテンツエリアの全部を覆うと名乗る（covers が area の物と、出していない物は名乗らない）", () => {
  const instance = store()
  function Covered() {
    return <output>{useControlCenterCovered() ? "covered" : "open"}</output>
  }
  const draw = (modal: ReactNode) => (
    <MatomezuProvider instance={instance} layout={DEFAULT_LAYOUT}>
      <ControlCenterMaximizeScope shown>{modal}</ControlCenterMaximizeScope>
      <Covered />
    </MatomezuProvider>
  )
  const view = render(
    draw(
      <AreaModal shown message="m" actions={null} covers="content-area">
        <span>盤</span>
      </AreaModal>,
    ),
  )
  expect(screen.getByRole("status").textContent).toBe("covered")
  view.rerender(
    draw(
      <AreaModal shown message="m" actions={null}>
        <span>盤</span>
      </AreaModal>,
    ),
  )
  expect(screen.getByRole("status").textContent).toBe("open")
  view.rerender(
    draw(
      <AreaModal shown={false} covers="content-area">
        <span>盤</span>
      </AreaModal>,
    ),
  )
  expect(screen.getByRole("status").textContent).toBe("open")
})
