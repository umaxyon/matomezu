// クエスチョンの答えに画像を置いている間: ほかの問いへ移って戻っても 3 枚を超えて足せず、移っている間に置き終えた画像は、その間に書いた答えを消さずに足す。
// 置き終えるまでサブミットできず、答えに入れられなかった画像は訳をトーストで知らせる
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
  const { assetsHost, finishAll, failAll } = slowAssets()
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
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }))
  // 1 つ目の問いから、確かめの画面へ進む
  const review = () => {
    press("次へ")
    press("次へ")
  }
  const submittable = () => !(screen.getByRole("button", { name: "サブミット" }) as HTMLButtonElement).disabled
  // シートを変えた物が届く
  const receiveSheet = (change: object) =>
    act(() =>
      store.receive(
        { ...worldRows([BOOK]), settings: {}, records: { [ANSWER_SHEET.id]: { s1: { ...SHEET, ...change } } } },
        [],
      ),
    )
  // シートとクエスチョンが無くなった物が届く（ほかの窓でサブミットした）
  const receiveGone = () =>
    act(() =>
      store.receive(
        { ...worldRows([testBook("b1", "相談", [])]), settings: {}, records: { [ANSWER_SHEET.id]: {} } },
        [],
      ),
    )
  const toasts = () => store.state.getState().toasts.map(({ id: _id, ...toast }) => toast)
  return {
    store,
    area,
    paste,
    finishAll: () => act(finishAll),
    failAll: () => act(failAll),
    answers,
    page,
    review,
    submittable,
    receiveSheet,
    receiveGone,
    toasts,
  }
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

// 確かめの画面の、題が title の問いの行（問いの一覧の行にも同じ題があるので、行の右の語でも見分ける）
const row = (title: string) => screen.getByRole("button", { name: new RegExp(`${title}.*(答える|直す)`) })

const NOT_ADDED = "@matomezu/question:The image was not added to the answer"
const CONSULTS = [{ page: "p1", note: "n1", text: "どういう意味？", state: "asking" }]

test("置き終えるまでサブミットできず、置き終えると押せて、画像が答えに入っている", async () => {
  const { paste, finishAll, answers, review, submittable, toasts } = setup()
  paste(1)
  review()
  expect(submittable()).toBe(false)
  await finishAll()
  expect(submittable()).toBe(true)
  expect(answers().p1?.images).toHaveLength(1)
  expect(toasts()).toEqual([])
})

test("置いている間、その問いの行にだけ「画像を足しています…」と出し、置き終えると枚数に替わる", async () => {
  const { paste, finishAll, review } = setup()
  paste(1)
  review()
  expect(row("配置").textContent).toContain("画像を足しています…")
  expect(row("配置").textContent).not.toContain("答えていない")
  expect(row("名前").textContent).toContain("答えていない")
  expect(row("名前").textContent).not.toContain("画像を足しています…")
  await finishAll()
  expect(row("配置").textContent).toContain("画像 1 枚")
  expect(row("配置").textContent).not.toContain("画像を足しています…")
})

test("答えのある行では、「画像を足しています…」を答えのあとに出し、置けなければ消す", async () => {
  const { paste, failAll, review, receiveSheet } = setup()
  receiveSheet({ answers: { p1: { text: "左の列" } } })
  paste(1)
  review()
  expect(row("配置").textContent).toContain("「左の列」、画像を足しています…")
  await failAll()
  expect(row("配置").textContent).toContain("「左の列」")
  expect(row("配置").textContent).not.toContain("画像を足しています…")
})

test("確かめの画面にいる間に画像を置けなければ、訳をトーストで知らせ、サブミットできる", async () => {
  const { paste, failAll, review, submittable, toasts } = setup()
  paste(1)
  review()
  await failAll()
  expect(submittable()).toBe(true)
  expect(toasts()).toMatchObject([
    { kind: "warn", message: "@matomezu/base:{name} could not be added", params: { name: "shot.png" } },
  ])
})

test("問いを見ている間に置けなければ、訳は入力の下にだけ出す", async () => {
  const { paste, failAll, toasts } = setup()
  paste(1)
  await failAll()
  expect(screen.queryByText("shot.png を足せませんでした")).not.toBeNull()
  expect(toasts()).toEqual([])
})

test("問うた AI に相談している間に置き終えた画像は、足せなかった訳をトーストで知らせる", async () => {
  const { paste, finishAll, answers, receiveSheet, toasts } = setup()
  paste(1)
  receiveSheet({ consults: CONSULTS })
  await finishAll()
  expect(answers().p1).toBeUndefined()
  expect(toasts()).toEqual([
    {
      kind: "warn",
      message: NOT_ADDED,
      detail: { message: "@matomezu/question:🐦 You asked the AI. You can answer when it answers" },
    },
  ] as never)
})

test("AI が取り下げたあとに置き終えた画像は知らせ、答えずに閉じたあとなら知らせない", async () => {
  const withdrawn = setup()
  withdrawn.paste(1)
  withdrawn.receiveSheet({ state: "withdrawn" })
  await withdrawn.finishAll()
  expect(withdrawn.toasts()).toMatchObject([
    { message: NOT_ADDED, detail: { message: "@matomezu/question:Withdrawn by the AI" } },
  ])
  cleanup()
  const cancelled = setup()
  cancelled.paste(1)
  cancelled.receiveSheet({ state: "cancelled" })
  await cancelled.finishAll()
  expect(cancelled.toasts()).toEqual([])
})

test("シートが無くなったあとに置き終えた画像は、もう答えられないことをトーストで知らせる", async () => {
  const { paste, finishAll, receiveGone, toasts } = setup()
  paste(1)
  receiveGone()
  await finishAll()
  expect(toasts()).toMatchObject([
    { message: NOT_ADDED, detail: { message: "@matomezu/question:This question no longer takes answers" } },
  ])
})
