// サブミットした直後の ✓ を消すか: 消えたクエスチョンのページの間は残し、そのあと初めて見せたページを覚え、ページが替わったら消す
import { expect, test } from "bun:test"
import { NOT_SEEN, submittedShownNext } from "../../../web/src/plugins/base/answer-sheet/submitted"

const fresh = { receipt: "s1", gone: ["p1", "p2"], seen: NOT_SEEN }

test("消えたクエスチョンのページを見せている間は、そのまま残す", () => {
  expect(submittedShownNext(fresh, "p1")).toBe(fresh)
})

test("消えたあと初めて見せたページを覚え、同じページの間は残し、替わったら消す", () => {
  const seen = submittedShownNext(fresh, "p3")
  expect(seen).toEqual({ ...fresh, seen: "p3" })
  if (seen === "clear") throw new Error("unreachable")
  expect(submittedShownNext(seen, "p3")).toBe(seen)
  expect(submittedShownNext(seen, "p4")).toBe("clear")
})
