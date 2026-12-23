// 使い方のツアー「基本のチュートリアル」: 4 つのツアーの場面を、明るくした所だけを押して通す。
// 練習で作った物は窓の中だけにあり、終えても途中でやめても、すべて消えて開始前の場所に戻る
import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import { buildCoreCatalog } from "../../../web/src/core/core-catalog"
import { backyardIdOf } from "../../../web/src/core/folders"
import { NO_STAGE } from "../../../web/src/core/stage"
import { currentScreen, currentStageOf } from "../../../web/src/core/window"
import { landmarkElements } from "../../../web/src/plugins/base/landmark/landmarks"
import { BIRD_TOOL, NOTE_LAST_RECIPIENT } from "../../../web/src/plugins/base/note"
import { TOUR_RUN } from "../../../web/src/plugins/base/tour-run/state"
import { USAGE_TOUR_CHECK, USAGE_TOURS_DIALOG } from "../../../web/src/plugins/base/usage-tour/usage-tour"
import { TICKET as TICKET_SUBJECT } from "../../../web/src/plugins/taskboard/ticket"
import { TICKET_ADD_LANDMARK } from "../../../web/src/plugins/taskboard/tour"
import { TUTORIAL } from "../../../web/src/plugins/taskboard/tutorial"
import { pluginValueOf, WINDOW_PLACE } from "../../../web/src/store/plugin-state"
import { SAMPLE_BOOKS } from "../../sample-books"
import { renderScreen } from "../../screen"
import { BUILTIN_PARTS, joinedWorkroom, worldRows } from "../../support"

// 窓の中で見えているかは大きさで測るので、テストの間はどの要素にも大きさを持たせる
const rect = HTMLElement.prototype.getBoundingClientRect
const media = globalThis.matchMedia
beforeAll(() => {
  HTMLElement.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 10, 10)
  globalThis.matchMedia = (query: string) =>
    Object.defineProperty(media(query), "matches", { value: query.includes("reduced-motion") })
})
afterAll(() => {
  HTMLElement.prototype.getBoundingClientRect = rect
  globalThis.matchMedia = media
})
afterEach(cleanup)

type Store = ReturnType<typeof renderScreen>
const BASE = "@matomezu/base:"
const TICKET = TICKET_SUBJECT.id

async function frames(count = 4) {
  for (let i = 0; i < count; i++) await act(() => new Promise<void>(done => requestAnimationFrame(() => done())))
}
const runOf = (store: Store) => pluginValueOf(store.state.getState().pluginValues, WINDOW_PLACE, TOUR_RUN)
const rows = (store: Store, kind: string) =>
  Object.values(store.state.getState().records[kind] ?? {}) as Record<string, unknown>[]

// 見本の書庫に、ワーカーブックを置くバックヤードを足した世界
function world() {
  const rows = worldRows(SAMPLE_BOOKS)
  const yard = `${BASE}tickets-history`
  const folders = [...rows.folders, { folderRole: "backyard", id: backyardIdOf(yard), backyard: yard, lineup: [] }]
  return { ...rows, folders, settings: {} } as Parameters<Store["receive"]>[0]
}

async function started(prepare: (store: Store) => void = () => {}) {
  const store = renderScreen()
  act(() => store.receive(world(), []))
  act(() => prepare(store))
  const before = { records: store.state.getState().records, screen: currentScreen(store.state.getState().window).def }
  act(() => store.actions.openDialog("s1", USAGE_TOURS_DIALOG.id))
  const row = within(screen.getByRole("dialog", { name: "matomezu ヘルプセンター" }))
    .getAllByRole("listitem")
    .find(li => li.textContent?.includes("基本のチュートリアル"))!
  fireEvent.click(within(row).getByRole("button", { name: "始める" }))
  await frames()
  return { store, before }
}

async function clickButton(name: string) {
  fireEvent.click(screen.getByRole("button", { name }))
  await frames()
}

async function waitFor(text: string) {
  for (let i = 0; i < 30 && !document.body.textContent?.includes(text); i++) await frames(1)
  expect({ text, shown: document.body.textContent?.includes(text) }).toEqual({ text, shown: true })
}

// 吹き出しに text が出るのを待ち、ランドマーク name の物を押す
async function press(name: string, text: string) {
  await waitFor(text)
  const el = landmarkElements(name)[0]
  expect({ name, found: el !== undefined }).toEqual({ name, found: true })
  fireEvent.click(el as HTMLElement)
  await frames()
}

async function askAI() {
  await clickButton("やってみる")
  await press(TICKET_ADD_LANDMARK.id, "［＋ チケット］を押します")
  expect(screen.getByRole<HTMLTextAreaElement>("textbox").value ?? "").toContain("来週の勉強会の準備をしたい")
  await press(`${BASE}note-send`, "［伝言］を押します")
}

// ツアーの場面 1 を済ませ、ツアーの場面 2 の伝言のスタンドを開く所まで進める
async function toStand(store: Store) {
  await askAI()
  await waitFor("チケットが出来ました")
  await clickButton("次の場面へ")
  await clickButton("やってみる")
  await press(`${BASE}tool-switch-to-bird`, "鳥ツールを押します")
  const ticket = rows(store, TICKET)[0]?.id as string
  const screenId = currentScreen(store.state.getState().window).id
  act(() => {
    store.actions.command(screenId, `${BASE}tell-ai`, { anchors: [ticket], record: { subject: TICKET, id: ticket } })
  })
  await frames()
}

test("4 つのツアーの場面を通すと、練習用のチケットが完了し、終えるとすべて消えて始める前に戻る", async () => {
  const { store, before } = await started()
  expect(screen.getByRole("heading", { name: "AI にやりたい事を頼む" })).toBeTruthy()
  expect(screen.getByRole("img", { name: "AI への 2 つの頼み方" })).toBeTruthy()
  await askAI()
  await waitFor("チケットが出来ました")
  expect(rows(store, TICKET)).toMatchObject([{ assignees: [] }])
  const lane = rows(store, TICKET)[0]?.lane

  await clickButton("次の場面へ")
  await clickButton("やってみる")
  await press(`${BASE}tool-switch-to-bird`, "鳥ツールを押します")
  await waitFor("チケットを押します")
  // 鳥ツールの押しを受けるレイヤーは CSS の要る所で、ここでは働かない。押したときと同じコマンドで開く（押すのは e2e）
  const ticket = rows(store, TICKET)[0]?.id as string
  const screenId = currentScreen(store.state.getState().window).id
  act(() => {
    store.actions.command(screenId, `${BASE}tell-ai`, { anchors: [ticket], record: { subject: TICKET, id: ticket } })
  })
  await frames()
  await press(`${BASE}note-direct-tab`, "どちらかを押します")
  await press(`${BASE}note-hand-direct`, "［担当にする］を押します")
  await waitFor("AI が作業を始めました")
  expect((rows(store, TICKET)[0] as { assignees: string[] }).assignees).toHaveLength(1)
  expect(rows(store, TICKET)[0]?.lane).not.toBe(lane)

  await clickButton("次の場面へ")
  await clickButton("やってみる")
  await press("@matomezu/control-center:mailbox-button", "郵便箱を押します")
  await press(`${BASE}inbox-question-tab-to-open`, "「質問」のタブを押します")
  await press(`${BASE}tour-mail-row`, "届いた郵便を押します")
  await press(`${BASE}tour-mail-open`, "問いを開きます")
  expect(landmarkElements("@matomezu/question:question-choice-to-pick")).toHaveLength(2)
  await press("@matomezu/question:question-choice-to-pick", "好きな答えを選びます")
  await press("@matomezu/question:question-next", "［次へ］を押します")
  await press("@matomezu/question:question-submit", "［サブミット］を押します")
  await waitFor("答えが AI に届きました")

  await clickButton("次の場面へ")
  await clickButton("やってみる")
  await press("@matomezu/control-center:mailbox-button", "郵便箱を押します")
  // 前のツアーの場面の郵便は指さない
  await press(`${BASE}inbox-ai-tab-to-open`, "「AI」のタブを押します")
  expect(landmarkElements(`${BASE}tour-mail-row`)).toHaveLength(1)
  await press(`${BASE}tour-mail-row`, "届いた郵便を押します")
  await press(`${BASE}tour-mail-close-ok`, "［閉じてOK］を押します")
  await waitFor("チケットが完了しました")

  await clickButton("次へ")
  expect(screen.getByRole("heading", { name: "ひと通りできました" })).toBeTruthy()
  await clickButton("終わる")
  expect(runOf(store)).toBeUndefined()
  expect(store.state.getState().records).toEqual(before.records)
  expect(currentScreen(store.state.getState().window).def).toBe(before.screen)
}, 30_000) // 4 場面を続けて操作するので、負荷が高いと既定の 5 秒を超える

test("［代わりに進める］だけでもツアーの場面が終わり、［やめる］で確かめてから、すべて消える", async () => {
  const { store, before } = await started()
  await clickButton("やってみる")
  for (let i = 0; i < 6 && !document.body.textContent?.includes("チケットが出来ました"); i++)
    await clickButton("代わりに進める")
  await waitFor("チケットが出来ました")
  await clickButton("やめる")
  await clickButton("開始前の場所に戻る")
  expect(runOf(store)).toBeUndefined()
  expect(store.state.getState().records).toEqual(before.records)
  expect(currentScreen(store.state.getState().window).def).toBe(before.screen)
})

test("ツアーの場面 2 は、管理者に［振ってください］と頼んでも、練習用の AI が担当になって終わる", async () => {
  const { store } = await started()
  await toStand(store)
  await press(`${BASE}note-hand-by-admin`, "どちらかを押します")
  await waitFor("AI が作業を始めました")
  expect(notes(store)).toEqual([])
  expect((rows(store, TICKET)[0] as { assignees: string[] }).assignees).toHaveLength(1)
})

test("ツアーの場面の after・ends が、無いアクション・ほかのプラグインの物を名指す、同じアクションで 2 度作るときは error", () => {
  const data = TUTORIAL.data as unknown as { tourData: string[]; scenes: Record<string, unknown>[] }
  const codes = (scene: object, id: string = TUTORIAL.id) => {
    const value = { ...TUTORIAL, id, data: { ...data, scenes: [{ ...data.scenes[0], ...scene }] } }
    const enumValues = [...BUILTIN_PARTS.enumValues.filter(v => v.id !== TUTORIAL.id), value]
    const catalog = buildCoreCatalog({ ...BUILTIN_PARTS, enumValues } as typeof BUILTIN_PARTS)
    return USAGE_TOUR_CHECK(catalog).map(p => p.code)
  }
  expect(codes({})).toEqual([])
  expect(codes({ after: [`${BASE}nothing`] })).toEqual(["E452"])
  expect(codes({ ends: [`${BASE}nothing`] })).toEqual(["E452"])
  expect(codes({ after: [`${BASE}mail-send`] })).toContain("E453")
  expect(codes({ after: [data.tourData[0]] })).toEqual(["E458"])
  // 追加プラグインの値は、ビルトインの物を名指せない（tourData の 2 つ・after・ends）
  expect(codes({}, "@someone/tours:tutorial")).toEqual(["E457", "E457", "E457", "E457"])
})

const notes = (store: Store) =>
  Object.values(store.state.getState().recordAnnotations)
    .flatMap(Object.values)
    .flat()
    .map(a => (a as { props: { workroom: string } }).props)

test("本物の管理者がいても、伝言は練習用の AI に届き、ツアーの場面が終わると消える", async () => {
  const { store } = await started(s => void joinedWorkroom(s, "本物"))
  const practice = rows(store, `${BASE}workroom`).find(r => r.name === "練習用の AI")
  expect(practice).toBeDefined()
  const sent: unknown[] = []
  const stop = store.state.subscribe(() => sent.push(...notes(store)))
  await askAI()
  await waitFor("チケットが出来ました")
  stop()
  expect(sent).toContainEqual(expect.objectContaining({ workroom: practice?.id }))
  expect(notes(store)).toEqual([])
  await clickButton("やめる")
  await clickButton("開始前の場所に戻る")
  expect(notes(store)).toEqual([])
  expect(rows(store, `${BASE}admin-mark`)).not.toMatchObject([{ workroom: practice?.id }])
})

const toolPlace = (store: Store) => {
  const screen = currentScreen(store.state.getState().window)
  const stage = currentStageOf(screen)
  return stage === NO_STAGE ? screen.id : stage
}
const toolNow = (store: Store) =>
  document.querySelector(`[data-stage="${toolPlace(store)}"]`)?.getAttribute("data-tool")

test("続くツアー用データを作れなければ、知らせを出してツアーを終え、練習の物を残さない", async () => {
  const { store, before } = await started()
  await clickButton("やってみる")
  await press(TICKET_ADD_LANDMARK.id, "［＋ チケット］を押します")
  const run = runOf(store) as object
  act(() => store.setPluginStates([[TOUR_RUN.id, WINDOW_PLACE, { ...run, made: {} }]]))
  await press(`${BASE}note-send`, "［伝言］を押します")
  await waitFor("ツアーを続けられませんでした")
  expect(runOf(store)).toBeUndefined()
  expect(store.state.getState().records).toEqual(before.records)
})

test("鳥ツールのまま、スクリーンを 2 枚開いて始めても進み、やめると元のスクリーンと道具に戻る", async () => {
  const { store } = await started(s => {
    joinedWorkroom(s, "本物") // 伝言の宛先が無いと、鳥ツールは使えない
    s.actions.openToStage({ to: "book", book: Object.keys(s.state.getState().books)[0] as string }, NO_STAGE)
    s.actions.setTool(toolPlace(s), BIRD_TOOL.id)
  })
  const { window: win } = store.state.getState()
  const open = win.screens.map(s => s.id)
  expect(open.length).toBeGreaterThan(1)
  await askAI()
  await waitFor("チケットが出来ました")
  await clickButton("やめる")
  await clickButton("開始前の場所に戻る")
  expect(store.state.getState().window.screens.map(s => s.id)).toEqual(open)
  expect(toolNow(store)).toBe(BIRD_TOOL.id)
})

test("前に本物の AI を送り先に選んでいれば、練習用の AI を選ぶまで［担当にする］へ進まない", async () => {
  const { store } = await started(s => {
    const real = joinedWorkroom(s, "本物")
    s.setPluginStates([[NOTE_LAST_RECIPIENT.id, WINDOW_PLACE, real]])
  })
  await toStand(store)
  await press(`${BASE}note-direct-tab`, "どちらかを押します")
  await waitFor("練習用の AI を選びます")
  expect(landmarkElements(`${BASE}note-hand-direct`)).toHaveLength(0)
  await press(`${BASE}note-practice-recipient`, "練習用の AI を選びます")
  await press(`${BASE}note-hand-direct`, "［担当にする］を押します")
  await waitFor("AI が作業を始めました")
})
