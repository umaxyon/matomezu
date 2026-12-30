// プロジェクトを作る所: プロジェクトの一覧の帯の［＋］と、プロジェクトが無いときの［＋ プロジェクトを作る］（一覧とタスクボード）で、プロジェクトを作るダイアログを開く。
// ダイアログは名前とチケットプレフィクス（初めはほかのプロジェクトと重ならない A-・B-… の最初の物）で project-add を行い、作ったプロジェクトをタスクボードに出す。
// 参加を受け入れたときのダイアログの所は、作成・用語集・管理者・完了のプロジェクト作成ステッパー
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { PARTICIPANT_WELCOME_DIALOG } from "../../../web/src/plugins/base/participant/dialogs"
import { PROJECT } from "../../../web/src/plugins/taskboard/project"
import { freePrefix } from "../../../web/src/plugins/taskboard/project/project"
import { PROJECT_CREATE_DIALOG } from "../../../web/src/plugins/taskboard/project-create"
import { FirstProjectWelcome } from "../../../web/src/plugins/taskboard/project-create/FirstProjectWelcome"
import { FIRST_PROJECT_WELCOME } from "../../../web/src/plugins/taskboard/project-create/ui"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import type { ParticipantLive } from "../../../web/src/store/state"
import type { LayoutDef } from "../../../web/src/ui/layout"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { renderScreen } from "../../screen"
import { joinedWorkroom } from "../../support"

afterEach(cleanup)

const projects = (store: ReturnType<typeof renderScreen>) =>
  Object.values(store.state.getState().records[PROJECT.id] ?? {}) as { name: string; prefix: string }[]

test("最初のプロジェクトを作る所は、既定の UI マッピングで参加を受け入れたときのダイアログのスロットに置く", () => {
  expect(DEFAULT_LAYOUT.slots["@matomezu/base:participant-welcome-extras"]).toEqual([FIRST_PROJECT_WELCOME.id])
})

test("ダイアログは名前が空の間は作れず、名前とプレフィクス A- で作ると、Git・用語集・完了の段へ進む。作る前は閉じられ、作ったあとは完了まで閉じられない", async () => {
  const store = renderScreen()
  act(() => store.actions.openDialog("s1", PROJECT_CREATE_DIALOG.id))
  const shown = () => screen.queryByRole("dialog", { name: "プロジェクトを作る" })
  const dialog = screen.getByRole("dialog", { name: "プロジェクトを作る" })
  const make = within(dialog).getByRole("button", { name: "作る" }) as HTMLButtonElement
  expect(make.disabled).toBe(true)
  expect(within(dialog).getByText("番号は A-0001 から")).toBeTruthy()
  fireEvent.change(within(dialog).getByLabelText("プロジェクト名"), { target: { value: "はじめ" } })
  expect(make.disabled).toBe(false)
  expect(stepStates()).toEqual(["1作成:current", "2Git の使い方:ahead", "3用語集:ahead", "★完了:ahead"])
  act(() => store.actions.closeDialog())
  expect(shown()).toBeNull()
  act(() => store.actions.openDialog("s1", PROJECT_CREATE_DIALOG.id))
  fireEvent.change(screen.getByLabelText("プロジェクト名"), { target: { value: "はじめ" } })
  fireEvent.click(screen.getByRole("button", { name: "作る" }))
  await act(async () => {})
  expect(projects(store).map(p => [p.name, p.prefix])).toEqual([["はじめ", "A-"]])
  act(() => store.actions.closeDialog())
  expect(shown()).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "確定" }))
  await act(async () => {})
  act(() => store.actions.closeDialog())
  expect(shown()).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "使わない" }))
  expect(screen.getByText("準備ができました！")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "閉じる" }))
  expect(shown()).toBeNull()
})

test("［作る］を押し重ねても 1 つだけ作る。常駐とつながらない間は、決める前の段でも［閉じる］で閉じられる", async () => {
  const store = renderScreen()
  act(() => store.actions.openDialog("s1", PROJECT_CREATE_DIALOG.id))
  fireEvent.change(screen.getByLabelText("プロジェクト名"), { target: { value: "はじめ" } })
  const make = screen.getByRole("button", { name: "作る" })
  fireEvent.click(make)
  fireEvent.click(make)
  await act(async () => {})
  expect(projects(store)).toHaveLength(1)
  expect(screen.queryByRole("button", { name: "閉じる" })).toBeNull()
  act(() => store.setOffline(true))
  fireEvent.click(screen.getByRole("button", { name: "閉じる" }))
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

// 参加を受け入れたときのダイアログの所を、それだけで描く（ワークルーム W に AI を参加させ、その参加者を渡す）。taken は、主ボタンを受け持っている数
function renderWelcome(
  store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, books: [], lang: "ja", plugins: BUILTIN_UI }),
  layout: LayoutDef = DEFAULT_LAYOUT,
) {
  const room = joinedWorkroom(store)
  const participants = Object.values(store.state.getState().records["@matomezu/base:participant"] ?? {}) as {
    id: string
    workroom: string
  }[]
  const participant = participants.find(p => p.workroom === room)?.id ?? ""
  const primary = { taken: 0, titles: [] as string[] }
  const takePrimary = () => {
    primary.taken++
    return () => {
      primary.taken--
    }
  }
  const takeDialog = (title: string) => {
    primary.titles.push(title)
    return () => {
      primary.titles.pop()
    }
  }
  render(
    <MatomezuProvider instance={store} layout={layout}>
      <FirstProjectWelcome participant={participant} takePrimary={takePrimary} takeDialog={takeDialog} />
    </MatomezuProvider>,
  )
  return { store, primary, room, participant }
}

const stepStates = () =>
  screen.getAllByRole("listitem").flatMap(li => {
    const state = li.getAttribute("data-state")
    return state === null ? [] : [`${li.textContent}:${state}`]
  })

const makeFirst = async () => {
  fireEvent.change(screen.getByLabelText("プロジェクト名"), { target: { value: "はじめ" } })
  fireEvent.click(screen.getByRole("button", { name: "作る" }))
  await act(async () => {})
}

const makeFirstAndSetGit = async () => {
  await makeFirst()
  expect(screen.queryByText("プロジェクト「はじめ」を作りました。タスクボードに出ています。")).toBeNull()
  expect(stepStates()).toEqual(["✓作成:done", "2Git の使い方:current", "3用語集:ahead", "4管理者:ahead", "★完了:ahead"])
  expect(screen.queryByRole("button", { name: "ワークフローを見る" })).toBeNull()
  expect(screen.queryByRole("button", { name: "キャンセル" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "確定" }))
  await act(async () => {})
}

test("Git の段の初めの選択は、受け入れた参加者の作業フォルダにリポジトリが無いと分かっているときだけ「Git を使わない」", async () => {
  for (const [repository, choice] of [
    ["none", "Git を使わない"],
    ["found", "チケット毎に作業ブランチを作り、完成したら本線に取り込む"],
    [undefined, "チケット毎に作業ブランチを作り、完成したら本線に取り込む"],
  ] as const) {
    const { store, participant } = renderWelcome()
    const live = store.state as unknown as {
      setState(change: { participantLive: Record<string, ParticipantLive> }): void
    }
    act(() => live.setState({ participantLive: repository ? { [participant]: { repository } } : {} }))
    await makeFirst()
    expect(screen.getByRole<HTMLInputElement>("radio", { name: choice }).checked).toBe(true)
    cleanup()
  }
})

test("プロジェクト作成ステッパーは、プロジェクトが無い間だけ作成・Git・用語集・管理者・完了の段で出て、完了の段の前まで主ボタンを受け持つ", async () => {
  const { store, primary } = renderWelcome()
  expect(primary.titles).toEqual(["matomezu へようこそ"])
  expect(stepStates()).toEqual([
    "1作成:current",
    "2Git の使い方:ahead",
    "3用語集:ahead",
    "4管理者:ahead",
    "★完了:ahead",
  ])
  expect(primary.taken).toBe(1)
  await makeFirstAndSetGit()
  expect(projects(store).map(p => p.name)).toEqual(["はじめ"])
  expect(stepStates()).toEqual(["✓作成:done", "✓Git の使い方:done", "3用語集:current", "4管理者:ahead", "★完了:ahead"])
  expect(screen.queryByRole("button", { name: "作る" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "使わない" }))
  // 参加で管理者が居なかったので、受け入れた AI が管理者になっている
  expect(screen.getByText("W が管理者になりました。")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "W を管理者にする" })).toBeNull()
  expect(primary.taken).toBe(1)
  fireEvent.click(screen.getByRole("button", { name: "次へ" }))
  expect(stepStates()).toEqual(["✓作成:done", "✓Git の使い方:done", "✓用語集:done", "✓管理者:done", "★完了:current"])
  expect(screen.getByText("準備ができました！")).toBeTruthy()
  expect(
    screen
      .getAllByRole("listitem")
      .map(li => li.textContent)
      .slice(5),
  ).toEqual([
    "プロジェクト「はじめ」を作りました。タスクボードに出ています。",
    "Git の使い方 · チケット毎に作業ブランチを作り、完成したら本線に取り込む",
    "プロジェクト用語集を使いません。",
    "W が管理者になりました。",
  ])
  expect(primary.taken).toBe(0)
})

test("ようこそのダイアログの［ヘルプセンター］は、プロジェクト作成ステッパーの途中は出さず、完了の段で出す。押すとヘルプセンターの一覧に替わる", async () => {
  const store = renderScreen({ books: [] })
  const room = joinedWorkroom(store)
  const participant =
    (
      Object.values(store.state.getState().records["@matomezu/base:participant"] ?? {}) as {
        id: string
        workroom: string
      }[]
    ).find(p => p.workroom === room)?.id ?? ""
  act(() => store.actions.openDialog("c1", PARTICIPANT_WELCOME_DIALOG.id, { participant }))
  const welcome = screen.getByRole("dialog", { name: "ようこそ" })
  const help = () => within(welcome).queryByRole("button", { name: "ヘルプセンター" })
  expect(help()).toBeNull()
  // 完了の段まで、閉じるボタンも無く、閉じる操作も効かない
  expect(within(welcome).getByRole("heading", { name: "matomezu へようこそ" })).toBeTruthy()
  expect(within(welcome).queryByRole("button", { name: "閉じる" })).toBeNull()
  act(() => store.actions.closeDialog())
  expect(screen.queryByRole("dialog", { name: "ようこそ" })).toBeTruthy()
  await makeFirstAndSetGit()
  fireEvent.click(screen.getByRole("button", { name: "使わない" }))
  expect(help()).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "次へ" }))
  expect(screen.getByText("準備ができました！")).toBeTruthy()
  fireEvent.click(help()!)
  expect(screen.queryByRole("dialog", { name: "ようこそ" })).toBeNull()
  expect(screen.getByRole("dialog", { name: "matomezu ヘルプセンター" })).toBeTruthy()
})

test("完了の段の［チュートリアルを始める］で、ようこそのダイアログを閉じて、最初のツアーの場面の説明を出す", async () => {
  const store = renderScreen({ books: [] })
  const room = joinedWorkroom(store)
  const participant =
    (
      Object.values(store.state.getState().records["@matomezu/base:participant"] ?? {}) as {
        id: string
        workroom: string
      }[]
    ).find(p => p.workroom === room)?.id ?? ""
  act(() => store.actions.openDialog("c1", PARTICIPANT_WELCOME_DIALOG.id, { participant }))
  await makeFirstAndSetGit()
  fireEvent.click(screen.getByRole("button", { name: "使わない" }))
  fireEvent.click(screen.getByRole("button", { name: "次へ" }))
  fireEvent.click(screen.getByRole("button", { name: "チュートリアルを始める" }))
  await act(async () => {})
  expect(screen.queryByRole("dialog", { name: "ようこそ" })).toBeNull()
  expect(screen.getByRole("heading", { name: "AI にやりたい事を頼む" })).toBeTruthy()
})

test("用語集の段の［使う］が断られたら、断りを出して段にとどまる（ここの状態にはプロジェクト情報のバックヤードが無い。On にできるのは e2e で）", async () => {
  renderWelcome()
  await makeFirstAndSetGit()
  fireEvent.click(screen.getByRole("button", { name: "使う" }))
  await act(async () => {})
  expect(screen.getByRole("alert").textContent).toContain("プロジェクト用語集を使えるようにできませんでした")
  expect(stepStates()).toEqual(["✓作成:done", "✓Git の使い方:done", "3用語集:current", "4管理者:ahead", "★完了:ahead"])
})

test("管理者の段は、別の AI が管理者なら、その名前と［〇〇 を管理者にする］を出し、押すと管理者にして次の段へ", async () => {
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, books: [], lang: "ja", plugins: BUILTIN_UI })
  joinedWorkroom(store, "先")
  const { room } = renderWelcome(store)
  await makeFirstAndSetGit()
  fireEvent.click(screen.getByRole("button", { name: "使わない" }))
  expect(screen.getByText("先 が管理者です。")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "W を管理者にする" }))
  await act(async () => {})
  const mark = store.state.getState().records["@matomezu/base:admin-mark"]?.admin as { workroom?: string } | undefined
  expect(mark?.workroom).toBe(room)
  expect(screen.getByText("準備ができました！")).toBeTruthy()
})

test("段のスロットに何も置かなければ、作成のあとすぐ完了の段になる", async () => {
  const layout = {
    ...DEFAULT_LAYOUT,
    slots: { ...DEFAULT_LAYOUT.slots, "@matomezu/taskboard:first-project-steps": [] },
  }
  const { primary } = renderWelcome(undefined, layout as unknown as LayoutDef)
  expect(stepStates()).toEqual(["1作成:current", "★完了:ahead"])
  await makeFirst()
  expect(stepStates()).toEqual(["✓作成:done", "★完了:current"])
  expect(screen.getByText("準備ができました！")).toBeTruthy()
  expect(primary.taken).toBe(0)
})

test("プロジェクト作成ステッパーは、閉じたプロジェクトだけがある間も出さない", () => {
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, books: [], lang: "ja", plugins: BUILTIN_UI })
  const done = store.actions.perform("@matomezu/taskboard:project-add", { name: "P" })
  const id = done.ok ? (done.result as { project: string }).project : ""
  store.actions.perform("@matomezu/taskboard:project-close", {}, { record: id })
  const { primary } = renderWelcome(store)
  expect(screen.queryByText("matomezu へようこそ")).toBeNull()
  expect(primary.taken).toBe(0)
})
