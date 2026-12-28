// 常駐から受けたレコードの表（host-client/record-rows.ts）: 名乗りの答え・知らせ・読み直しが、どの順で届いても古い物に戻さない
import { expect, test } from "bun:test"
import { unheldRecordOf } from "../../web/src/core/held-records"
import { createRecordRows } from "../../web/src/host-client/record-rows"

const K = "@ex/p:note"
const REF = { subject: K, id: "n1" }
const LATER = { fields: ["body"] }
const whole = (lane: string, body = "long") => ({ id: "n1", lane, body })
const light = (lane: string) => unheldRecordOf(LATER, whole(lane))
const made = () => {
  const rows = createRecordRows((_, r) => unheldRecordOf(LATER, r as Record<string, unknown>))
  rows.read({ [K]: { n1: light("a") } })
  const now = () => rows.all()[K]?.n1
  const answer = (record: unknown, version: number) => rows.held([REF], [{ ...REF, record, version }], true)
  const changed = (record: unknown, version: number) => rows.changed([{ ...REF, record, version }])
  return { rows, now, answer, changed }
}

test("名乗りの答えで中身を持ち、名乗りをやめたら抜いた行に戻す", () => {
  const { rows, now, answer } = made()
  answer(whole("a"), 1)
  expect(now()).toEqual(whole("a"))
  rows.held([], [], true)
  expect(now()).toEqual(light("a"))
})

test("名乗りの答えの後に届いた、答えと同じ版の抜いた行では戻さず、新しい版なら替える", () => {
  const { now, answer, changed } = made()
  answer(whole("b"), 2)
  changed(light("b"), 2)
  expect(now()).toEqual(whole("b"))
  changed(whole("c"), 3)
  expect(now()).toEqual(whole("c"))
})

test("知らせより古い名乗りの答えは当てない。消えたレコードは、遅れた答えで戻さない", () => {
  const { now, answer, changed } = made()
  changed(whole("c"), 3)
  answer(whole("b"), 2)
  expect(now()).toEqual(whole("c"))
  changed("removed", 0)
  answer(whole("c"), 3)
  expect(now()).toBeUndefined()
  // 元に戻して、同じ id で作り直した
  changed(whole("d"), 1)
  expect(now()).toEqual(whole("d"))
})

test("名乗りより先に作られた読みの抜いた行では、同じ中身なら戻さず、変わっていれば替える", () => {
  const { rows, now, answer } = made()
  answer(whole("a"), 1)
  rows.read({ [K]: { n1: light("a") } })
  expect(now()).toEqual(whole("a"))
  rows.read({ [K]: { n1: light("z") } })
  expect(now()).toEqual(light("z"))
  rows.read({ [K]: {} })
  expect(now()).toBeUndefined()
})

test("答えを待つ間に頼む物が変わったら、手放した物も次の答えまで持つ", () => {
  const { rows, now, answer } = made()
  answer(whole("a"), 1)
  rows.held([], [], false)
  expect(now()).toEqual(whole("a"))
  expect(rows.named()).toEqual([REF])
  rows.held([], [], true)
  expect(now()).toEqual(light("a"))
})

test("切れている間に消えて作り直されたレコードは、読み直したあとの答えの版が小さくても、中身を持つ", () => {
  const { rows, now, answer, changed } = made()
  answer(whole("a"), 9)
  changed("removed", 0)
  rows.read({ [K]: { n1: light("b") } })
  answer(whole("b"), 1)
  expect(now()).toEqual(whole("b"))
})
