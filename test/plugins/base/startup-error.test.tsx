// 起動エラーの画面: 見出し・訳ごとの説明・原因の一覧を出し、直すボタンを押している間と直せたあとは押せない。直せなければ失敗の 2 行を出し、断られたら一覧を残りに替えてまた押せる。直す手の無い窓はボタンを出さない
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { STARTUP_ERROR } from "../../../web/src/plugins/base/startup-error/ui"
import { BUILTIN_UI } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import type { StartupCause, StartupError, StartupFixOutcome } from "../../../web/src/store/options"
import { takeStoppedViews } from "../../../web/src/testing"
import { defineLayout } from "../../../web/src/ui/layout"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"

afterEach(cleanup)

// 根に起動エラーの画面だけを置く
const LAYOUT = defineLayout({ id: "t", slots: { root: [STARTUP_ERROR.id] }, menus: {} })

const causes = [
  { name: "ex2", reason: "E204 plugin ex2: item ex2:diamond has no view" },
  { name: "ex3", reason: "E204 plugin ex3: item ex3:star has no view" },
]

// 押すたびに、テストが答えを決めるまで待つ直す手で描く
function show(error: Omit<StartupError, "fix">) {
  let answer: (outcome: StartupFixOutcome) => void = () => {}
  const asked: string[][] = [] // 押すたびに、直す手に渡した原因の名前
  const fix = (shown: readonly StartupCause[]) => {
    asked.push(shown.map(c => c.name))
    return new Promise<StartupFixOutcome>(r => (answer = r))
  }
  const instance = createMatomezu({ plugins: BUILTIN_UI, lang: "ja", startupError: { ...error, fix } })
  render(
    <MatomezuProvider instance={instance} layout={LAYOUT} warnings={[]}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  const button = () => screen.getByRole("button", { name: "無効にして開く" })
  const answerWith = async (outcome: StartupFixOutcome) => {
    await act(async () => answer(outcome))
  }
  return { button, answerWith, asked }
}

test("見出しと説明と、原因の名前と理由の文を全部と、補足を出す", () => {
  show({ kind: "plugins-not-added", causes })
  expect(screen.getByRole("heading").textContent).toBe("matomezu を開けません")
  expect(screen.getByText("組み込めない追加プラグインがあります")).toBeTruthy()
  expect(
    screen.getByText("無効にしたプラグインのページは読めない物のフォルダへ移り、有効にし直すと元の所へ戻ります"),
  ).toBeTruthy()
  for (const c of causes) {
    expect(screen.getByText(c.name)).toBeTruthy()
    expect(screen.getByText(c.reason)).toBeTruthy()
  }
})

test("押している間は押せず、断られたら失敗の 2 行（無効にできませんでした・理由）を出し、一覧を残りに替えて、また押せる", async () => {
  const { button, answerWith, asked } = show({ kind: "plugins-not-added", causes })
  fireEvent.click(button())
  expect((button() as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(button())
  expect(asked).toEqual([["ex2", "ex3"]])
  await answerWith({ state: "refused", reason: "busy", causes: causes.slice(1) })
  expect(screen.getByRole("alert").textContent).toBe("無効にできませんでしたbusy")
  expect(screen.queryByText("ex2")).toBeNull()
  expect(screen.getByText("ex3")).toBeTruthy()
  expect((button() as HTMLButtonElement).disabled).toBe(false)
  fireEvent.click(button())
  expect(asked).toEqual([["ex2", "ex3"], ["ex3"]])
})

test("常駐につながらなければ、2 行目は「常駐につながりません」で、一覧はそのまま", async () => {
  const { button, answerWith } = show({ kind: "plugins-not-added", causes })
  fireEvent.click(button())
  await answerWith({ state: "unreachable" })
  expect(screen.getByRole("alert").textContent).toBe("無効にできませんでした常駐につながりません")
  expect(screen.getByText("ex2")).toBeTruthy()
})

test("直せたあと（窓を読み直す間）は押せないまま", async () => {
  const { button, answerWith } = show({ kind: "plugins-not-added", causes })
  fireEvent.click(button())
  await answerWith({ state: "fixed" })
  expect((button() as HTMLButtonElement).disabled).toBe(true)
  expect(screen.queryByRole("alert")).toBeNull()
})

test("起動エラーの画面に出す物を渡していない窓で描くと E214 で止まる", () => {
  const instance = createMatomezu({ plugins: BUILTIN_UI, lang: "ja" })
  render(
    <MatomezuProvider instance={instance} layout={LAYOUT} warnings={[]}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  const stopped = takeStoppedViews()
  expect(stopped).toHaveLength(1)
  expect(stopped[0]).toContain("E214")
})

test("直す手の無い窓（ビジターの窓）は、ボタンを出さず、利用者の画面で開けば直ると出す", () => {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    lang: "ja",
    startupError: { kind: "plugins-not-added", causes },
  })
  render(
    <MatomezuProvider instance={instance} layout={LAYOUT} warnings={[]}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  expect(screen.getByText("ex3")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "無効にして開く" })).toBeNull()
  expect(
    screen.getByText(
      "利用者の画面で matomezu を開くと、これらのプラグインは無効になります。そのあと、この窓を読み直してください",
    ),
  ).toBeTruthy()
  expect(screen.queryByText(/読めない物のフォルダへ移り/)).toBeNull()
  expect(takeStoppedViews()).toEqual([])
})
