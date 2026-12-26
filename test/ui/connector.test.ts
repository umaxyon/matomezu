import { afterEach, expect, mock, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"
import { createElement as h } from "react"
import {
  KEEP_ALL,
  mergeMarks,
  NO_HOVER,
  NO_TARGET,
  type ShapeMarks,
  shapeElementProps,
  shapeUnder,
} from "../../web/src/ui/connector"

afterEach(cleanup)

const marks = (keep: string[] | null, target: string = NO_TARGET): ShapeMarks => ({
  keep: keep ? new Set(keep) : KEEP_ALL,
  target,
})

test("つなぐものの求めを合わせる: どちらかが薄くする形は薄く、何も求めない側は相手の求めのまま。強調は内側が先", () => {
  expect(mergeMarks(marks(null), marks(null))).toEqual(marks(null))
  expect(mergeMarks(marks(["a", "b"]), marks(null))).toEqual(marks(["a", "b"]))
  expect(mergeMarks(marks(null), marks(["a"], "a"))).toEqual(marks(["a"], "a"))
  expect(mergeMarks(marks(["a", "b"], "b"), marks(["b", "c"], "c"))).toEqual(marks(["b"], "c"))
  expect(mergeMarks(marks(null, "b"), marks(null))).toEqual(marks(null, "b"))
})

test("ポインタの下の形を引く: 形の印の付いた一番手前の形（子の形は親より先）の id を返し、線と、id の無い要素は飛ばす。形が無ければ NO_HOVER", () => {
  const { getByTestId } = render(
    h("div", { "data-testid": "paper" }, [
      h(
        "div",
        { key: "a", ...shapeElementProps("a") },
        h("span", { "data-testid": "in-a" }),
        h("div", { ...shapeElementProps("child") }, h("span", { "data-testid": "in-child" })),
        h("div", { "data-shape": "underline" }, h("span", { "data-testid": "in-kind" })),
      ),
      h("div", { key: "b", ...shapeElementProps("b") }, h("span", { "data-testid": "in-b" })),
      h("div", { key: "l", "data-item": "line", "data-testid": "line" }),
    ]),
  )
  // テストの DOM には elementsFromPoint が無いので、点の下の要素を手前から順に渡す
  const under = (...ids: string[]) => {
    const elementsFromPoint = mock((_x: number, _y: number) => ids.map(id => getByTestId(id)))
    Object.assign(document, { elementsFromPoint })
    try {
      const found = shapeUnder({ clientX: 3, clientY: 4 })
      expect(elementsFromPoint).toHaveBeenCalledWith(3, 4)
      return found
    } finally {
      Reflect.deleteProperty(document, "elementsFromPoint")
    }
  }
  expect(under("in-a", "paper")).toBe("a")
  expect(under("in-child", "in-a")).toBe("child") // 中の形が先
  expect(under("in-b", "in-a")).toBe("b") // 重なれば手前の形
  expect(under("line", "in-b")).toBe("b")
  expect(under("in-kind", "in-b")).toBe("b")
  expect(under("line", "paper")).toBe(NO_HOVER)
  expect(under()).toBe(NO_HOVER)
})
