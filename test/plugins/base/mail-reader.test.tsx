// 郵便箱の画面の、開いた手紙: 本文の下に、コールアウト・スニペット・添えた画像をこの順に並べ、スニペットの［コピー］は文をそのまま写す
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen } from "@testing-library/react"
import { MAIL } from "../../../web/src/plugins/base/mail"
import type { Mail } from "../../../web/src/plugins/base/mail/mail"
import { MAILBOX_PICKED } from "../../../web/src/plugins/base/mail/states"
import { CONTROL_CENTER_SCREEN } from "../../../web/src/plugins/control-center/control-center"
import { SAMPLE_BOOKS } from "../../sample-books"
import { renderScreen } from "../../screen"
import { worldRows } from "../../support"

afterEach(cleanup)

// コントロールセンターは前に出していないので、隠れた物も数える
const COPY = { name: "コピー", hidden: true }

// 手紙 1 通（中身は props）を開いた郵便箱の画面を描く。写した文の並びを返す
function openLetter(props: object): readonly string[] {
  const copied: string[] = []
  const store = renderScreen({
    copyText: async text => {
      copied.push(text)
    },
  })
  const letter: Mail = {
    id: "a1",
    mail: "@matomezu/base:letter",
    senderKind: "ai",
    from: "claude",
    sentAt: "2026-11-24T00:00:00.000Z",
    props: { title: "知らせ", body: "本文です", ...props },
    order: 1,
  }
  act(() =>
    store.receive({ ...worldRows(SAMPLE_BOOKS), settings: {}, records: { [MAIL.id]: { [letter.id]: letter } } }, []),
  )
  const controlCenter = store.state.getState().window.screens.find(s => s.def === CONTROL_CENTER_SCREEN.id)!.id
  act(() => store.setPluginState(MAILBOX_PICKED.id, controlCenter, letter.id))
  return copied
}

test("本文・コールアウト・スニペット・画像の順に並ぶ", () => {
  openLetter({
    callouts: [{ kind: "warn", title: "気をつける所", text: "**先に**止める" }],
    snippets: [{ text: "ls", label: "貼る 1 行" }],
    images: ["a".repeat(64)],
  })
  const article = screen.getByText("気をつける所").closest("article")!
  const image = article.querySelector("img")!
  const inOrder = [screen.getByText("本文です"), screen.getByText("気をつける所"), screen.getByText("ls"), image]
  for (const [i, el] of inOrder.slice(1).entries())
    expect(inOrder[i]!.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.getByText("先に").closest("strong")).toBeTruthy()
  expect(screen.getByText("貼る 1 行")).toBeTruthy()
})

test("スニペットの［コピー］は、\\n も前後の空白もそのままの文を写す", async () => {
  const text = '  console.log("a\\nb")\nls '
  const copied = openLetter({ snippets: [{ text }] })
  await act(async () => fireEvent.click(screen.getByRole("button", COPY)))
  expect(copied).toEqual([text])
})

test("コールアウトもスニペットも無い手紙には、枠も［コピー］も出ない", () => {
  openLetter({})
  const article = screen.getByText("本文です").closest("article")!
  expect(article.querySelectorAll("section")).toHaveLength(0)
  expect(screen.queryByRole("button", COPY)).toBeNull()
})
