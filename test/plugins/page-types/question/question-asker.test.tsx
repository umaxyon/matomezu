// クエスチョンの左上（問いの並びの上）に、問うた AI の鳥と、クエスチョンの在るワーカーブックの作業の名前（チケットなら番号）を出す。
// 乗せるとワークルームの名前。問うたワークルームが無ければ鳥を、ワーカーブックでなければ名前を出さない
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, render, screen, within } from "@testing-library/react"
import { HOME_ID } from "../../../../web/src/core/folders"
import { BUILTIN_CONTROL_CENTER } from "../../../../web/src/plugins"
import { ANSWER_SHEET } from "../../../../web/src/plugins/base"
import { WORKROOM } from "../../../../web/src/plugins/base/participant/workroom"
import { QUESTION as QUESTION_TYPE } from "../../../../web/src/plugins/page-types/question/question"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../../web/src/plugins/ui"
import { createMatomezu } from "../../../../web/src/store/create"
import { MatomezuProvider } from "../../../../web/src/ui/store-context"
import { WindowRoot } from "../../../../web/src/ui/WindowRoot"
import { YARD } from "../../../backyard"
import { testBinder, testBook, testPage } from "../../../lineup"
import { showFirstBook, worldRows } from "../../../support"
import { fullProject } from "../../../taskboard-fixtures"

afterEach(cleanup)

const QUESTION = QUESTION_TYPE.id
const SHEET = ANSWER_SHEET.id
const TICKET = "@matomezu/taskboard:ticket"
const PROJECT = "@matomezu/taskboard:project"
const AT = "2026-11-30T00:00:00.000Z"

const page = testPage(QUESTION, "p1", { title: "配置", orientation: "portrait", question: "どちらに？" } as never)
const BOOK = testBook("b1", "M-0324", [testBinder("q1", "クエスチョン", QUESTION, page)])

const room = { id: "r1", name: "sub7_desk", bird: "@matomezu/base:bird-kind-inko", createdAt: AT }
const sheet = {
  id: "s1",
  book: "b1",
  binder: "q1",
  pageType: "@matomezu/question:question",
  workroom: "r1",
  state: "answering",
  answers: {},
  openedAt: AT,
}
const ticket = {
  id: "t1",
  project: "p1",
  number: 324,
  name: "クエスチョンの左上",
  body: "",
  lane: "todo",
  tags: [],
  priority: "medium",
  volume: "none",
  assignees: ["r1"],
  createdAt: AT,
  createdBy: { kind: "user" },
  updatedAt: AT,
}
const project = fullProject({ id: "p1", name: "matomezu", prefix: "M-" })

// worker: ブック b1 をチケット t1 のワーカーブックとして tickets-history に置く（でなければ書庫の家に置く）
function setup({ worker, rooms }: { worker: boolean; rooms: boolean }) {
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI })
  const rows = worldRows([BOOK])
  const folders = worker
    ? [
        ...rows.folders.map(f => ((f as { id: string }).id === HOME_ID ? { ...(f as object), lineup: [] } : f)),
        {
          folderRole: "backyard",
          id: YARD,
          backyard: "@matomezu/base:tickets-history",
          lineup: [{ kind: "book", id: "b1", workKey: { subject: TICKET, id: "t1" } }],
        },
      ]
    : rows.folders
  const records = {
    [SHEET]: { s1: sheet },
    ...(rooms ? { [WORKROOM.id]: { r1: room } } : {}),
    [TICKET]: { t1: ticket },
    [PROJECT]: { p1: project },
  }
  act(() => store.receive({ pages: rows.pages, folders, settings: {}, records }, []))
  showFirstBook(store)
  const { container } = render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  return container
}

test("問いの並びの上に、問うた AI の鳥とチケットの番号を出し、乗せるとワークルームの名前", () => {
  const container = setup({ worker: true, rooms: true })
  const outline = screen.getByRole("navigation", { name: "問い" })
  const asker = outline.querySelector("[data-question-asker]")
  expect(asker).not.toBeNull()
  expect(asker?.getAttribute("title")).toBe("sub7_desk")
  expect(within(asker as HTMLElement).getByText("M-0324")).toBeTruthy()
  expect(asker?.querySelector("[aria-hidden]")).not.toBeNull()
  // 問いの一覧には題を出さない
  expect(asker?.textContent).toBe("M-0324")
  // 問いの上の行にも置き、番号のあとにチケットの題を同じ字の並びで続ける（広いときは、この行の鳥を CSS で隠す）
  const all = container.querySelectorAll("[data-question-asker]")
  expect(all.length).toBe(2)
  const head = [...all].find(a => !outline.contains(a))
  expect(head?.textContent).toBe("M-0324 クエスチョンの左上")
  expect(head?.querySelectorAll("span").length).toBeGreaterThan(1)
})

test("問うたワークルームが無ければ鳥を出さず、番号だけ", () => {
  setup({ worker: true, rooms: false })
  const asker = screen.getByRole("navigation", { name: "問い" }).querySelector("[data-question-asker]")
  expect(asker?.getAttribute("title")).toBeNull()
  expect(asker?.textContent).toBe("M-0324")
})

test("ワーカーブックでなければ番号を出さず、鳥だけ", () => {
  setup({ worker: false, rooms: true })
  const asker = screen.getByRole("navigation", { name: "問い" }).querySelector("[data-question-asker]")
  expect(asker?.getAttribute("title")).toBe("sub7_desk")
  expect(asker?.textContent).toBe("")
})
