// つまみのドラッグで並べ替える行（taskboard/reorder/useGripDrag.tsx と over-row.ts）: ポインタのイベントで、離した所の行へ動かすこと
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { overRow } from "../../../web/src/plugins/taskboard/reorder/over-row"
import { useGripDrag } from "../../../web/src/plugins/taskboard/reorder/useGripDrag"

afterEach(cleanup)

const ROW = 30 // 行の高さ（行 a は 0〜30、b は 30〜60）

function Rows({
  onMove,
  onClick = () => {},
}: {
  onMove: (dragging: string, over: string) => void
  onClick?: () => void
}) {
  const order = ["a", "b"]
  const { dragRowProps, gripProps, ghost } = useGripDrag(onMove, order, id => `name ${id}`)
  return (
    <ul>
      {order.map((id, i) => (
        // biome-ignore lint/a11y/useKeyWithClickEvents: 行に click が渡ったかだけを数える
        <li
          key={id}
          data-testid={id}
          ref={el => {
            if (el) el.getBoundingClientRect = () => new DOMRect(0, i * ROW, 200, ROW)
          }}
          onClick={onClick}
          {...dragRowProps(id)}
        >
          <span data-testid={`grip-${id}`} {...gripProps(id)} />
          <span>{id}</span>
        </li>
      ))}
      {ghost}
    </ul>
  )
}

const press = (el: HTMLElement, y: number) =>
  fireEvent.pointerDown(el, { button: 0, pointerId: 1, clientX: 10, clientY: y })
const move = (el: HTMLElement, y: number) => fireEvent.pointerMove(el, { pointerId: 1, clientX: 10, clientY: y })

test("つまんで、ほかの行の上まで動かして離すと、その行へ動かす。ドラッグ中は名前の写しが付いてきて、入る側の辺に印が出る", () => {
  const moves: [string, string][] = []
  render(<Rows onMove={(d, o) => moves.push([d, o])} />)
  const grip = screen.getByTestId("grip-b")
  press(grip, 45)
  move(grip, 10)
  expect(screen.getByText("name b")).toBeTruthy()
  expect(screen.getByTestId("a").dataset.drop).toBe("before")
  expect(screen.getByTestId("b").dataset.dragging).toBe("true")
  fireEvent.pointerUp(grip, { pointerId: 1 })
  expect(moves).toEqual([["b", "a"]])
  expect(screen.queryByText("name b")).toBeNull()
})

test("少ししか動かさずに離したとき、並びの外で離したとき、取り消されたときは動かさない", () => {
  const moves: [string, string][] = []
  render(<Rows onMove={(d, o) => moves.push([d, o])} />)
  const grip = screen.getByTestId("grip-b")
  press(grip, 45)
  move(grip, 43)
  fireEvent.pointerUp(grip, { pointerId: 1 })
  press(grip, 45)
  move(grip, 300)
  fireEvent.pointerUp(grip, { pointerId: 1 })
  press(grip, 45)
  move(grip, 10)
  fireEvent.pointerCancel(grip, { pointerId: 1 })
  expect(moves).toEqual([])
})

test("ポインタの所の行は、並びの向きで含む行、すき間なら近い方の行。並びの外なら無い", () => {
  const rows = [
    { id: "a", box: { left: 0, right: 100, top: 0, bottom: 30 } },
    { id: "b", box: { left: 0, right: 100, top: 40, bottom: 70 } },
  ]
  expect(overRow(rows, { x: 50, y: 10 }, "y", 24)).toBe("a")
  expect(overRow(rows, { x: 50, y: 37 }, "y", 24)).toBe("b")
  expect(overRow(rows, { x: 110, y: 50 }, "y", 24)).toBe("b")
  expect(overRow(rows, { x: 50, y: 200 }, "y", 24)).toBeNull()
  expect(overRow([], { x: 0, y: 0 }, "y", 24)).toBeNull()
})

test("ドラッグのあとの click は、行に渡さない（押しただけなら渡す）", async () => {
  let clicks = 0
  render(<Rows onMove={() => {}} onClick={() => clicks++} />)
  const grip = screen.getByTestId("grip-b")
  press(grip, 45)
  move(grip, 10)
  fireEvent.pointerUp(grip, { pointerId: 1 })
  fireEvent.click(grip)
  await new Promise(r => setTimeout(r))
  press(grip, 45)
  fireEvent.pointerUp(grip, { pointerId: 1 })
  fireEvent.click(grip)
  expect(clicks).toBe(1)
})

test("Escape か、捕まえを失うと取り消す（離しても動かさず、写しも消える）", () => {
  const moves: [string, string][] = []
  render(<Rows onMove={(d, o) => moves.push([d, o])} />)
  const grip = screen.getByTestId("grip-b")
  press(grip, 45)
  move(grip, 10)
  fireEvent.keyDown(window, { key: "Escape" })
  expect(screen.queryByText("name b")).toBeNull()
  move(grip, 12)
  fireEvent.pointerUp(grip, { pointerId: 1 })
  press(grip, 45)
  move(grip, 10)
  fireEvent.lostPointerCapture(grip, { pointerId: 1 })
  expect(screen.queryByText("name b")).toBeNull()
  fireEvent.pointerUp(grip, { pointerId: 1 })
  expect(moves).toEqual([])
})
