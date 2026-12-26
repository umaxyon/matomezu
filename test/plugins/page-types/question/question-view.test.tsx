// クエスチョンのビュー: 答えているシートがあれば、選択肢を押すと答えがシートに貯まり、［次へ］で次の問いへ、最後の問いのあとは答えを確かめる画面になる。
// 答えていない問いは「答えていない」と出し、［答えずに閉じる］でシートを閉じると、読むだけの画面に戻る。シートが無ければ「まだ問われていません」と出し、押せない
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import type { Unfinished } from "../../../../web/src/core/unfinished"
import { BUILTIN_CONTROL_CENTER } from "../../../../web/src/plugins"
import { ANSWER_RECEIPT, ANSWER_SHEET } from "../../../../web/src/plugins/base"
import { WORKROOM } from "../../../../web/src/plugins/base/participant/workroom"
import { QUESTION as QUESTION_TYPE } from "../../../../web/src/plugins/page-types/question/question"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../../web/src/plugins/ui"
import { createMatomezu } from "../../../../web/src/store/create"
import type { StoreOptions } from "../../../../web/src/store/options"
import { MatomezuProvider } from "../../../../web/src/ui/store-context"
import { WindowRoot } from "../../../../web/src/ui/WindowRoot"
import { testBinder, testBook, testPage } from "../../../lineup"
import { showFirstBook, worldRows } from "../../../support"

afterEach(cleanup)

const QUESTION = QUESTION_TYPE.id
const SHEET = ANSWER_SHEET.id
const AT = "2026-11-30T00:00:00.000Z"

const first = testPage(QUESTION, "p1", {
  title: "配置",
  orientation: "portrait",
  question: "一覧の列はどちらに？",
  choices: {
    pick: "one",
    options: [
      { id: "o1", label: "左" },
      { id: "o2", label: "右", recommended: true },
    ],
  },
} as never)
const second = testPage(QUESTION, "p2", {
  title: "名前",
  orientation: "portrait",
  question: "この物の名前は？",
} as never)
const BOOK = testBook("b1", "相談", [testBinder("q1", "クエスチョン", QUESTION, first, second)])

function setup(
  sheets: Record<string, object>,
  book = BOOK,
  copyText?: (text: string) => Promise<void>,
  unfinished?: readonly Unfinished[],
  receipts: Record<string, object> = {},
  rooms: Record<string, object> = {},
  observe?: StoreOptions["observe"],
) {
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    plugins: BUILTIN_UI,
    ...(copyText ? { copyText } : {}),
    ...(unfinished ? { unfinished } : {}),
    ...(observe ? { observe } : {}),
  })
  act(() =>
    store.receive(
      {
        ...worldRows([book]),
        settings: {},
        records: { [SHEET]: sheets, [ANSWER_RECEIPT.id]: receipts, [WORKROOM.id]: rooms },
      },
      [],
    ),
  )
  showFirstBook(store)
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  const sheet = () => store.state.getState().records[SHEET]?.s1 as { state: string; answers: Record<string, unknown> }
  const open = (binder: string) => act(() => store.actions.openDialog("s1", "@matomezu/base:binder-delete", { binder }))
  const openPage = (page: string) => act(() => store.actions.openDialog("s1", "@matomezu/base:page-delete", { page }))
  return { sheet, open, openPage, store }
}

const ROOMS = { r1: { id: "r1", name: "sub7_desk", bird: "@matomezu/base:bird-kind-inko", createdAt: AT } }

const answering = {
  s1: {
    id: "s1",
    book: "b1",
    binder: "q1",
    pageType: "@matomezu/question:question",
    workroom: "r1",
    state: "answering",
    answers: {},
    openedAt: AT,
  },
}

test("選択肢を押すと答えがシートに貯まり、［次へ］で次の問い、最後の問いのあとは答えを確かめる画面。［答えずに閉じる］で閉じる", () => {
  const { sheet } = setup(answering)
  expect(screen.getByText("一覧の列はどちらに？")).toBeTruthy()
  expect(screen.getByText("1 / 2")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: /右/ }))
  expect(sheet().answers).toEqual({ p1: { chosen: ["o2"] } })
  expect(screen.getByRole("button", { name: /右/ }).getAttribute("aria-pressed")).toBe("true")
  fireEvent.click(screen.getByRole("button", { name: "次へ" }))
  expect(screen.getByText("この物の名前は？")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "次へ" }))
  expect(screen.getByText("答えを確かめる")).toBeTruthy()
  expect(screen.getByText("答えていない")).toBeTruthy()
  expect(screen.getByRole("button", { name: "サブミット" })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "答えずに閉じる" }))
  expect(sheet().state).toBe("cancelled")
  expect(screen.getByText("答えずに閉じました")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "次へ" })).toBeNull()
  expect(screen.queryByText("この物の名前は？")).toBeNull()
})

// 左の問いの並びの行（下の帯などにも同じ題のボタンがあるので、並びの中で探す）
const outlineRow = (name: RegExp) =>
  within(screen.getByRole("navigation", { name: "問い" })).getByRole("button", { name })

test("確かめの画面で左の並びの行を押すと、直前に見ていた問いでもほかの問いでも、その問いに戻る", () => {
  setup(answering)
  fireEvent.click(screen.getByRole("button", { name: "次へ" }))
  fireEvent.click(screen.getByRole("button", { name: "次へ" }))
  expect(screen.getByText("答えを確かめる")).toBeTruthy()
  fireEvent.click(outlineRow(/名前/))
  expect(screen.queryByText("答えを確かめる")).toBeNull()
  expect(screen.getByText("2 / 2")).toBeTruthy()
  expect(outlineRow(/名前/).getAttribute("aria-current")).toBe("step")
  fireEvent.click(screen.getByRole("button", { name: "次へ" }))
  expect(screen.getByText("答えを確かめる")).toBeTruthy()
  fireEvent.click(outlineRow(/配置/))
  expect(screen.queryByText("答えを確かめる")).toBeNull()
  expect(screen.getByText("1 / 2")).toBeTruthy()
})

test("問いが 1 つだけでも、確かめの画面で左の並びの行を押すとその問いに戻る", () => {
  setup(answering, testBook("b1", "相談", [testBinder("q1", "クエスチョン", QUESTION, first)]))
  fireEvent.click(outlineRow(/確かめる/))
  expect(screen.getByText("答えを確かめる")).toBeTruthy()
  fireEvent.click(outlineRow(/配置/))
  expect(screen.queryByText("答えを確かめる")).toBeNull()
  expect(screen.getByRole("button", { name: /右/ })).toBeTruthy()
})

test("書いた文は書きかけ置き場にも預け、読み直した窓で戻る。戻った文は、焦点を当てずに［次へ］を押しても答えに入る", () => {
  const before = setup(answering)
  fireEvent.change(screen.getByRole("textbox", { name: "ほかの答え・補足" }), { target: { value: "左の上" } })
  expect(before.sheet().answers).toEqual({})
  const carried = before.store.unfinishedToCarry()
  expect(carried.map(u => u.text)).toEqual(["左の上"])
  cleanup()
  const after = setup(answering, BOOK, undefined, carried)
  expect((screen.getByRole("textbox", { name: "ほかの答え・補足" }) as HTMLTextAreaElement).value).toBe("左の上")
  fireEvent.click(screen.getByRole("button", { name: /右/ }))
  expect(after.sheet().answers).toEqual({ p1: { chosen: ["o2"], text: "左の上" } })
  expect(after.store.unfinishedToCarry()).toEqual([])
  fireEvent.change(screen.getByRole("textbox", { name: "ほかの答え・補足" }), { target: { value: "左の下" } })
  fireEvent.click(screen.getByRole("button", { name: "次へ" }))
  expect(after.sheet().answers).toEqual({ p1: { chosen: ["o2"], text: "左の下" } })
})

test("シートが無ければ「まだ問われていません」と出し、選択肢は押せない", () => {
  setup({})
  expect(screen.getByText("まだ問われていません")).toBeTruthy()
  expect((screen.getByRole("button", { name: /左/ }) as HTMLButtonElement).disabled).toBe(true)
})

test("問いの並びは、答えた問いに ✓ を付け、答えている間は最後に「確かめる」を出す。押すと確かめの画面", () => {
  setup(answering)
  const outline = screen.getByRole("navigation", { name: "問い" })
  const row = (name: string) => within(outline).getByRole("button", { name: new RegExp(name) })
  expect(row("配置").getAttribute("aria-current")).toBe("step")
  expect(row("配置").textContent).not.toContain("✓")
  fireEvent.click(screen.getByRole("button", { name: /右/ }))
  expect(row("配置").textContent).toContain("✓")
  fireEvent.click(within(outline).getByRole("button", { name: /確かめる/ }))
  expect(screen.getByText("答えを確かめる")).toBeTruthy()
  expect(row("配置").getAttribute("aria-current")).toBeNull()
})

test("クエスチョンを消すダイアログは、元に戻すで戻せないページも消えると添える", () => {
  const { open } = setup({})
  open("q1")
  expect(screen.getByText("元に戻すで戻せないページも消えます")).toBeTruthy()
})

test("クエスチョンのページを 1 枚だけ消すダイアログは、削除を押せない", () => {
  const { openPage } = setup({})
  openPage("p2")
  expect((screen.getByRole("button", { name: "削除" }) as HTMLButtonElement).disabled).toBe(true)
})

test("クエスチョンを開いている間は、ページ一覧を出さない", () => {
  setup({})
  expect(screen.getByText("一覧の列はどちらに？")).toBeTruthy()
  expect(screen.queryByRole("navigation", { name: "ページ一覧" })).toBeNull()
})

test("クエスチョンのビューの右クリックで、画面の分割とスクリーンを閉じるのメニューが開く（書く所では開かない）", () => {
  setup(answering)
  fireEvent.contextMenu(screen.getByRole("textbox"))
  expect(screen.queryByRole("menuitem", { name: "画面を分割" })).toBeNull()
  fireEvent.contextMenu(screen.getByText("一覧の列はどちらに？"))
  expect(screen.getByRole("menuitem", { name: "画面を分割" })).toBeTruthy()
  expect(screen.getByRole("menuitem", { name: "スクリーンを閉じる" })).toBeTruthy()
})

test("スニペットは、見出し（あれば）と文を文字どおりに出し、［コピー］で文をそのまま写して「コピーしました」に替わる", async () => {
  const line = 'console.log("a\\nb")'
  const page = testPage(QUESTION, "p1", {
    title: "確かめ",
    orientation: "portrait",
    question: "下の 1 行を Console に貼ってください",
    snippets: [{ text: line, label: "Console に貼る 1 行" }, { text: "ls" }],
  } as never)
  const copied: string[] = []
  setup({}, testBook("b1", "相談", [testBinder("q1", "クエスチョン", QUESTION, page)]), async text => {
    copied.push(text)
  })
  expect(screen.getByText("Console に貼る 1 行")).toBeTruthy()
  expect(screen.getByText(line)).toBeTruthy()
  const [copy] = screen.getAllByRole("button", { name: "コピー" })
  if (!copy) throw new Error("no copy button")
  await act(async () => fireEvent.click(copy))
  expect(copied).toEqual([line])
  expect(screen.getByRole("button", { name: "コピーしました" })).toBeTruthy()
})

test("コールアウトは、種類ごとに題と文（マークダウン）を枠に出し、［コピー］は無い。印は種類付きだけで、スニペットより上に並ぶ", () => {
  const page = testPage(QUESTION, "p1", {
    title: "id",
    orientation: "portrait",
    question: "どちらにそろえますか",
    callouts: [
      { kind: "plain", title: "id の案", text: "- **プラグイン**" },
      { kind: "warn", title: "変えると困る所", text: "読み直さない" },
    ],
    snippets: [{ text: "ls" }],
  } as never)
  setup({}, testBook("b1", "相談", [testBinder("q1", "クエスチョン", QUESTION, page)]))
  const plain = screen.getByText("id の案").closest("section")
  const warn = screen.getByText("変えると困る所").closest("section")
  if (!plain || !warn) throw new Error("no callout")
  expect(plain.getAttribute("data-kind")).toBe("plain")
  expect(plain.querySelector("strong")?.textContent).toBe("プラグイン")
  expect(within(plain).queryByText("!")).toBeNull()
  expect(within(warn).getByText("!")).toBeTruthy()
  expect(screen.getAllByRole("button", { name: "コピー" })).toHaveLength(1)
  const snippet = screen.getByText("ls")
  expect(warn.compareDocumentPosition(snippet) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test("説明のページ（detail）があれば、問いの文の下に「詳しくは」とそのページの題の札が出る。指す先が無ければ「説明のページは在りません」", () => {
  const explained = testPage(QUESTION, "p1", {
    title: "配置",
    orientation: "portrait",
    question: "どちらに？",
    detail: "m1",
  } as never)
  const note = testPage("@matomezu/markdown:markdown", "m1", { title: "前提の説明", text: "# 前提" } as never)
  setup({}, testBook("b1", "相談", [testBinder("q1", "クエスチョン", QUESTION, explained), note]))
  expect(screen.getByRole("button", { name: /詳しくは\s*前提の説明/ })).toBeTruthy()
  cleanup()
  const gone = testPage(QUESTION, "p1", {
    title: "配置",
    orientation: "portrait",
    question: "どちらに？",
    detail: "nowhere",
  } as never)
  setup({}, testBook("b1", "相談", [testBinder("q1", "クエスチョン", QUESTION, gone)]))
  expect(screen.getByText("説明のページは在りません")).toBeTruthy()
})

test("サブミットすると、クエスチョンが消えて隣のページへ移っても、ステージを覆って ✓「回答済み」を出す。ページを替えると消える", async () => {
  const other = testPage(QUESTION, "p3", { title: "次", orientation: "portrait", question: "次の問い" } as never)
  const more = testPage(QUESTION, "p4", { title: "その次", orientation: "portrait", question: "その次の問い" } as never)
  const book = testBook("b1", "相談", [
    testBinder("q1", "クエスチョン", QUESTION, first, second),
    testBinder("q2", "ほか", QUESTION, other, more),
  ])
  const submit = () => {
    fireEvent.click(screen.getByRole("button", { name: /右/ }))
    fireEvent.click(screen.getByRole("button", { name: "次へ" }))
    fireEvent.click(screen.getByRole("button", { name: "次へ" }))
    fireEvent.click(screen.getByRole("button", { name: "サブミット" }))
  }
  const { store } = setup(answering, book, undefined, undefined, {}, ROOMS)
  submit()
  expect(screen.getByText("送っています")).toBeTruthy() // 答えを待つ間
  await act(async () => {})
  expect(store.state.getState().records[SHEET]?.s1).toBeUndefined()
  expect(screen.getByText("回答済み")).toBeTruthy()
  act(() => store.actions.openPage("s1", "p4"))
  expect(screen.queryByText("回答済み")).toBeNull()
})

test("サブミットを常駐が断ると「送れませんでした」に替わり、隣のページへ移っていても［答えに戻る］でクエスチョンに戻る", async () => {
  const other = testPage(QUESTION, "p3", { title: "次", orientation: "portrait", question: "次の問い" } as never)
  const book = testBook("b1", "相談", [
    testBinder("q1", "クエスチョン", QUESTION, first, second),
    testBinder("q2", "ほか", QUESTION, other),
  ])
  const refuse: StoreOptions["observe"] = async done =>
    done.some(d => d.action.endsWith("answer-sheet-settle")) ? { ok: false, reason: "refused" } : { ok: true }
  const { store } = setup(answering, book, undefined, undefined, {}, ROOMS, refuse)
  fireEvent.click(screen.getByRole("button", { name: /右/ }))
  fireEvent.click(screen.getByRole("button", { name: "次へ" }))
  fireEvent.click(screen.getByRole("button", { name: "次へ" }))
  const { records } = store.state.getState()
  fireEvent.click(screen.getByRole("button", { name: "サブミット" }))
  // 常駐の行に戻す（画面では、断られた変更をホストとのやり取りが取り消す）
  await act(async () => store.receive({ ...worldRows([book]), settings: {}, records }, []))
  expect(screen.getByText("送れませんでした")).toBeTruthy()
  expect(screen.queryByText("回答済み")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "答えに戻る" }))
  expect(screen.queryByText("送れませんでした")).toBeNull()
  expect(screen.queryByText("次の問い")).toBeNull()
  expect(screen.getByRole("button", { name: /右/ })).toBeTruthy()
})

test("サブミットした直後の ✓ の［閉じる］は、ステージを分けていなければブックスクリーンを閉じる", async () => {
  const other = testPage(QUESTION, "p3", { title: "次", orientation: "portrait", question: "次の問い" } as never)
  const book = testBook("b1", "相談", [
    testBinder("q1", "クエスチョン", QUESTION, first, second),
    testBinder("q2", "ほか", QUESTION, other),
  ])
  const { store } = setup(answering, book, undefined, undefined, {}, ROOMS)
  fireEvent.click(screen.getByRole("button", { name: /右/ }))
  fireEvent.click(screen.getByRole("button", { name: "次へ" }))
  fireEvent.click(screen.getByRole("button", { name: "次へ" }))
  fireEvent.click(screen.getByRole("button", { name: "サブミット" }))
  await act(async () => {})
  expect(screen.getByText("回答済み")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "閉じる" }))
  expect(store.state.getState().window.screens.map(s => s.def)).toEqual(["@matomezu/control-center:screen"])
})

test("問うた AI に相談している間は、帯を出して選択肢を押せず、サブミットもできない。［次へ］と［答えずに閉じる］はでき、［頼むのをやめる］で答えられる形に戻る", () => {
  const consults = [{ page: "p1", note: "n1", text: "どういう意味？", state: "asking" }] as const
  const { sheet } = setup({ s1: { ...answering.s1, consults } }, BOOK, undefined, undefined, {}, ROOMS)
  expect(screen.getByText("🐦 AI に相談しています。AI が答えるまで答えられません")).toBeTruthy()
  expect(screen.getByText("どういう意味？")).toBeTruthy()
  expect((screen.getByRole("button", { name: /右/ }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getByRole("button", { name: "次へ" }))
  fireEvent.click(screen.getByRole("button", { name: "次へ" }))
  expect(screen.getByText("答えを確かめる")).toBeTruthy()
  expect((screen.getByRole("button", { name: "サブミット" }) as HTMLButtonElement).disabled).toBe(true)
  expect((screen.getByRole("button", { name: "答えずに閉じる" }) as HTMLButtonElement).disabled).toBe(false)
  fireEvent.click(screen.getByRole("button", { name: "頼むのをやめる" }))
  expect((sheet() as { consults?: { state: string }[] }).consults?.map(c => c.state)).toEqual(["stopped"])
  expect(screen.queryByText("🐦 AI に相談しています。AI が答えるまで答えられません")).toBeNull()
  expect((screen.getByRole("button", { name: "サブミット" }) as HTMLButtonElement).disabled).toBe(false)
  expect(sheet().state).toBe("answering")
})

test("問うた AI が相談を読むと、帯の文が「読みました」に変わり、まだ答えられない", () => {
  const consults = [{ page: "p1", note: "n1", text: "x", state: "seen" }] as const
  setup({ s1: { ...answering.s1, consults } }, BOOK, undefined, undefined, {}, ROOMS)
  expect(screen.getByText("🐦 AI が読みました。AI が答えるまで答えられません")).toBeTruthy()
  expect((screen.getByRole("button", { name: /右/ }) as HTMLButtonElement).disabled).toBe(true)
  expect(screen.getByRole("button", { name: "頼むのをやめる" })).toBeTruthy()
})

test("AI が答えると相談の下に答えを並べ、コンソールでと添えた答えには一言を添えて帯を残す。［答えに戻る］で答えられる形に戻る（文の無い相談には示したと出す）", () => {
  const consults = [
    { page: "p1", note: "n0", text: "", state: "answered", replies: [{ text: "直しました" }] },
    {
      page: "p1",
      note: "n1",
      text: "どちらがよい？",
      state: "talking",
      replies: [{ text: "迷います", continueIn: "aiUi" }],
    },
    { page: "p2", note: "n2", text: "ほかのページ", state: "answered", replies: [{ text: "x" }] },
  ] as const
  const { sheet } = setup({ s1: { ...answering.s1, consults } }, BOOK, undefined, undefined, {}, ROOMS)
  expect(screen.getByText("（この問いを示しました）")).toBeTruthy()
  expect(screen.getByText("直しました")).toBeTruthy()
  expect(screen.getByText("迷います")).toBeTruthy()
  expect(screen.getByText("💬 続きはコンソールで話しましょう")).toBeTruthy()
  expect(screen.queryByText("ほかのページ")).toBeNull()
  expect(screen.getByText("🐦 AI とコンソールで話しています。終わるまで答えられません")).toBeTruthy()
  expect((screen.getByRole("button", { name: /右/ }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getByRole("button", { name: "答えに戻る" }))
  expect((sheet() as { consults?: { state: string }[] }).consults?.map(c => c.state)).toEqual([
    "answered",
    "answered",
    "answered",
  ])
  expect(screen.queryByText("🐦 AI とコンソールで話しています。終わるまで答えられません")).toBeNull()
  expect(screen.getByText("迷います")).toBeTruthy()
  expect((screen.getByRole("button", { name: /右/ }) as HTMLButtonElement).disabled).toBe(false)
})

test("選んでいた選択肢が無くなっていれば（問うた AI が直した）、選び直すよう出し、押すと無くなった物を外して書く（書いた文は残る）", () => {
  const sheets = { s1: { ...answering.s1, answers: { p1: { chosen: ["gone"], text: "メモ" } } } }
  const { sheet } = setup(sheets)
  expect(screen.getByText("⚠ 選んでいた選択肢が無くなりました。選び直してください")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: /左/ }))
  expect(sheet().answers).toEqual({ p1: { chosen: ["o1"], text: "メモ" } })
  expect(screen.queryByText("⚠ 選んでいた選択肢が無くなりました。選び直してください")).toBeNull()
})

test("確かめの画面では、選んでいた選択肢が無くなった問いの行は ✓ を外して「選び直してください」を出し、サブミットを押せない", () => {
  setup({ s1: { ...answering.s1, answers: { p1: { chosen: ["gone"] } } } })
  fireEvent.click(screen.getByRole("button", { name: "次へ" }))
  fireEvent.click(screen.getByRole("button", { name: "次へ" }))
  expect(screen.getByText("答えを確かめる")).toBeTruthy()
  expect(screen.getByText("⚠ 選び直してください")).toBeTruthy()
  expect(document.querySelector("[data-pick-again] [aria-hidden]")?.textContent).toBe("")
  expect((screen.getByRole("button", { name: "サブミット" }) as HTMLButtonElement).disabled).toBe(true)
})
