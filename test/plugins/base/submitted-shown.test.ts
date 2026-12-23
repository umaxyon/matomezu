// サブミットした直後の ✓ を消すか: 消えたクエスチョンのページの間は残し、そのあと初めて見せたページを覚え、ページが替わったら消す
import { expect, test } from "bun:test"
import { NO_RECORD } from "../../../web/src/core/records"
import type { AnswerSheet } from "../../../web/src/plugins/base/answer-sheet/sheet"
import { NOT_SEEN, resendOf, submittedShownNext } from "../../../web/src/plugins/base/answer-sheet/submitted"

const fresh = { stage: "submitted" as const, receipt: "s1", gone: ["p1", "p2"], seen: NOT_SEEN }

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

test("断られたら、戻ったクエスチョンのページを覚え、そこから替わったら消す", () => {
  const refused = { ...fresh, stage: "refused" as const }
  expect(submittedShownNext(refused, "p3")).toBe(refused) // まだ戻っていない
  const back = submittedShownNext(refused, "p1")
  expect(back).toEqual({ ...refused, seen: "p1" })
  if (back === "clear") throw new Error("unreachable")
  expect(submittedShownNext(back, "p1")).toBe(back)
  expect(submittedShownNext(back, "p3")).toBe("clear")
})

test("送り直せるのは、シートが答えを待っていて、問うたワークルームが在るときだけ", () => {
  const sheet: Pick<AnswerSheet, "state" | "consults"> = { state: "answering", consults: [] }
  const now = { receipt: false, sheet, workroom: true }
  expect(resendOf("refused", now)).toBe("again")
  expect(resendOf("recheck", now)).toBe("recheck")
  expect(resendOf("refused", { ...now, workroom: false })).toBe("no-workroom")
  expect(resendOf("refused", { ...now, sheet: { ...sheet, state: "withdrawn" } })).toBe("not-asked")
  expect(resendOf("refused", { ...now, sheet: NO_RECORD })).toBe("not-asked")
  // 答えだけが届かず、控えが残っていれば、受け取られていた
  expect(resendOf("refused", { ...now, sheet: NO_RECORD, receipt: true })).toBe("received")
})
