// つまみのドラッグで並べ替える行（taskboard/reorder/useGripDrag.tsx）: 行がドラッグの離し先になること
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useGripDrag } from "../../../web/src/plugins/taskboard/reorder/useGripDrag"

afterEach(cleanup)

function Rows({ onMove }: { onMove: (dragging: string, over: string) => void }) {
  const order = ["a", "b"]
  const { dragRowProps, gripProps } = useGripDrag(onMove, order)
  return (
    <ul>
      {order.map(id => (
        <li key={id} data-testid={id} {...dragRowProps(id)}>
          <span data-testid={`grip-${id}`} {...gripProps(id)} />
          <span data-testid={`name-${id}`}>{id}</span>
        </li>
      ))}
    </ul>
  )
}

test("行は dragenter も dragover も断り（preventDefault）、離し先になる。行の縁（中の物でなく行そのもの）に入っても離せる", () => {
  const moves: [string, string][] = []
  render(<Rows onMove={(d, o) => moves.push([d, o])} />)
  fireEvent.pointerDown(screen.getByTestId("grip-b"))
  fireEvent.dragStart(screen.getByTestId("b"))
  // Safari は、dragenter を断らない要素を離し先にせず、そこで離しても drop を出さない
  expect(fireEvent.dragEnter(screen.getByTestId("a"))).toBe(false)
  expect(fireEvent.dragOver(screen.getByTestId("a"))).toBe(false)
  fireEvent.drop(screen.getByTestId("a"))
  expect(moves).toEqual([["b", "a"]])
})
