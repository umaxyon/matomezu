// 画面レコード: 定義ごとに 1 件だけ作れ、伝言は鳥レンジに付く。無ければ「作る → 伝言」を runBulk の 1 つのアクションバルクで行う
import { expect, test } from "bun:test"
import { type BirdRange, NO_CONTENT } from "../../../web/src/core/annotation"
import { screenOfStage } from "../../../web/src/core/window"
import { NOTE_STAND } from "../../../web/src/plugins/base/note"
import { NEW_NOTE } from "../../../web/src/plugins/base/note/ids"
import { pluginValueOf } from "../../../web/src/store/plugin-state"
import type { DoneBulk } from "../../../web/src/store/state"
import { joinedWorkroom, newStore, sizedStore } from "../../support"

const ADD = "@matomezu/base:screen-record-add"
const NOTE_ADD = "@matomezu/base:note-add"
const SUBJECT = "@matomezu/base:screen-record"
const ABOUT = { kind: "dialog", id: "@matomezu/base:settings" } as const
const RANGE: BirdRange = { regions: ["@matomezu/base:dialog"], x: 0.1, y: 0.2, w: 0.3, h: 0.4, content: NO_CONTENT }
type Perform = (id: string, args: unknown, on?: unknown) => { ok: boolean; result?: unknown }
const performIn = (store: ReturnType<typeof newStore>) => store.actions.perform as unknown as Perform

const screenRecords = (store: ReturnType<typeof newStore>) =>
  Object.values(store.state.getState().records[SUBJECT] ?? {}) as { id: string; about: unknown; title: string }[]

// 画面レコードが在ればその id に、無ければ作ってから（fill で）伝言を付ける
function noteOn(store: ReturnType<typeof newStore>, room: string, text: string) {
  const had = screenRecords(store).find(r => JSON.stringify(r.about) === JSON.stringify(ABOUT))
  const note = { workroom: room, anchors: [RANGE], text, removeOnRead: false }
  if (had)
    return store.actions.runBulk([{ action: NOTE_ADD, args: note, on: { subject: SUBJECT, record: had.id }, fill: [] }])
  return store.actions.runBulk([
    { action: ADD, args: { about: ABOUT, title: "設定" }, on: "none", fill: [] },
    {
      action: NOTE_ADD,
      args: note,
      on: { subject: SUBJECT, record: "x" },
      fill: [{ into: "on.record", result: 0, path: "screenRecord" }],
    },
  ])
}

test("画面レコードが無ければ作って伝言を付け、二度目の伝言でも画面レコードは 1 つ", () => {
  const store = newStore()
  const room = joinedWorkroom(store)
  expect(noteOn(store, room, "ここ")).toMatchObject({ ok: true })
  expect(noteOn(store, room, "そこ")).toMatchObject({ ok: true })
  const records = screenRecords(store)
  expect(records).toHaveLength(1)
  const notes = store.state.getState().recordAnnotations?.[SUBJECT]?.[records[0]!.id] ?? []
  expect(notes.map(n => (n.props as { text: string }).text)).toEqual(["ここ", "そこ"])
  expect(notes[0]!.anchors).toEqual([RANGE])
})

test("同じ定義の画面レコードが在れば、作るアクションは断られ、伝言も付かない", () => {
  const store = newStore()
  const room = joinedWorkroom(store)
  expect(performIn(store)(ADD, { about: ABOUT, title: "設定" })).toMatchObject({ ok: true })
  const again = store.actions.runBulk([
    { action: ADD, args: { about: ABOUT, title: "設定" }, on: "none", fill: [] },
    {
      action: NOTE_ADD,
      args: { workroom: room, anchors: [RANGE], text: "ここ", removeOnRead: false },
      on: { subject: SUBJECT, record: "x" },
      fill: [{ into: "on.record", result: 0, path: "screenRecord" }],
    },
  ])
  expect(again).toMatchObject({ ok: false, at: 0 })
  expect(screenRecords(store)).toHaveLength(1)
  // 別の定義なら作れる
  expect(performIn(store)(ADD, { about: { kind: "screen", id: ABOUT.id }, title: "設定" })).toMatchObject({ ok: true })
})

test("画面レコードには鳥レンジだけが付き、id のアンカーは付かない", () => {
  const store = newStore()
  const room = joinedWorkroom(store)
  const made = performIn(store)(ADD, { about: ABOUT, title: "設定" })
  const id = made.ok ? (made.result as { screenRecord: string }).screenRecord : ""
  const done = performIn(store)(
    NOTE_ADD,
    { workroom: room, anchors: [id], text: "ここ", removeOnRead: false },
    { subject: SUBJECT, record: id },
  )
  expect(done.ok).toBe(false)
})

test("作るアクションと伝言は 1 つのアクションバルクで送る（常駐が先に画面レコードを持っていれば、バルクごと断る）", async () => {
  const sent: DoneBulk[] = []
  const store = sizedStore({
    observe: (bulk: DoneBulk) => {
      sent.push(bulk)
      return Promise.resolve({ ok: true })
    },
  })
  const room = joinedWorkroom(store)
  await Promise.resolve()
  sent.length = 0
  expect(noteOn(store, room, "ここ")).toMatchObject({ ok: true })
  await Promise.resolve()
  expect(sent.map(b => b.map(d => d.action))).toEqual([[ADD, NOTE_ADD]])
})

test("画面のスタンドで送ると、画面レコードが無ければ作って伝言を付け、在ればそれに付ける", () => {
  const store = newStore()
  const room = joinedWorkroom(store)
  const screen = screenOfStage(store.state.getState().window, "s1")?.id ?? ""
  const send = (text: string) => {
    store.setPluginState(NOTE_STAND.id, screen, {
      on: { screen: ABOUT, title: "設定" },
      note: NEW_NOTE,
      anchors: [RANGE],
      texts: {},
      workroom: room,
      text,
      removeOnRead: false,
    })
    return store.actions.command("s1", "@matomezu/base:note-send")
  }
  expect(send("ここ")).toBe(true)
  expect(send("そこ")).toBe(true)
  const records = screenRecords(store)
  expect(records.map(r => r.title)).toEqual(["設定"])
  const notes = store.state.getState().recordAnnotations?.[SUBJECT]?.[records[0]!.id] ?? []
  expect(notes.map(n => (n.props as { text: string }).text)).toEqual(["ここ", "そこ"])
})

test("伝えるコマンドに画面と囲んだ所を渡すと、その画面に付ける新しい伝言のスタンドを開く（書き始めは引用から）", () => {
  const store = newStore()
  joinedWorkroom(store)
  const screen = screenOfStage(store.state.getState().window, "s1")?.id ?? ""
  const { content: _content, ...range } = RANGE
  expect(
    store.actions.command("s1", "@matomezu/base:tell-ai", { screen: ABOUT, title: "設定", range, quote: "> 見出し" }),
  ).toBe(true)
  expect(pluginValueOf(store.state.getState().pluginValues, screen, NOTE_STAND)).toMatchObject({
    on: { screen: ABOUT, title: "設定" },
    note: NEW_NOTE,
    anchors: [RANGE],
    text: "> 見出し",
  })
})
