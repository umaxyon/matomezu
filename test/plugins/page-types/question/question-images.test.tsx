// クエスチョンの答えに画像を置いている間: ほかの問いへ移って戻っても 3 枚を超えて足せず、移っている間に置き終えた画像は、その間に書いた答えを消さずに足す
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { BUILTIN_CONTROL_CENTER } from "../../../../web/src/plugins"
import { ANSWER_SHEET } from "../../../../web/src/plugins/base"
import { QUESTION } from "../../../../web/src/plugins/page-types/question/question"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../../web/src/plugins/ui"
import { createMatomezu } from "../../../../web/src/store/create"
import { MatomezuProvider } from "../../../../web/src/ui/store-context"
import { WindowRoot } from "../../../../web/src/ui/WindowRoot"
import { pasteImages, slowAssets } from "../../../image-putting"
import { testBinder, testBook, testPage } from "../../../lineup"
import { showFirstBook, worldRows } from "../../../support"

afterEach(cleanup)

const question = (id: string, title: string) =>
  testPage(QUESTION.id, id, { title, orientation: "portrait", question: `${title}は？` } as never)
const BOOK = testBook("b1", "相談", [
  testBinder("q1", "クエスチョン", QUESTION.id, question("p1", "配置"), question("p2", "名前")),
])
const SHEET = {
  id: "s1",
  book: "b1",
  binder: "q1",
  pageType: QUESTION.id,
  workroom: "r1",
  state: "answering",
  answers: {},
  openedAt: "2026-11-30T00:00:00.000Z",
}

// 1 つ目の問いを開く。画像は finishAll を呼ぶまで置き終えない
function setup() {
  const { assetsHost, finishAll } = slowAssets()
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI, assetsHost })
  act(() => store.receive({ ...worldRows([BOOK]), settings: {}, records: { [ANSWER_SHEET.id]: { s1: SHEET } } }, []))
  showFirstBook(store)
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  const area = () => screen.getByRole("textbox", { name: "ほかの答え・補足" })
  const paste = (count: number) => pasteImages(area(), count)
  const answers = () => {
    const sheet = store.state.getState().records[ANSWER_SHEET.id]?.s1 as {
      answers: Record<string, { text?: string; images?: readonly string[] }>
    }
    return sheet.answers
  }
  const page = (id: string) => act(() => store.actions.openPage("s1", id))
  return { store, area, paste, finishAll: () => act(finishAll), answers, page }
}

test("置いている途中でほかの問いへ移って戻っても、3 枚を超えて足せない", async () => {
  const { paste, finishAll, answers, page } = setup()
  paste(3)
  page("p2")
  page("p1")
  paste(3)
  expect(screen.queryByText("画像は 3 枚までです")).not.toBeNull()
  await finishAll()
  expect(answers().p1?.images).toHaveLength(3)
})

test("移って戻ってから書いた文は、移る前に置き始めた画像を置き終えても消えない", async () => {
  const { area, paste, finishAll, answers, page } = setup()
  paste(1)
  page("p2")
  page("p1")
  fireEvent.change(area(), { target: { value: "左の上" } })
  fireEvent.blur(area())
  await finishAll()
  expect(answers().p1).toMatchObject({ text: "左の上" })
  expect(answers().p1?.images).toHaveLength(1)
})

test("ほかの問いを見ている間に置き終えた画像は、置き始めた問いの答えに足す", async () => {
  const { paste, finishAll, answers, page } = setup()
  paste(1)
  page("p2")
  await finishAll()
  expect(answers().p1?.images).toHaveLength(1)
  expect(answers().p2).toBeUndefined()
})

test("書いている途中の文は、画像を置き終えても入力にも書きかけ置き場にも残る", async () => {
  const { store, area, paste, finishAll, answers, page } = setup()
  paste(1)
  page("p2")
  page("p1")
  fireEvent.change(area(), { target: { value: "書きかけ" } })
  await finishAll()
  expect(answers().p1?.images).toHaveLength(1)
  expect((area() as HTMLTextAreaElement).value).toBe("書きかけ")
  expect(store.unfinishedToCarry().map(u => u.text)).toEqual(["書きかけ"])
})
