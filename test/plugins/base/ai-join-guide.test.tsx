// AI を参加させる手順: 参加者リストの下のボタンから開き、常駐が渡した AI のプログラムをタブに並べ、選んだ物のコマンドを見せる。注意は承認を聞く物にだけ出す。
// 新しい参加要求が届くと閉じる（開く前から在った要求では閉じない）。ビジターの窓にはボタンを出さない
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { PARTICIPANT_REQUEST } from "../../../web/src/plugins/base/participant"
import { CONTROL_CENTER } from "../../../web/src/plugins/control-center"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import type { AiProgram } from "../../../web/src/store/host-state"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"

afterEach(cleanup)

const PROGRAMS = [
  { id: "claude-code", title: "Claude Code", command: "matomezu.cmd plugin install", asksHookTrust: false },
  { id: "codex", title: "Codex", command: "matomezu.cmd plugin install", asksHookTrust: true },
  {
    id: "opencode",
    title: "opencode",
    command: "matomezu.cmd plugin install",
    asksHookTrust: false,
    tips: ["opencode-personal-instructions", "from-a-newer-resident"],
  },
]
const NAME = "AI を参加させる"
const HOOKS = "初めの会話で Codex がフックの承認を聞いたら、許可します"

function open(programs: AiProgram[] = PROGRAMS) {
  const store = createMatomezu({ controlCenter: CONTROL_CENTER.id, books: [], lang: "ja", plugins: BUILTIN_UI })
  store.setAiPrograms(programs)
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  const request = (link: string) =>
    act(() => {
      store.actions.perform(PARTICIPANT_REQUEST.id, { ai: "x 1", model: "m", env: "linux", link })
    })
  const press = () => fireEvent.click(screen.getByRole("button", { name: NAME, hidden: true }))
  const guide = () => screen.queryByRole("dialog", { name: NAME })
  return { store, request, press, guide }
}

test("タブで選んだ AI のコマンドを見せ、フックの注意は承認を聞く物にだけ出す", () => {
  const { press, guide } = open()
  press()
  const d = within(guide()!)
  expect(d.getByText("matomezu.cmd plugin install")).toBeTruthy()
  expect(d.getByText("見つけた AI 全部に入ります。もう打った人は、次へ進みます")).toBeTruthy()
  expect(d.queryByText(HOOKS)).toBeNull()
  fireEvent.click(d.getByRole("tab", { name: "Codex" }))
  expect(d.getByText("matomezu.cmd plugin install")).toBeTruthy()
  expect(d.getByText(HOOKS)).toBeTruthy()
})

test("Tips は常駐が名前を渡した AI にだけ出し、(?) を押すと文を見せる。知らない名前は出さない", () => {
  const got = open([...PROGRAMS, { ...PROGRAMS[0]!, id: "new", title: "New", tips: ["from-a-newer-resident"] }])
  got.press()
  const guide = within(got.guide()!)
  expect(guide.queryByRole("button", { name: "Tips" })).toBeNull()
  fireEvent.click(guide.getByRole("tab", { name: "New" }))
  expect(guide.queryByRole("button", { name: "Tips" })).toBeNull()
  fireEvent.click(guide.getByRole("tab", { name: "opencode" }))
  expect(guide.queryByRole("note")).toBeNull()
  fireEvent.click(guide.getByRole("button", { name: "Tips" }))
  expect(guide.getByRole("note").textContent).toContain("~/.claude/CLAUDE.md")
})

test("決まった開き方のある AI は、開くコマンドの手順を出す", () => {
  const got = open([{ ...PROGRAMS[1]!, open: "matomezu run codex" }])
  got.press()
  const guide = within(got.guide()!)
  expect(guide.getAllByRole("listitem")).toHaveLength(4)
  expect(guide.getByText("matomezu run codex")).toBeTruthy()
  expect(guide.getByText("デスクトップ版は、アプリで新しい会話を開きます")).toBeTruthy()
  expect(guide.getByText("開いた Codex に、こう頼みます")).toBeTruthy()
})

test("開く前から在った参加要求では閉じず、新しく届くと閉じる", () => {
  const { store, request, press, guide } = open()
  request("a")
  expect(Object.keys(store.state.getState().records["@matomezu/base:participant"] ?? {})).toHaveLength(1)
  press()
  expect(guide()).not.toBeNull()
  request("b")
  expect(guide()).toBeNull()
})
