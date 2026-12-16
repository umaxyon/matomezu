// クエスチョンの「前回の回答」: 同じワーカーブックで一番あとにサブミットした物を、チケットスクリーンの右の枠で開く。広いときの問いの並びの下と、狭いときの問いの上の行に置く（どちらを見せるかは CSS）。
// サブミットした物が無いとき・作業に結ばないブックでは出さない。上下に分けて出るのは e2e（ticket-screen.spec.ts）
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { HOME_ID } from "../../../../web/src/core/folders"
import { BUILTIN_CONTROL_CENTER } from "../../../../web/src/plugins"
import { ANSWER_RECEIPT, ANSWER_SHEET } from "../../../../web/src/plugins/base"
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

const receipt = (id: string, title: string, submittedAt: string, book = "b1") => ({
  id,
  book,
  title,
  workroom: "r1",
  answers: {},
  sent: [],
  pages: [],
  openedAt: AT,
  submittedAt,
})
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
function setup({ worker, receipts }: { worker: boolean; receipts: readonly { id: string }[] }) {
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
    [ANSWER_RECEIPT.id]: Object.fromEntries(receipts.map(r => [r.id, r])),
    [TICKET]: { t1: ticket },
    [PROJECT]: { p1: project },
  }
  act(() => store.receive({ pages: rows.pages, folders, settings: {}, records }, []))
  showFirstBook(store)
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  return store
}

const links = () => screen.queryAllByRole("button", { name: "前回の回答" })

test("一番あとにサブミットした物の名前を札に持ち、押すとチケットを開いて右にその回答を出す", () => {
  const store = setup({
    worker: true,
    receipts: [
      receipt("old", "古い相談", "2026-12-01T00:00:00.000Z"),
      receipt("new", "新しい相談", "2026-12-03T00:00:00.000Z"),
      receipt("mid", "間の相談", "2026-12-02T00:00:00.000Z"),
      receipt("other", "ほかのチケットの相談", "2026-12-04T00:00:00.000Z", "b2"),
    ],
  })
  expect(links().map(l => l.title)).toEqual(["新しい相談", "新しい相談"])
  expect(screen.getByRole("navigation", { name: "問い" }).contains(links()[0] as HTMLElement)).toBe(true)
  act(() => {
    fireEvent.click(links()[0] as HTMLElement)
  })
  const opened = store.state.getState().window.screens.find(s => s.def === "@matomezu/taskboard:ticket-screen")
  expect(opened?.props).toEqual({ ticket: "t1" })
  expect(screen.getByRole("region", { name: "クエスチョン" }).textContent).toContain("新しい相談")
})

test("サブミットした物が無ければ出さない", () => {
  setup({ worker: true, receipts: [] })
  expect(links()).toEqual([])
})

test("作業に結ばないブックでは、サブミットした物があっても出さない", () => {
  setup({ worker: false, receipts: [receipt("new", "新しい相談", AT)] })
  expect(links()).toEqual([])
})
