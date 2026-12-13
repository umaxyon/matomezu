// プロジェクトを作る所: プロジェクトの一覧の帯の［＋］と、プロジェクトが無いときの［＋ プロジェクトを作る］（一覧とタスクボード）で、プロジェクトを作るダイアログを開く。
// ダイアログは名前とチケットプレフィクス（初めはほかのプロジェクトと重ならない A-・B-… の最初の物）で project-add を行い、作ったプロジェクトをタスクボードに出す
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { PROJECT } from "../../../web/src/plugins/taskboard/project"
import { freePrefix } from "../../../web/src/plugins/taskboard/project/project"
import { PROJECT_CREATE_DIALOG } from "../../../web/src/plugins/taskboard/project-create"
import { FirstProjectWelcome } from "../../../web/src/plugins/taskboard/project-create/FirstProjectWelcome"
import { FIRST_PROJECT_WELCOME } from "../../../web/src/plugins/taskboard/project-create/ui"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { renderScreen } from "../../screen"

afterEach(cleanup)

const projects = (store: ReturnType<typeof renderScreen>) =>
  Object.values(store.state.getState().records[PROJECT.id] ?? {}) as { name: string; prefix: string }[]

test("最初のプロジェクトを作る所は、既定の UI マッピングで参加を受け入れたときのダイアログのスロットに置く", () => {
  expect(DEFAULT_LAYOUT.slots["@matomezu/base:participant-welcome-extras"]).toEqual([FIRST_PROJECT_WELCOME.id])
})

test("ダイアログは名前が空の間は作れず、名前とプレフィクス A- で作って閉じる", async () => {
  const store = renderScreen()
  act(() => store.actions.openDialog("s1", PROJECT_CREATE_DIALOG.id))
  const dialog = screen.getByRole("dialog", { name: "プロジェクトを作る" })
  const make = within(dialog).getByRole("button", { name: "作る" }) as HTMLButtonElement
  expect(make.disabled).toBe(true)
  expect(within(dialog).getByText("番号は A-0001 から")).toBeTruthy()
  fireEvent.change(within(dialog).getByLabelText("プロジェクト名"), { target: { value: "はじめ" } })
  expect(make.disabled).toBe(false)
  fireEvent.click(make)
  await act(async () => {})
  expect(projects(store).map(p => [p.name, p.prefix])).toEqual([["はじめ", "A-"]])
  expect(screen.queryByRole("dialog", { name: "プロジェクトを作る" })).toBeNull()
})

test("プレフィクスの初めの値は、A-・B-… のうち、ほかのプロジェクトのチケットプレフィクスにもストーリープレフィクスにも無い最初の物（大文字小文字を分けない）。Z- まで埋まれば AA-", () => {
  const p = (prefix: string, storyPrefix = "S") => ({ prefix, storyPrefix })
  expect(freePrefix([])).toBe("A-")
  expect(freePrefix([p("a-"), p("T-")])).toBe("B-")
  expect(freePrefix([p("A"), p("B-")])).toBe("A-")
  const all = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map(l => p(`${l}-`))
  expect(freePrefix(all)).toBe("AA-")
  expect(freePrefix([...all, p("aa-")])).toBe("AB-")
})

test("ダイアログは、A- が使われていれば B- を入れておき、開いただけでは重なりを言わない。AI が省いて作っても空いた物になる", async () => {
  const store = renderScreen()
  act(() => {
    store.actions.perform("@matomezu/taskboard:project-add", { name: "P", prefix: "A-" })
    store.actions.perform("@matomezu/taskboard:project-add", { name: "Q", prefix: "T-" })
  })
  act(() => store.actions.openDialog("s1", PROJECT_CREATE_DIALOG.id))
  const dialog = screen.getByRole("dialog", { name: "プロジェクトを作る" })
  expect(within(dialog).getByText("番号は B-0001 から")).toBeTruthy()
  expect(within(dialog).queryByText("ほかのプロジェクトで使っています")).toBeNull()
  const made = store.actions.perform("@matomezu/taskboard:project-add", { name: "R" })
  expect(made.ok && (made.result as { prefix: string }).prefix).toBe("B-")
})

test("プロジェクトが無い間は、一覧とタスクボードに［＋ プロジェクトを作る］を出し、帯の［＋］はいつも出す", () => {
  const store = renderScreen()
  const makeButtons = () => screen.queryAllByRole("button", { name: "プロジェクトを作る" })
  const before = makeButtons().length
  expect(before).toBe(3) // 帯の［＋］・一覧とタスクボードの［＋ プロジェクトを作る］
  act(() => {
    store.actions.perform("@matomezu/taskboard:project-add", { name: "P" })
  })
  expect(makeButtons().length).toBe(1)
  fireEvent.click(makeButtons()[0] as HTMLElement)
  expect(screen.getByRole("dialog", { name: "プロジェクトを作る" })).toBeTruthy()
})

// 参加を受け入れたときのダイアログの所を、それだけで描く。taken は、主ボタンを受け持っている数
function renderWelcome(
  store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, books: [], lang: "ja", plugins: BUILTIN_UI }),
) {
  const primary = { taken: 0 }
  const takePrimary = () => {
    primary.taken++
    return () => {
      primary.taken--
    }
  }
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <FirstProjectWelcome takePrimary={takePrimary} />
    </MatomezuProvider>,
  )
  return { store, primary }
}

test("ようこその所は、プロジェクトが無い間だけ出て主ボタンを受け持ち、作ると同じ間は「作りました」とタスクボードに出ることを言う", async () => {
  const { store, primary } = renderWelcome()
  expect(screen.getByText("matomezu へようこそ")).toBeTruthy()
  expect(primary.taken).toBe(1)
  fireEvent.change(screen.getByLabelText("プロジェクト名"), { target: { value: "はじめ" } })
  fireEvent.click(screen.getByRole("button", { name: "作る" }))
  await act(async () => {})
  expect(projects(store).map(p => p.name)).toEqual(["はじめ"])
  expect(screen.getByText("プロジェクト「はじめ」を作りました。")).toBeTruthy()
  expect(screen.getByText("タスクボードに出ています。")).toBeTruthy()
  expect(primary.taken).toBe(1)
})

test("ようこその所は、閉じたプロジェクトだけがある間も出さない", () => {
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, books: [], lang: "ja", plugins: BUILTIN_UI })
  const done = store.actions.perform("@matomezu/taskboard:project-add", { name: "P" })
  const id = done.ok ? (done.result as { project: string }).project : ""
  store.actions.perform("@matomezu/taskboard:project-close", {}, { record: id })
  const { primary } = renderWelcome(store)
  expect(screen.queryByText("matomezu へようこそ")).toBeNull()
  expect(primary.taken).toBe(0)
})
