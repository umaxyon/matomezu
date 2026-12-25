// Bezier curve: path, tight frame, placing from pen points, adding and removing points
import { expect, test } from "bun:test"
import {
  addedCurvePoint,
  curveBounds,
  curvePath,
  fittedCurve,
  placedCurve,
  removedCurvePoint,
  toggledKind,
} from "../../../../web/src/plugins/items/slide/curve"

const corner = (x: number, y: number) => ({ x, y, kind: "corner" as const })

test("a curve path joins the points, and a closed curve ends with Z", () => {
  const points = [corner(0, 0), corner(1, 0), corner(1, 1)]
  expect(curvePath(points, "open", { w: 100, h: 50 })).toContain("M 0 0")
  expect(curvePath(points, "closed", { w: 100, h: 50 }).endsWith("Z")).toBe(true)
})

test("the tight frame of a straight pair of corners is the box of those points", () => {
  const fitted = fittedCurve({ x: 10, y: 20, w: 100, h: 100 }, [corner(0, 0), corner(1, 1)], "open")
  expect(fitted.rect.w).toBeGreaterThanOrEqual(8)
  expect(fitted.points).toHaveLength(2)
})

test("placing a curve needs two points and writes fractions of the tight frame", () => {
  expect(placedCurve([{ at: { x: 0, y: 0 }, kind: "corner" }], "open")).toBeNull()
  const placed = placedCurve(
    [
      { at: { x: 10, y: 20 }, kind: "corner" },
      { at: { x: 110, y: 20 }, kind: "corner" },
    ],
    "open",
  )
  expect(placed?.rect.w).toBeGreaterThanOrEqual(100)
  expect(placed?.props.points).toHaveLength(2)
})

test("a point can be added on the curve, and a curve keeps at least two points", () => {
  const points = [corner(0, 0.5), corner(1, 0.5)]
  const added = addedCurvePoint(points, "open", { w: 100, h: 20 }, { x: 50, y: 10 })
  expect(added?.length).toBe(3)
  expect(removedCurvePoint(points, 0)).toBeNull()
  expect(removedCurvePoint(added ?? [], 1)?.length).toBe(2)
})

test("clicking a point toggles corner and smooth", () => {
  const smooth = toggledKind(corner(0.5, 0.5), corner(0, 0.5), corner(1, 0.5))
  expect(smooth.kind).toBe("smooth")
  expect(toggledKind(smooth, corner(0, 0.5), corner(1, 0.5)).kind).toBe("corner")
})

test("curve bounds include the anchors", () => {
  const box = curveBounds([corner(0, 0), corner(1, 1)], "open", { w: 40, h: 20 })
  expect(box.w).toBe(40)
  expect(box.h).toBe(20)
})
