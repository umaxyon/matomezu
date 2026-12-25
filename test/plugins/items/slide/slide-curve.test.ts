// Bezier curve: path, tight frame, placing from pen points, adding and removing points
import { expect, test } from "bun:test"
import {
  addedCurvePoint,
  curveBounds,
  curveEndFrom,
  curveMinimapPoints,
  curvePath,
  fittedCurve,
  movedCurveHandle,
  placedCurve,
  refittedCurve,
  removedCurvePoint,
  settledCurveProps,
  toggledKind,
} from "../../../../web/src/plugins/items/slide/curve"
import { fractionIn, pointsOnPaper } from "../../../../web/src/plugins/items/slide/rect"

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

test("moving a point of a rotated curve keeps the other points on the paper", () => {
  const rect = { x: 100, y: 100, w: 200, h: 80 }
  const rotation = 90
  const points = [corner(0, 0.5), corner(1, 0.5)]
  const before = pointsOnPaper(rect, rotation, points)
  const to = { x: before[1]!.x + 20, y: before[1]!.y }
  const moved = movedCurveHandle(points, { point: 1 }, fractionIn(rect, rotation, to))
  const fitted = refittedCurve(rect, rotation, moved, "open")
  const after = pointsOnPaper(fitted.rect, 0, fitted.points)
  expect(Math.hypot(after[0]!.x - before[0]!.x, after[0]!.y - before[0]!.y)).toBeLessThan(1)
  expect(Math.hypot(after[1]!.x - to.x, after[1]!.y - to.y)).toBeLessThan(1)
})

test("refitting a rotated curve after removing a point keeps the remaining points on the paper", () => {
  const rect = { x: 40, y: 50, w: 120, h: 60 }
  const points = [corner(0, 0), corner(0.5, 1), corner(1, 0)]
  const kept = removedCurvePoint(points, 1)!
  const before = pointsOnPaper(rect, 45, kept)
  const fitted = refittedCurve(rect, 45, kept, "open")
  const after = pointsOnPaper(fitted.rect, 0, fitted.points)
  expect(Math.hypot(after[0]!.x - before[0]!.x, after[0]!.y - before[0]!.y)).toBeLessThan(1)
  expect(Math.hypot(after[1]!.x - before[1]!.x, after[1]!.y - before[1]!.y)).toBeLessThan(1)
})

test("an open curve drops fill, and a closed curve drops the end arrow", () => {
  expect(settledCurveProps({ join: "open", fill: "#fff", endHead: "arrow" })).toEqual({
    join: "open",
    endHead: "arrow",
  })
  expect(settledCurveProps({ join: "closed", fill: "#fff", endHead: "arrow" })).toEqual({
    join: "closed",
    fill: "#fff",
  })
})

test("the end arrow aims from the last in-grip, or from the previous out-grip", () => {
  const size = { w: 100, h: 50 }
  expect(
    curveEndFrom(
      [
        { x: 0, y: 0.5, kind: "smooth", out: { x: 0.2, y: 0.1 } },
        { x: 1, y: 0.5, kind: "corner" },
      ],
      size,
    ),
  ).toEqual({ x: 20, y: 5 })
  expect(
    curveEndFrom(
      [
        { x: 0, y: 0.5, kind: "corner" },
        { x: 1, y: 0.5, kind: "smooth", in: { x: 0.8, y: 0.9 } },
      ],
      size,
    ),
  ).toEqual({ x: 80, y: 45 })
})

test("the minimap samples the curve and closes a closed curve", () => {
  const rect = { x: 10, y: 20, w: 100, h: 40 }
  const open = curveMinimapPoints([corner(0, 0), corner(1, 1)], "open", rect)
  const closed = curveMinimapPoints([corner(0, 0), corner(1, 0), corner(1, 1)], "closed", rect)
  expect(open.length).toBeGreaterThan(2)
  expect(closed.at(-1)).toEqual(closed[0])
})
