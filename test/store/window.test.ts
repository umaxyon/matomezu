// 窓の状態（core/window.ts）: コントロールセンターかブックスクリーンをカレントスクリーンにする。カレントスクリーンを替えても、ブックスクリーンの中は残る。
// コントロールセンターがカレントスクリーンの間、後ろのブックスクリーンは見えていない物として扱い、キーも届かない

import { expect, test } from "bun:test"
import { z } from "zod"
import { addressOf } from "../../web/src/core/address"
import type { MatomezuError } from "../../web/src/core/errors"
import { defineMessages } from "../../web/src/core/i18n/messages"
import { openedEntry } from "../../web/src/core/stage"
import {
  closeScreen,
  currentKindOf,
  currentScreen,
  makeCurrent,
  newWindow,
  openScreen,
  recentBookScreen,
  screenOf,
  shownBookScreens,
  shownRecords,
  shownScreens,
  stageIn,
} from "../../web/src/core/window"
import { openedEntriesOf, showIn, viewOf } from "../../web/src/host-client/server-view"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { TICKET_SCREEN } from "../../web/src/plugins/taskboard/ticket-screen"
import { SCREEN_REFUSED } from "../../web/src/store/actions"
import { isActive } from "../../web/src/store/commands"
import { createMatomezu } from "../../web/src/store/create"
import { NO_STAGE } from "../../web/src/store/dialogs"
import { pluginKit } from "../../web/src/store/kit"
import { SAMPLE_BOOKS } from "../sample-books"
import { CORE_CATALOG, newStore, showBooks, showCenter, shown, worldRows } from "../support"

const CENTER = "@matomezu/base:screen-toggle"

test("ステージの番号は窓で振り、閉じたステージの番号も使い回さない", () => {
  const { actions, state } = newStore()
  actions.split("s1")
  actions.closeStage("s1")
  actions.split("s2")
  expect(screenOf(state.getState().window).stages.map(s => s.id)).toEqual(["s2", "s3"])
  expect(state.getState().window.issued).toBe(3)
})

test("splitStage は足したステージの id を返し、もう足せなければ NO_STAGE", () => {
  const { actions } = newStore()
  expect(actions.splitStage("s1")).toBe("s2")
  expect(actions.splitStage("s1")).toBe(NO_STAGE)
  expect(actions.splitStage("no-such")).toBe(NO_STAGE)
})

// ブックスクリーンを 1 枚（何も開かないステージ s1）開いた窓（c1 がコントロールセンター、c2 がブックスクリーン）
const withBookScreen = () => openScreen(newWindow(CORE_CATALOG), CORE_CATALOG, "@matomezu/base:book-screen", {}).win

test("窓は、最初から開いているスクリーンだけで始まる（ブックスクリーンは 0 枚）", () => {
  const win = newWindow(CORE_CATALOG)
  expect(win.screens.map(s => s.def)).toEqual(["@matomezu/control-center:screen"])
  expect(currentKindOf(win)).toBe("plain-screen")
  expect(recentBookScreen(win)).toBeUndefined()
  const opened = withBookScreen()
  expect(currentKindOf(opened)).toBe("book-screen")
  expect(currentScreen(opened)).toMatchObject({ id: "c2", stages: { current: "s1" } })
})

test("スクリーンを開くとカレントスクリーンになって、閉じると 1 つ前にカレントだった物がカレントスクリーンになる。同じ定義から何枚でも開け、id は使い回さない", () => {
  let win = withBookScreen()
  win = makeCurrent(win, "c1")
  const first = openScreen(win, CORE_CATALOG, "@matomezu/control-center:screen", {})
  const second = openScreen(first.win, CORE_CATALOG, "@matomezu/control-center:screen", {})
  expect([first.id, second.id]).toEqual(["c3", "c4"])
  expect(currentScreen(second.win).id).toBe("c4")
  win = closeScreen(second.win, CORE_CATALOG, "c4")
  expect(currentScreen(win).id).toBe("c3")
  win = closeScreen(win, CORE_CATALOG, "c3")
  expect(currentScreen(win).id).toBe("c1")
  expect(openScreen(win, CORE_CATALOG, "@matomezu/control-center:screen", {}).id).toBe("c5")
})

test("最初から開いているスクリーンは閉じない。ブックスクリーンは最後の 1 枚も閉じられる", () => {
  const win = withBookScreen()
  expect(closeScreen(win, CORE_CATALOG, "c1")).toBe(win)
  const none = closeScreen(win, CORE_CATALOG, "c2")
  expect(none.screens.map(s => s.id)).toEqual(["c1"])
  expect(currentScreen(none).id).toBe("c1")
  expect(closeScreen(none, CORE_CATALOG, "c1")).toBe(none)
  const two = openScreen(win, CORE_CATALOG, "@matomezu/base:book-screen", {})
  expect(currentScreen(two.win)).toMatchObject({ id: "c3", stages: { current: "s2" } })
  expect(closeScreen(two.win, CORE_CATALOG, "c2").screens.map(s => s.id)).toEqual(["c1", "c3"])
})

test("コントロールセンターをカレントスクリーンにしても、ブックスクリーンの中（ステージ・倍率）は残る。戻すと同じ", () => {
  const { actions, state } = newStore()
  actions.zoomStage("s1", 2)
  const before = screenOf(state.getState().window)
  showCenter({ state, actions })
  expect(currentKindOf(state.getState().window)).toBe("plain-screen")
  expect(screenOf(state.getState().window)).toBe(before)
  showBooks({ state, actions })
  expect(currentKindOf(state.getState().window)).toBe("book-screen")
  expect(screenOf(state.getState().window)).toBe(before)
})

test("巣箱のコマンドは、コントロールセンターをカレントスクリーンにし、カレントスクリーンの間は押すとブックスクリーンへ戻る。カレントスクリーンの間は押された状態", () => {
  const { actions, state, ...instance } = newStore()
  const active = () => isActive(instance as never, state.getState(), "s1", CENTER)
  expect(active()).toBe(false)
  expect(actions.command("s1", CENTER)).toBe(true)
  expect(currentKindOf(state.getState().window)).toBe("plain-screen")
  expect(active()).toBe(true)
  expect(actions.command("s1", CENTER)).toBe(true)
  expect(currentKindOf(state.getState().window)).toBe("book-screen")
  expect(active()).toBe(false)
})

test("巣箱のコマンドは、ステージを並べないほかのスクリーン（郵便箱）がカレントでも、コントロールセンターへ行き、押された状態でない。もう一度押すとその郵便箱へ戻る", () => {
  const { actions, state, ...instance } = newStore()
  const active = () => isActive(instance as never, state.getState(), "s1", CENTER)
  const book = state.getState().window.order.at(-1) as string
  const mailbox = actions.openScreenId("@matomezu/base:mailbox-screen", {}) as string
  actions.setScreenArrangement("@matomezu/base:split-rows", { screens: [book, mailbox] })
  const center = state.getState().window.screens.find(s => s.def === "@matomezu/control-center:screen")?.id
  expect(active()).toBe(false)
  expect(actions.command("s1", CENTER)).toBe(true)
  expect(state.getState().window.order.at(-1)).toBe(center)
  expect(active()).toBe(true)
  expect(actions.command("s1", CENTER)).toBe(true)
  expect(state.getState().window.order.at(-1)).toBe(mailbox)
})

test("ブックを開くと、ブックスクリーンをカレントスクリーンにする", () => {
  const { actions, state } = newStore()
  showCenter({ state, actions })
  actions.openBook("s1", "b2")
  expect(currentKindOf(state.getState().window)).toBe("book-screen")
  expect(openedEntry(screenOf(state.getState().window).stages[0]?.opened)?.id).toBe("b2")
})

test("コントロールセンターがカレントスクリーンの間は、ステージの範囲のキーが効かず、後ろのステージは変わらない", () => {
  const { actions, state } = newStore()
  // 紙の幅が余白ごと入る広さ（入らないと Home は幅に合わせた倍率に戻す）
  actions.resizeStage("s1", { w: 2000, h: 600 })
  actions.zoomStage("s1", 2)
  // Home はステージの範囲のキー（倍率を開いたときに戻す）
  showCenter({ state, actions })
  expect(actions.pressKey("Home")).toBe(false)
  expect(screenOf(state.getState().window).stages[0]?.zoom).toBe(2)
  showBooks({ state, actions })
  expect(actions.pressKey("Home")).toBe(true)
  expect(screenOf(state.getState().window).stages[0]?.zoom).toBe(1)
})

test("コントロールセンターがカレントスクリーンの間は、後ろのブックスクリーンの変更は見えていない。戻したら見えたとして、画面の履歴に入る", () => {
  const store = newStore()
  const book = store.state.getState().books.b1 as never as { title: string; id: string }
  store.receive({ ...worldRows([book]), settings: {} }, [])
  showCenter(store)
  store.receive({ ...worldRows([{ ...book, title: "AI" }]), settings: {} }, [], {
    by: "ai",
    act: "1",
    actions: ["@matomezu/base:book-update"],
  })
  expect(store.state.getState().history.b1).toBeUndefined()
  showBooks(store)
  expect(store.state.getState().history.b1?.undo.map(s => s.by)).toEqual(["ai"])
})

test("AI に知らせる見ているもの: ブックスクリーンがカレントスクリーンの間は entry など、コントロールセンターがカレントスクリーンの間は current と hidden に分ける", () => {
  const { actions, state } = newStore()
  expect(viewOf(CORE_CATALOG, state.getState())).toMatchObject({
    current: "book-screen",
    entry: { kind: "book", id: "b1" },
    page: "p1",
    stage: "s1",
  })
  showCenter({ state, actions })
  const view = viewOf(CORE_CATALOG, state.getState())
  expect(view).toMatchObject({
    current: "plain-screen",
    hidden: { entry: { kind: "book", id: "b1" }, page: "p1", stage: "s1" },
  })
  expect("entry" in view).toBe(false)
})

test("AI に知らせる見ているもの: 見えているスクリーンが見せるレコードを records に並べ、カレントスクリーンの物に current を付ける（見えていない物は並べない）", () => {
  const instance = withAllShown()
  const { actions, state } = instance
  const core = instance.catalog.core
  const ticket = "@matomezu/taskboard:ticket"
  expect("records" in viewOf(core, state.getState())).toBe(false)
  expect(actions.openScreen("@matomezu/taskboard:ticket-screen", { ticket: "t1" })).toBe(true)
  // 「1 枚ずつ」では、カレントのチケットスクリーンだけが見えている
  expect(viewOf(core, state.getState())).toMatchObject({
    current: "plain-screen",
    records: [{ kind: ticket, id: "t1", current: true }],
  })
  showBooks({ state, actions })
  expect("records" in viewOf(core, state.getState())).toBe(false)
  // 全部を見せるアレンジメントでは、カレントでないチケットスクリーンも見えていて、印は付けない
  actions.setScreenArrangement("k:all")
  expect(viewOf(core, state.getState())).toMatchObject({
    current: "book-screen",
    records: [{ kind: ticket, id: "t1" }],
  })
  expect(shownRecords(core, state.getState().window)).toEqual([{ kind: ticket, id: "t1", current: false }])
})

test("AI の show は、ブックを渡すとブックスクリーンをカレントスクリーンにする（コントロールセンターがカレントスクリーンでも）", () => {
  const store = newStore()
  showCenter(store)
  showIn(store, { to: "book", book: "b2" })
  expect(currentKindOf(store.state.getState().window)).toBe("book-screen")
  expect(openedEntry(screenOf(store.state.getState().window).stages[0]?.opened)?.id).toBe("b2")
})

const MAILBOX = "@matomezu/base:mailbox-screen"
const LIBRARY = "@matomezu/base:library-screen"
const SPLIT = "@matomezu/base:split-rows"
const ONE = "@matomezu/base:one-screen"
const openIds = (store: ReturnType<typeof newStore>) =>
  store.state.getState().window.screens.map(s => s.def.split(":")[1])

test("窓の上限は、ブックスクリーンとほかのスクリーンを合わせて数え、開く前に見えていた物（並べる相手）は閉じない", () => {
  const store = newStore({ bookScreen: "none" })
  store.actions.showBook("b1")
  store.actions.showBook("b2")
  const b2 = currentScreen(store.state.getState().window).id
  const mailbox = store.actions.openScreenId(MAILBOX, {}) as string
  store.actions.setScreenArrangement(SPLIT, { screens: [b2, mailbox] })
  // 下に書庫を開く途中（まだ並べ方を替えていない）: 見えていた b2 と郵便箱は残し、古い b1 を閉じる
  store.actions.openScreenId(LIBRARY, {})
  expect(openIds(store)).toEqual(["screen", "book-screen", "mailbox-screen", "library-screen"])
  expect(store.state.getState().window.screens.some(s => s.id === b2)).toBe(true)
})

test("ブックを窓に出す道（showBook）でも、開く前に見えていた並びの相手は閉じない", () => {
  const store = newStore({ bookScreen: "none" })
  store.actions.showBook("b1")
  store.actions.showBook("b2")
  const [, b1, b2] = store.state.getState().window.screens.map(s => s.id) as [string, string, string]
  const mailbox = store.actions.openScreenId(MAILBOX, {}) as string
  store.actions.setScreenArrangement(SPLIT, { screens: [b2, mailbox] })
  store.actions.showBook("b3")
  const open = store.state.getState().window.screens.map(s => s.id)
  expect(open).not.toContain(b1)
  expect(open).toContain(b2)
  expect(open).toContain(mailbox)
})

test("見えている物は上限を超えても閉じず、並べ方を替えて見えなくなったときに閉じる", () => {
  const store = newStore({ bookScreen: "none" })
  store.actions.showBook("b1")
  store.actions.showBook("b2")
  const [, b1, b2] = store.state.getState().window.screens.map(s => s.id)
  store.actions.setScreenArrangement(SPLIT, { screens: [b1 as string, b2 as string] })
  store.actions.openScreenId(MAILBOX, {})
  expect(store.state.getState().window.screens).toHaveLength(4)
  store.actions.setScreenArrangement(ONE)
  expect(store.state.getState().window.screens.map(s => s.id)).not.toContain(b1)
  expect(store.state.getState().window.screens).toHaveLength(3)
})

test("store の openScreen は、定義の渡す値の形に合えば開いてカレントスクリーンにし、合わない値と無い定義は開かない。closeScreen で閉じると前の物に戻る", () => {
  const { actions, state } = newStore()
  const before = currentScreen(state.getState().window).id
  expect(actions.openScreenId("@ex/none:x", {})).toBe("refused")
  expect(actions.openScreenId("@matomezu/control-center:screen", { extra: 1 })).toBe("refused")
  const id = actions.openScreenId("@matomezu/control-center:screen", {})
  expect(currentScreen(state.getState().window)).toMatchObject({ id, def: "@matomezu/control-center:screen" })
  actions.makeScreenCurrent(before)
  expect(currentScreen(state.getState().window).id).toBe(before)
  actions.makeScreenCurrent(id)
  actions.closeScreen(id)
  expect(currentScreen(state.getState().window).id).toBe(before)
  expect(state.getState().window.screens.some(s => s.id === id)).toBe(false)
})

test("プラグインに渡す openScreen は開けたかだけを返す。closeScreen と setScreenProps は、ステージの id を受ければ、そのステージを並べるスクリーンに向く", () => {
  const { actions, state } = newStore()
  expect(actions.openScreen("@matomezu/control-center:screen", { extra: 1 })).toBe(false)
  expect(actions.openScreen("@matomezu/base:book-screen", {})).toBe(true)
  const second = currentScreen(state.getState().window)
  const stage = second.stages!.current
  expect(actions.setScreenProps(stage, { extra: 1 })).toBe(false)
  expect(actions.setScreenProps(stage, {})).toBe(true)
  expect(actions.setScreenProps("nope", {})).toBe(false)
  actions.closeScreen(stage)
  expect(state.getState().window.screens.some(s => s.id === second.id)).toBe(false)
  // どのスクリーンでもステージでもない所は、何も閉じない
  const count = state.getState().window.screens.length
  actions.closeScreen("nope")
  expect(state.getState().window.screens).toHaveLength(count)
})

test("2 枚目のブックスクリーンのステージにも、ステージの操作が届く（大きさ・ずらす・倍率・フォーカス・ブックを開く・分割）", () => {
  const { actions, state } = newStore()
  const second = actions.openScreenId("@matomezu/base:book-screen", {})
  const stageOf = () => state.getState().window.screens.find(s => s.id === second)!.stages!
  const stage = stageOf().current
  expect(stage).not.toBe("s1")
  actions.resizeStage(stage, { w: 800, h: 600 })
  expect(stageOf().stages[0]!.view).toEqual({ w: 800, h: 600 })
  actions.openBook(stage, "b2")
  expect(openedEntry(stageOf().stages[0]!.opened)?.id).toBe("b2")
  actions.zoomStage(stage, 2)
  expect(stageOf().stages[0]!.zoom).toBe(2)
  actions.select(stage, ["x"])
  actions.split(stage)
  expect(stageOf().stages).toHaveLength(2)
  const right = stageOf().stages[1]!.id
  actions.focusStage(right)
  expect(stageOf().current).toBe(right)
  actions.closeStage(right)
  expect(stageOf().stages.map(s => s.id)).toEqual([stage])
  // 1 枚目のブックスクリーンは変わらない（ステージ s1 は b1 を開いたまま）
  expect(openedEntry(stageIn(state.getState().window, "s1")?.opened)?.id).toBe("b1")
  expect(stageIn(state.getState().window, "s1")?.zoom).toBe(1)
})

// 開いているスクリーンを全部見せるスクリーンアレンジメントを足したインスタンス
function withAllShown(atStart = false) {
  const kit = pluginKit("k", defineMessages({ All: { en: "All", ja: "全部" } }))
  const ALL = kit.defineScreenArrangement({
    id: "all",
    title: "All",
    shown: screens => screens.map(s => s.id),
    ...(atStart ? { atStart: true as const } : {}),
  })
  return shown(
    createMatomezu({
      plugins: BUILTIN,
      added: [kit.plugin({ screenArrangements: [ALL] })],
      controlCenter: BUILTIN_CONTROL_CENTER,
      books: SAMPLE_BOOKS,
      lang: "ja",
      partial: true,
    }),
  )
}

test("見えているスクリーンは、スクリーンアレンジメントが答える。「1 枚ずつ」ではカレントスクリーンだけで、替えると見え方が変わる", () => {
  const instance = withAllShown()
  const { actions, state } = instance
  const core = instance.catalog.core
  const win = () => state.getState().window
  expect(win().arrangement).toBe("@matomezu/base:one-screen")
  expect(shownScreens(core, win())).toEqual([currentScreen(win()).id])
  showCenter({ state, actions })
  expect(shownBookScreens(core, win())).toEqual([])
  // 全部を見せるアレンジメントに替えると、カレントでないブックスクリーンも見えている
  actions.setScreenArrangement("k:all")
  expect(win().arrangement).toBe("k:all")
  expect(shownScreens(core, win())).toEqual(win().screens.map(s => s.id))
  expect(shownBookScreens(core, win()).map(s => s.def)).toEqual(["@matomezu/base:book-screen"])
  expect(currentKindOf(win())).toBe("plain-screen")
  // 見えているブックスクリーンは、AI に見えている物として知らせる（カレントスクリーンの種類は変わらない）
  expect(viewOf(core, state.getState())).toMatchObject({ current: "plain-screen", entry: { kind: "book", id: "b1" } })
  // 機能台帳に無いアレンジメントには替えない。場所に入り、当てはめると戻る
  actions.setScreenArrangement("k:none")
  expect(win().arrangement).toBe("k:all")
  const at = instance.address()
  expect(at.arrangement).toBe("k:all")
  actions.setScreenArrangement("@matomezu/base:one-screen")
  instance.locate(at)
  expect(win().arrangement).toBe("k:all")
  instance.locate({ ...at, arrangement: "k:none" })
  expect(win().arrangement).toBe("k:all")
})

test("窓を開いたときのスクリーンアレンジメントを 2 つが名乗ると、台帳アセンブルの error（E054）", () => {
  let codes: string[] = []
  try {
    withAllShown(true)
  } catch (e) {
    codes = (e as MatomezuError).details.map(p => p.code)
  }
  expect(codes).toContain("E054")
})

test("ステージを並べるスクリーンの定義を 2 つが名乗ると、台帳アセンブルの error（E055）", () => {
  const kit = pluginKit("k", defineMessages({ Other: { en: "Other", ja: "ほか" } }))
  const OTHER = kit.defineScreen({
    id: "other",
    title: "Other",
    props: z.strictObject({}),
    stages: true,
  })
  let codes: string[] = []
  try {
    createMatomezu({
      plugins: BUILTIN,
      added: [kit.plugin({ screens: [OTHER] })],
      controlCenter: BUILTIN_CONTROL_CENTER,
      books: SAMPLE_BOOKS,
      lang: "ja",
      partial: true,
    })
  } catch (e) {
    codes = (e as MatomezuError).details.map(p => p.code)
  }
  expect(codes).toContain("E055")
})

// ブックスクリーンの id と、そのステージが開いているブックの id の並び（開いた順）
const bookScreens = (store: ReturnType<typeof newStore>) =>
  store.state
    .getState()
    .window.screens.filter(s => s.stages)
    .map(s => ({ id: s.id, books: s.stages?.stages.map(st => openedEntry(st.opened)?.id ?? null) }))

test("宛先なしで作った窓は、ブックスクリーンが 0 枚。AI の view は bookScreen が none で、キーを押しても落ちない", () => {
  const store = createMatomezu({
    plugins: BUILTIN,
    controlCenter: BUILTIN_CONTROL_CENTER,
    books: SAMPLE_BOOKS,
  })
  const { state } = store
  expect(state.getState().window.screens.map(s => s.def)).toEqual(["@matomezu/control-center:screen"])
  expect(viewOf(store.catalog.core, state.getState())).toEqual({ current: "plain-screen", bookScreen: "none" })
  expect(store.actions.pressKey("Home")).toBe(false)
})

test("showBook は、新しいブックスクリーンで開き、もう開いているブックはそのスクリーンをカレントスクリーンにするだけ。無いブックは false", () => {
  const store = newStore({ bookScreen: "none" })
  expect(store.actions.showBook("b1")).toBe(true)
  expect(store.actions.showBook("b2")).toBe(true)
  expect(bookScreens(store)).toEqual([
    { id: "c2", books: ["b1"] },
    { id: "c3", books: ["b2"] },
  ])
  expect(currentScreen(store.state.getState().window).id).toBe("c3")
  expect(store.actions.showBook("b1")).toBe(true)
  expect(bookScreens(store).map(s => s.id)).toEqual(["c2", "c3"])
  expect(currentScreen(store.state.getState().window).id).toBe("c2")
  expect(store.actions.showBook("nope")).toBe(false)
})

test("窓のスクリーンは、コントロールセンターを数えずに 2 枚まで: 3 枚目を開くと、見えていない物のうちカレントにしたのが古い 1 枚を閉じる", () => {
  const store = newStore({ bookScreen: "none" })
  store.actions.showBook("b1")
  store.actions.showBook("b2")
  store.actions.showBook("b1") // b1 をカレントスクリーンにしたので、古いのは b2
  store.actions.showBook("b3")
  expect(bookScreens(store)).toEqual([
    { id: "c2", books: ["b1"] },
    { id: "c4", books: ["b3"] },
  ])
  // プラグインがスクリーンを開く道（openScreen）も、同じ上限を通る
  store.actions.openScreen("@matomezu/base:book-screen", {})
  expect(bookScreens(store).map(s => s.id)).toEqual(["c4", "c5"])
})

test("一時スクリーンは上限で数えず閉じず、ブックを出す先に選ばれず、画面の場所に入らない。印を外すと上限を通る", () => {
  const store = newStore({ bookScreen: "none" })
  store.actions.showBook("b1")
  store.actions.showBook("b2")
  const stage = store.actions.openTransientStage()
  store.actions.openBook(stage, "b1")
  // 3 枚目でも、裏の b1 は閉じない
  expect(bookScreens(store)).toEqual([
    { id: "c2", books: ["b1"] },
    { id: "c3", books: ["b2"] },
    { id: "c4", books: ["b1"] },
  ])
  expect(addressOf(store.state.getState().window).screens.map(s => s.id)).not.toContain("c4")
  // b1 を窓に出すと、一時スクリーンでなく c2 へ
  store.actions.showBook("b1")
  expect(currentScreen(store.state.getState().window).id).toBe("c2")
  // 印を外すと上限を通り、見えていない物のうちカレントにしたのが古い c3 を閉じる
  store.actions.keepTransientScreen("c4")
  expect(bookScreens(store).map(s => s.id)).toEqual(["c2", "c4"])
  expect(addressOf(store.state.getState().window).screens.map(s => s.id)).toContain("c4")
})

test("一時スクリーンとして開いたスクリーンも、ほかを閉じず、画面の場所に入らない。渡す値が合わなければ開かない", () => {
  const store = newStore({ bookScreen: "none" })
  store.actions.showBook("b1")
  store.actions.showBook("b2")
  const before = store.state.getState().window
  expect(store.actions.openTransientScreen(TICKET_SCREEN.id, {})).toBe(SCREEN_REFUSED)
  expect(store.state.getState().window).toBe(before)
  const id = store.actions.openTransientScreen(TICKET_SCREEN.id, { ticket: "t1" })
  expect(bookScreens(store).map(s => s.books)).toEqual([["b1"], ["b2"]])
  expect(currentScreen(store.state.getState().window)).toMatchObject({ id, props: { ticket: "t1" }, transient: true })
  expect(addressOf(store.state.getState().window).screens.map(s => s.id)).not.toContain(id)
  store.actions.closeTransientScreen(id)
  expect(store.state.getState().window.screens.some(s => s.id === id)).toBe(false)
})

test("一時スクリーンがカレントでも、画面の場所のカレントは前の物。ブックスクリーンの無い場所を当てはめると一時スクリーンを捨て、ふつうの 1 枚を残す。一時でないスクリーンは closeTransientScreen で閉じない", () => {
  const store = newStore({ bookScreen: "none" })
  store.actions.showBook("b1")
  const stage = store.actions.openTransientStage()
  store.actions.openBook(stage, "b2")
  const address = store.address()
  expect(address.order.at(-1)).toBe("c2")
  store.actions.closeTransientScreen("c2")
  expect(bookScreens(store).map(s => s.id)).toEqual(["c2", "c3"])
  // AI の show が分けて出す先も、一時スクリーンでなくふつうの 1 枚
  showIn(store, { to: "book", book: "b3", split: true })
  expect(bookScreens(store)).toEqual([
    { id: "c2", books: ["b1", "b3"] },
    { id: "c3", books: ["b2"] },
  ])
  // ブックスクリーンの無い場所（ブラウザで戻った先など）
  store.actions.makeScreenCurrent("c3")
  store.locate({ ...address, screens: address.screens.filter(s => !s.stages), order: ["c1"] })
  expect(bookScreens(store)).toEqual([{ id: "c2", books: ["b1", "b3"] }])
})

test("AI の show は、ステージも split も言わなければ窓に出す（showBook）。0 枚からでも出せる", () => {
  const store = newStore({ bookScreen: "none" })
  showIn(store, { to: "book", book: "b2" })
  expect(bookScreens(store)).toEqual([{ id: "c2", books: ["b2"] }])
  showIn(store, { to: "book", book: "b1" })
  expect(bookScreens(store).map(s => s.books)).toEqual([["b2"], ["b1"]])
  // ステージを言えば、そのステージで差し替える
  const stage = screenOf(store.state.getState().window).current
  showIn(store, { to: "book", book: "b3", stage })
  expect(bookScreens(store).map(s => s.books)).toEqual([["b2"], ["b3"]])
})

test("場所を当てはめても、窓のスクリーンは 2 つまで。ブックスクリーンの無い場所は、今の 1 枚を後ろに残す", () => {
  const store = newStore({ bookScreen: "none" })
  const none = store.address()
  store.actions.showBook("b1")
  const one = store.address()
  store.actions.showBook("b2")
  const two = store.address()
  // 手で書いた場所に 3 枚あれば、カレントにしたのが古い物を閉じる
  const third = { ...(two.screens[2] as (typeof two.screens)[number]), id: "c9" }
  store.locate({ ...two, screens: [...two.screens, third], order: [...two.order, "c9"] })
  expect(bookScreens(store).map(s => s.id)).toEqual(["c3", "c9"])
  // ブラウザの戻るで、ブックスクリーンの無い場所へ: 1 枚を後ろに残し、コントロールセンターが前
  store.locate(one)
  store.locate(none)
  expect(bookScreens(store).length).toBe(1)
  expect(currentKindOf(store.state.getState().window)).toBe("plain-screen")
})

test("2 枚のブックスクリーンから、ブックスクリーンの無い場所へ戻ると、いちばん最近カレントにした 1 枚が残る", () => {
  const store = newStore({ bookScreen: "none" })
  const none = store.address()
  store.actions.showBook("b1")
  store.actions.showBook("b2")
  // 先に開いた b1 をカレントスクリーンにしてから戻る: 残るのは b1 のスクリーン
  store.actions.showBook("b1")
  store.locate(none)
  expect(bookScreens(store).map(s => s.books)).toEqual([["b1"]])
})

test("AI に知らせる見ているもの: 上下に並べて見えているほかのブックスクリーンを alsoShown に同じ形で並べ、見えているスクリーンの何番目か（shownAt。描く順）を付ける。並べていなければ付けない", () => {
  const store = newStore({ bookScreen: "none" })
  const win = () => store.state.getState().window
  const view = () => viewOf(store.catalog.core, store.state.getState()) as Record<string, unknown>
  store.actions.showBook("b1")
  const a = currentScreen(win()).id
  expect("alsoShown" in view() || "shownAt" in view()).toBe(false)
  store.actions.showBook("b2")
  const b = currentScreen(win()).id
  store.actions.setScreenArrangement(SPLIT, { screens: [a, b] })
  const mailbox = store.actions.openScreenId(MAILBOX, {}) as string
  // 上から b1・郵便箱・b2。最近カレントにしたブックスクリーンは b2 なので、上の階層は b2、b1 は alsoShown。郵便箱も番号を取る
  store.actions.setScreenArrangement(SPLIT, { screens: [a, mailbox, b] })
  store.actions.makeScreenCurrent(b)
  expect(view()).toMatchObject({
    current: "book-screen",
    entry: { kind: "book", id: "b2" },
    shownAt: 3,
    alsoShown: [
      { shownAt: 1, entry: { kind: "book", id: "b1" }, page: "p1", stages: [{ entry: { id: "b1" } }], canSplit: true },
    ],
  })
  expect("hidden" in view()).toBe(false)
  // 並べ方を 1 枚ずつに戻すと、付けない
  store.actions.setScreenArrangement(ONE)
  expect("alsoShown" in view() || "shownAt" in view()).toBe(false)
})

test("AI に知らせる見ているもの: 並びの外のブックを開いてから並びの郵便箱へ戻ると、見えている並びのブックを答え、見えていないブックを hidden にしない。開いている物には両方を入れる", () => {
  const store = newStore({ bookScreen: "none" })
  const win = () => store.state.getState().window
  store.actions.showBook("b1")
  const a = currentScreen(win()).id
  const mailbox = store.actions.openScreenId(MAILBOX, {}) as string
  store.actions.setScreenArrangement(SPLIT, { screens: [a, mailbox] })
  store.actions.showBook("b2")
  store.actions.makeScreenCurrent(mailbox)
  expect(shownScreens(store.catalog.core, win())).toEqual([a, mailbox])
  const view = viewOf(store.catalog.core, store.state.getState())
  expect(view).toMatchObject({ current: "plain-screen", entry: { kind: "book", id: "b1" } })
  expect("hidden" in view || "alsoShown" in view).toBe(false)
  // 見えていない b2 も、窓に開いている物として常駐に知らせる（AI はゴミ箱に入れられない）
  expect(openedEntriesOf(store.state.getState())).toEqual(["b1", "b2"])
})

test("AI に知らせる見ているもの: records は、スクリーンアレンジメントが答える見えているスクリーンの順（描く順）に並べ、開いた順でない", () => {
  const instance = withAllShown()
  const { actions, state } = instance
  const core = instance.catalog.core
  const win = () => state.getState().window
  actions.openScreen("@matomezu/taskboard:ticket-screen", { ticket: "t1" })
  const t1 = currentScreen(win()).id
  actions.openScreen("@matomezu/taskboard:ticket-screen", { ticket: "t2" })
  const t2 = currentScreen(win()).id
  // 上から t2・t1 の順に並べる
  actions.setScreenArrangement(SPLIT, { screens: [t2, t1] })
  expect(shownScreens(core, win())).toEqual([t2, t1])
  expect(shownRecords(core, win()).map(r => r.id)).toEqual(["t2", "t1"])
})
