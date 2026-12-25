// アンサー控えの写しの版の移し替え: 写したページを今の定義の版へ移し替え、そのページの答えも、ページのタイプの答えの migrate で今の版の形にする（sent は直さない）
import { expect, test } from "bun:test"
import type { CoreCatalog } from "../../../web/src/core/core-catalog"
import { matchPageCopies } from "../../../web/src/core/records"
import { ANSWER_RECEIPT } from "../../../web/src/plugins/base/answer-sheet"
import { CORE_CATALOG } from "../../support"

const QUESTION = "@matomezu/question:question"

// クエスチョンのタイプを版 2 にした機能台帳（ページはそのまま、答えには moved を足す）
function catalogV2(answer: (a: unknown) => unknown = a => ({ ...(a as object), moved: true })): CoreCatalog {
  const question = CORE_CATALOG.pageTypes.get(QUESTION)!
  return {
    ...CORE_CATALOG,
    pageTypes: new Map(CORE_CATALOG.pageTypes).set(QUESTION, {
      ...question,
      version: 2,
      migrate: { 1: (p: unknown) => p },
      answer: { ...question.answer!, migrate: { 1: answer } },
    }),
  } as CoreCatalog
}

const page = (id: string, extra: object = {}) => ({
  kind: "page",
  id,
  type: QUESTION,
  title: "Q",
  paper: "@matomezu/base:a4",
  orientation: "portrait",
  question: "どうしますか",
  choices: {
    pick: "one",
    options: [
      { id: "c1", label: "A" },
      { id: "c2", label: "B" },
    ],
  },
  ...extra,
})

const receipt = (pages: object[]) => ({
  id: "r1",
  book: "b1",
  title: "Q",
  workroom: "w1",
  answers: { q1: { chosen: ["c1"] }, q2: { chosen: ["c2"] } },
  sent: [{ page: "q1", title: "Q", answer: { chosen: [{ id: "c1", label: "A" }] } }],
  pages,
  openedAt: "t",
  submittedAt: "t",
})

test("写しを移し替えたページの答えは今の版の形にし、移し替えなかった写しの答えと sent はそのまま", () => {
  const catalog = catalogV2()
  const newer = page("q2", { defVersions: { [QUESTION]: 3 } })
  const done = matchPageCopies(catalog, ANSWER_RECEIPT.id, { r1: receipt([page("q1"), newer]) })
  expect(done.migrated).toHaveLength(1)
  const r = done.migrated[0]!.record as ReturnType<typeof receipt>
  expect(r.pages[0]).toMatchObject({ id: "q1", defVersions: { [QUESTION]: 2 } })
  expect(r.pages[1]).toEqual(newer)
  expect(r.answers as unknown).toEqual({ q1: { chosen: ["c1"], moved: true }, q2: { chosen: ["c2"] } })
  expect(r.sent).toEqual(receipt([]).sent)
  expect(done.warnings.map(w => [w.code, w.params?.pages])).toEqual([["W043", "1"]])
})

test("答えの migrate が受けた答えを書き換えて投げても、控えは元のまま", () => {
  const catalog = catalogV2(a => {
    ;(a as { chosen: string[] }).chosen.length = 0
    throw new Error("boom")
  })
  const saved = receipt([page("q1")])
  const done = matchPageCopies(catalog, ANSWER_RECEIPT.id, { r1: saved })
  expect(done.migrated).toEqual([])
  expect(done.warnings.map(w => w.code)).toEqual(["W043"])
  expect(saved).toEqual(receipt([page("q1")]))
})
