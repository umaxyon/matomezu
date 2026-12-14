// 選ぶ吹き出し（ChoiceBubble）は、開いたときに点の所にあった物が、中を切る祖先のスクロールで見える範囲から外れたら閉じる
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"
import { ChoiceBubble } from "../../../web/src/plugins/base/utils/ChoiceBubble"

afterEach(cleanup)

const rect = (top: number, bottom: number) =>
  ({ left: 0, right: 200, top, bottom, width: 200, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect

// 高さ 100 のスクロールする入れ物の中の行（行の位置は rowAt で変える）
function setup() {
  const list = document.createElement("div")
  list.style.overflowY = "auto"
  list.getBoundingClientRect = () => rect(0, 100)
  Object.defineProperty(list, "clientWidth", { value: 200 })
  Object.defineProperty(list, "clientHeight", { value: 100 })
  const row = document.createElement("button")
  list.append(row)
  document.body.append(list)
  let at = rect(10, 30)
  row.getBoundingClientRect = () => at
  const was = document.elementFromPoint
  document.elementFromPoint = () => row
  const closes: string[] = []
  render(
    <ChoiceBubble
      at={{ x: 0, y: 30, above: 10 }}
      choices={[{ label: "開く", onPick: () => {} }]}
      onClose={() => closes.push("closed")}
    />,
  )
  document.elementFromPoint = was
  return {
    closes,
    scrollTo: (top: number, bottom: number) => {
      at = rect(top, bottom)
      fireEvent.scroll(list)
    },
    done: () => list.remove(),
  }
}

test("点の所の行が見える間はスクロールしても閉じず、見える範囲から外れたら閉じる", () => {
  const { closes, scrollTo, done } = setup()
  scrollTo(-10, 10)
  expect(closes).toEqual([])
  scrollTo(-40, -20)
  expect(closes).toEqual(["closed"])
  done()
})
