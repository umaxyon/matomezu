// ランドマークの準備: presentLandmark は、入れ物が窓の中で見えている 1 つの準備だけを呼び、離すときに戻す（keep なら残す）。
// putForLandmark は、入れた値のままのときだけ前の値に戻す。入れ物が外れた準備は呼ばない
import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"
import { presentLandmark, useLandmarkPrepare } from "../../../web/src/plugins/base/landmark/landmarks"
import { putForLandmark } from "../../../web/src/plugins/base/landmark/prepared-value"

afterEach(cleanup)

const NAME = "@acme/test:thing"

// 見えている入れ物（大きさを持たせる）か、隠れた入れ物
function Holder({ shown, calls }: { shown: boolean; calls: string[] }) {
  const ref = useLandmarkPrepare<HTMLDivElement>(NAME, () => {
    calls.push(shown ? "shown" : "hidden")
    return () => calls.push(shown ? "shown back" : "hidden back")
  })
  return (
    <div
      ref={el => {
        if (el && shown) el.getBoundingClientRect = () => new DOMRect(0, 0, 10, 10)
        ref(el)
      }}
    />
  )
}

test("見えている入れ物の準備だけを呼び、離すと戻す。keep なら戻さない", () => {
  const calls: string[] = []
  render(
    <>
      <Holder shown={false} calls={calls} />
      <Holder shown calls={calls} />
    </>,
  )
  presentLandmark(NAME).release(false)
  presentLandmark(NAME).release(true)
  expect(calls).toEqual(["shown", "shown back", "shown"])
})

test("準備がまだ 1 つも登録されていなければ、描かれて同じ所に落ち着くのを待って呼ぶ。待つ間に離したら呼ばない", async () => {
  const frames = async () => {
    for (let i = 0; i < 8; i++) await new Promise(done => requestAnimationFrame(done))
  }
  const calls: string[] = []
  const { release, waiting } = presentLandmark(NAME)
  render(<Holder shown calls={calls} />)
  expect(waiting()).toBe(true)
  await frames()
  expect(calls).toEqual(["shown"])
  expect(waiting()).toBe(false)
  release(false)
  expect(calls).toEqual(["shown", "shown back"])
  cleanup()
  presentLandmark(NAME).release(false)
  render(<Holder shown calls={calls} />)
  await frames()
  expect(calls).toEqual(["shown", "shown back"])
})

test("入れ物が外れた準備は呼ばない", () => {
  const calls: string[] = []
  const { unmount } = render(<Holder shown calls={calls} />)
  unmount()
  presentLandmark(NAME).release(false)
  expect(calls).toEqual([])
})

test("putForLandmark は、入れた値のままのときだけ前の値に戻す", () => {
  let value = "a"
  const read = () => value
  const set = (to: string) => {
    value = to
  }
  putForLandmark(read, set, "b")()
  expect(value).toBe("a")
  const restore = putForLandmark(read, set, "b")
  value = "c"
  restore()
  expect(value).toBe("c")
})
