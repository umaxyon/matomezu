// 伝言（base のアノテーションの種類）: ブックのデータとは別に持ち、付ける・変える・消すのは利用者だけで、AI は読んだと知らせるだけ。
// ロック中のブックにも付けられ、画面の履歴に入らず、アンカーの物が全部無くなると消える

import { expect, test } from "bun:test"
import { z } from "zod"
import { USER } from "../../../web/src/core/actor"
import type { Anchors, Annotation } from "../../../web/src/core/annotation"
import { pagesOf } from "../../../web/src/core/book"
import { defineAction, NO_CONTROL_CENTER } from "../../../web/src/core/def/action"
import { performIn } from "../../../web/src/core/perform-world"
import type { Book } from "../../../web/src/core/schema/book"
import { screenOfStage, stageToolOf } from "../../../web/src/core/window"
import { NO_RECIPIENT, NOTE_STAND, noteSendOf, shownRecipient, shownTab } from "../../../web/src/plugins/base/note"
import { expiryOutlook } from "../../../web/src/plugins/base/note/expiry"
import { directChoice } from "../../../web/src/plugins/base/note/first-recipient"
import { NEW_NOTE } from "../../../web/src/plugins/base/note/ids"
import { pluginValueOf } from "../../../web/src/store/plugin-state"
import { testPage } from "../../lineup"
import { CORE_CATALOG, joinedWorkroom, newStore, sizedStore } from "../../support"

const MD = testPage("@matomezu/markdown:markdown", "m", { text: "" })

type Drawing = Book
const ON = { page: "p1" }

// 見本のブック b1 の最初のページに箱を 2 つ置いた store
function ready() {
  const store = sizedStore()
  const page = pagesOf(store.state.getState().books.b1 as Drawing)[0]!.id
  const place = (x: number) =>
    store.actions.perform(
      "@matomezu/paper:item-place",
      { item: "@matomezu/box:shape-nest-box", at: { x, y: 40 } },
      { page },
    )
  const [a, b] = [place(40), place(400)].map(done => (done.ok ? (done.result as { item: string }).item : "")) as [
    string,
    string,
  ]
  const notes = (): readonly Annotation[] => store.state.getState().annotations.p1 ?? []
  const room = joinedWorkroom(store)
  return { store, page, a, b, notes, room }
}

const ADD = "@matomezu/base:note-add"
const UPDATE = "@matomezu/base:note-update"
const READ = "@matomezu/base:note-read"
const TALKED = "@matomezu/base:note-talked"
const REMOVE = "@matomezu/base:note-remove"

test("伝言を付けると、ブックとは別に持ち、id を返す。吹き出しは既定で出す。文が空か空白だけなら付けない（文の無い印はマーク）", () => {
  const { store, a, b, notes, room } = ready()
  const before = store.state.getState().books.b1
  const done = store.actions.perform(ADD, { workroom: room, anchors: [a, b], text: "見て", removeOnRead: false }, ON)
  expect(done).toMatchObject({ ok: true, result: { note: expect.any(String) } })
  expect(store.state.getState().books.b1).toBe(before)
  expect(notes()).toEqual([
    {
      id: done.ok ? (done.result as { note: string }).note : "",
      annotation: "@matomezu/base:note",
      anchors: [a, b],
      props: { workroom: room, text: "見て", bubble: true, addedAt: expect.any(String), removeOnRead: false },
    },
  ])
  expect(store.actions.perform(ADD, { workroom: room, anchors: [a], text: "", removeOnRead: false }, ON).ok).toBe(false)
  expect(store.actions.perform(ADD, { workroom: room, anchors: [a], text: " \n ", removeOnRead: false }, ON).ok).toBe(
    false,
  )
})

test("同じ物を重ねて渡しても、付ける先は 1 つにまとめる。付ける先が空なら付けない", () => {
  const { store, a, b, notes, room } = ready()
  expect(
    store.actions.perform(ADD, { workroom: room, anchors: [a, b, a], text: "見て", removeOnRead: false }, ON).ok,
  ).toBe(true)
  expect(notes().map(n => n.anchors)).toEqual([[a, b]])
  expect(store.actions.perform(ADD, { workroom: room, anchors: [], text: "見て", removeOnRead: false }, ON).ok).toBe(
    false,
  )
})

test("ブックに無い物や、ページそのものには伝言を付けられない", () => {
  const { store, page, notes, room } = ready()
  for (const anchors of [["nothing"], [page]])
    expect(store.actions.perform(ADD, { workroom: room, anchors, text: "x", removeOnRead: false }, ON)).toMatchObject({
      ok: false,
      reason: "refused",
    })
  expect(notes()).toEqual([])
})

test("ロック中のブックにも伝言を付け・変え・消せる（ロックはアノテーションを止めない）", () => {
  const { store, a, notes, room } = ready()
  expect(store.actions.perform("@matomezu/base:book-lock", {}, { book: "b1" }).ok).toBe(true)
  expect(store.actions.perform(ADD, { workroom: room, anchors: [a], text: "x", removeOnRead: false }, ON).ok).toBe(true)
  const id = notes()[0]!.id
  expect(store.actions.perform(UPDATE, { note: id, text: "y" }, ON).ok).toBe(true)
  expect(store.actions.perform(REMOVE, { note: id }, ON).ok).toBe(true)
  expect(notes()).toEqual([])
})

test("ロック中のページにも伝言を付け・変え・消せる（ロックは、宛先のページを渡されても、アノテーションを止めない）", () => {
  const { store, page, a, notes, room } = ready()
  expect(store.actions.perform("@matomezu/base:page-lock", {}, { page }).ok).toBe(true)
  expect(store.actions.perform(ADD, { workroom: room, anchors: [a], text: "x", removeOnRead: false }, ON).ok).toBe(true)
  const id = notes()[0]!.id
  expect(store.actions.perform(UPDATE, { note: id, text: "y" }, ON).ok).toBe(true)
  expect(store.actions.perform(REMOVE, { note: id }, ON).ok).toBe(true)
  expect(notes()).toEqual([])
})

test("ほかのページの物には伝言を付けられない。ページを消すと、そのページの伝言も消える（ほかのページの伝言は残る）", () => {
  const { store, page, a, notes, room } = ready()
  const added = store.actions.perform(
    "@matomezu/base:page-add",
    { type: "@matomezu/drawing:drawing", title: "2" },
    { book: "b1" },
  )
  const second = added.ok ? (added.result as { page: string }).page : ""
  const placed = store.actions.perform(
    "@matomezu/paper:item-place",
    { item: "@matomezu/box:shape-nest-box", at: { x: 40, y: 40 } },
    { page: second },
  )
  const other = placed.ok ? (placed.result as { item: string }).item : ""
  expect(
    store.actions.perform(ADD, { workroom: room, anchors: [other], text: "x", removeOnRead: false }, ON),
  ).toMatchObject({ ok: false })
  expect(
    store.actions.perform(ADD, { workroom: room, anchors: [other], text: "二", removeOnRead: false }, { page: second })
      .ok,
  ).toBe(true)
  expect(store.actions.perform(ADD, { workroom: room, anchors: [a], text: "一", removeOnRead: false }, ON).ok).toBe(
    true,
  )
  expect(store.actions.perform("@matomezu/base:page-remove", { page: second }, { book: "b1" }).ok).toBe(true)
  expect(Object.keys(store.state.getState().annotations)).toEqual([page])
  expect(notes().map(n => (n.props as { text: string }).text)).toEqual(["一"])
})

test("伝言は画面の履歴に入らない", async () => {
  const { store, a, room } = ready()
  await Promise.resolve()
  const before = store.state.getState().history.b1
  store.actions.perform(ADD, { workroom: room, anchors: [a], text: "x", removeOnRead: false }, ON)
  await Promise.resolve()
  expect(store.state.getState().history.b1).toBe(before)
})

test("アンカーの物を消すとアンカーから外れ、全部消えると伝言も消える。Undo で物が戻っても伝言は戻らない", async () => {
  const { store, page, a, b, notes, room } = ready()
  await Promise.resolve()
  store.actions.perform(ADD, { workroom: room, anchors: [a, b], text: "x", removeOnRead: false }, ON)
  store.actions.perform(ADD, { workroom: room, anchors: [a], text: "y", removeOnRead: false }, ON)
  expect(store.actions.perform("@matomezu/paper:item-remove", { items: [a] }, { page }).ok).toBe(true)
  expect(notes().map(n => n.anchors)).toEqual([[b]])
  await Promise.resolve()
  expect(store.actions.perform("@matomezu/paper:item-remove", { items: [b] }, { page }).ok).toBe(true)
  expect(notes()).toEqual([])
  expect(store.state.getState().annotations).toEqual({})
  await Promise.resolve()
  expect(store.actions.command("s1", "@matomezu/base:undo")).toBe(true)
  expect(pagesOf(store.state.getState().books.b1 as Drawing)[0]!.items!.map(i => i.id)).toContain(b)
  expect(notes()).toEqual([])
})

test("空室か無いワークルームへは、伝言もマークも付けられず、送り直せない。吹き出しなど送り直さない変更と既読は通る", () => {
  const { store, a, b, notes, room } = ready()
  const vacant = (
    store.actions.perform as unknown as (id: string, args: unknown) => { result: Record<string, string> }
  )("@matomezu/base:workroom-add", { name: "空き", bird: "@matomezu/base:bird-kind-inko" }).result.workroom!
  const refused = { ok: false, reason: "denied", permission: "@matomezu/base:recipient-present" }
  for (const to of [vacant, "nowhere"]) {
    expect(
      store.actions.perform(ADD, { workroom: to, anchors: [a], text: "x", removeOnRead: false }, ON),
    ).toMatchObject(refused)
    expect(store.actions.perform("@matomezu/base:mark-add", { workroom: to, anchors: [b] }, ON)).toMatchObject(refused)
  }
  expect(store.actions.perform(ADD, { workroom: room, anchors: [a], text: "x", removeOnRead: false }, ON).ok).toBe(true)
  const id = notes()[0]!.id
  const screen = screenOfStage(store.state.getState().window, "s1")?.id ?? ""
  const resend = (text: string) => {
    store.setPluginState(NOTE_STAND.id, screen, { on: ON, note: id, text })
    return store.actions.command("s1", "@matomezu/base:note-send")
  }
  expect(resend("w")).toBe(true)
  expect(store.actions.perform(READ, { note: id }, ON).ok).toBe(true)
  // 参加者が抜けて空室になったワークルームへ
  const records = store.state.getState().records["@matomezu/base:participant"] ?? {}
  const who = Object.entries(records).find(([, r]) => (r as { workroom?: string }).workroom === room)![0]
  expect(store.actions.perform("@matomezu/base:participant-remove", {}, { record: who } as never).ok).toBe(true)
  expect(store.actions.perform(UPDATE, { note: id, bubble: false }, ON).ok).toBe(true)
  expect(store.actions.perform(UPDATE, { note: id, text: "y" }, ON)).toMatchObject(refused)
  // スタンドの送るコマンドも、空室へは送り直さない
  expect(resend("z")).toBe(false)
})

test("AI が読んだと知らせると既読になり、伝言は残る。既読のものは既読にできない", () => {
  const { store, a, notes, room } = ready()
  store.actions.perform(ADD, { workroom: room, anchors: [a], text: "読んで", removeOnRead: false }, ON)
  const id = notes()[0]!.id
  expect(store.actions.perform(READ, { note: id }, ON).ok).toBe(true)
  expect(notes().map(n => n.id)).toEqual([id])
  expect((notes()[0]!.props as { readAt?: string }).readAt).toBeString()
  expect(store.actions.perform(READ, { note: id }, ON).ok).toBe(false)
})

test("読んだら消す伝言も、AI が読んだと知らせると既読になる（消すのは期限の仕組み）。読んだら消すかは変えられ、変えても既読のまま。同じ値なら断る", () => {
  const { store, a, notes, room } = ready()
  store.actions.perform(ADD, { workroom: room, anchors: [a], text: "読んで", removeOnRead: true }, ON)
  const id = notes()[0]!.id
  const props = () => notes()[0]!.props as { readAt?: string; removeOnRead: boolean }
  expect(props().removeOnRead).toBe(true)
  expect(store.actions.perform(READ, { note: id }, ON).ok).toBe(true)
  expect(props().readAt).toBeString()
  expect(store.actions.perform(UPDATE, { note: id, removeOnRead: true }, ON).ok).toBe(false)
  expect(store.actions.perform(UPDATE, { note: id, removeOnRead: false }, ON).ok).toBe(true)
  expect(props()).toMatchObject({ removeOnRead: false, readAt: expect.any(String) })
})

test("文を変えると未読に戻る。吹き出しだけを変えても既読のまま。何も変わらなければ断る", () => {
  const { store, a, notes, room } = ready()
  store.actions.perform(ADD, { workroom: room, anchors: [a], text: "直して", removeOnRead: false }, ON)
  const id = notes()[0]!.id
  const props = () => notes()[0]!.props as { text: string; bubble: boolean; readAt?: string }
  store.actions.perform(READ, { note: id }, ON)
  expect(store.actions.perform(UPDATE, { note: id, bubble: true }, ON).ok).toBe(false)
  expect(store.actions.perform(UPDATE, { note: id, text: "直して" }, ON).ok).toBe(false)
  expect(store.actions.perform(UPDATE, { note: id, bubble: false }, ON).ok).toBe(true)
  expect(props()).toMatchObject({ bubble: false, readAt: expect.any(String) })
  expect(store.actions.perform(UPDATE, { note: id, text: "やっぱり" }, ON).ok).toBe(true)
  expect(props().text).toBe("やっぱり")
  expect(props().readAt).toBeUndefined()
})

test("画像を添えて付けられ（3 枚まで、重ねない）、画像を変えると未読に戻る。同じ並びなら断り、空の並びで外す", () => {
  const { store, a, notes, room } = ready()
  const [p1, p2, p3, p4] = ["1", "2", "3", "4"].map(c => c.repeat(64)) as [string, string, string, string]
  const add = (images: string[]) =>
    store.actions.perform(ADD, { workroom: room, anchors: [a], text: "見て", images, removeOnRead: false }, ON).ok
  expect(add([p1, p2, p3, p4])).toBe(false)
  expect(add([p1, p1])).toBe(false)
  expect(add([p1])).toBe(true)
  const id = notes()[0]!.id
  const props = () => notes()[0]!.props as { images?: string[]; readAt?: string }
  expect(props().images).toEqual([p1])
  store.actions.perform(READ, { note: id }, ON)
  expect(store.actions.perform(UPDATE, { note: id, images: [p1] }, ON).ok).toBe(false)
  expect(store.actions.perform(UPDATE, { note: id, images: [p1, p2] }, ON).ok).toBe(true)
  expect(props()).toEqual(expect.objectContaining({ images: [p1, p2] }))
  expect(props().readAt).toBeUndefined()
  store.actions.perform(READ, { note: id }, ON)
  expect(store.actions.perform(UPDATE, { note: id, images: [] }, ON).ok).toBe(true)
  expect("images" in props()).toBe(false)
  expect(props().readAt).toBeUndefined()
})

test("ブックをゴミ箱に入れると、そのブックの伝言も消える（戻しても戻らない）", () => {
  const { store, a, notes, room } = ready()
  store.actions.perform(ADD, { workroom: room, anchors: [a], text: "x", removeOnRead: false }, ON)
  expect(store.actions.perform("@matomezu/base:entry-trash", { entry: "b1" }).ok).toBe(true)
  expect(notes()).toHaveLength(0)
  expect(store.actions.perform("@matomezu/base:entry-restore", { entry: "b1" }).ok).toBe(true)
  expect(notes()).toHaveLength(0)
})

test("AI は伝言を付け・変え・消せない（利用者だけ）が、読んだと知らせられる", () => {
  const { store, a, notes, room } = ready()
  store.actions.perform(ADD, { workroom: room, anchors: [a], text: "x", removeOnRead: false }, ON)
  const id = notes()[0]!.id
  const s = store.state.getState()
  const world = {
    pages: s.pages,
    folders: s.folders,
    settings: s.settings,
    annotations: s.annotations,
    participants: [],
    records: {},
    counters: {},
  }
  const ctx = {
    catalog: CORE_CATALOG,
    controlCenter: NO_CONTROL_CENTER,
    lang: "en" as const,
    newId: () => "n",
    now: "t",
    today: "2026-01-01",
  }
  const as = (workroom: string) => (action: string, args: unknown) =>
    performIn(world, action, args, ON, { ...ctx, actor: { kind: "ai", workroom: { id: workroom } } })
  const ai = as(room)
  const refused = { ok: false, reason: "not-allowed" } as const
  expect(ai(ADD, { workroom: room, anchors: [a], text: "y", removeOnRead: false })).toEqual(refused)
  expect(ai(UPDATE, { note: id, text: "y" })).toEqual(refused)
  expect(ai(REMOVE, { note: id })).toEqual(refused)
  // 読んだと知らせられるのは送り先のワークルームの AI だけ
  expect(as("other")(READ, { note: id }).ok).toBe(false)
  expect(ai(READ, { note: id }).ok).toBe(true)
})

test("伝言の付ける先は変えられない（note-update は付ける先を受けない）", () => {
  const { store, a, b, notes, room } = ready()
  store.actions.perform(ADD, { workroom: room, anchors: [a], text: "見て", removeOnRead: false }, ON)
  const id = notes()[0]!.id
  expect(store.actions.perform(UPDATE, { note: id, anchors: [b] } as never, ON).ok).toBe(false)
  expect(notes()[0]!.anchors).toEqual([a])
})

test("利用者トリガートークのとき（note-talked）は、話しかけた AI のワークルームに送った、読まれていて会話の時点の無い伝言（読んだら消す物でない）にだけ会話の時点を付ける。文を変えると会話の時点も外れる", () => {
  const { store, a, b, notes, room } = ready()
  const other = joinedWorkroom(store, "X")
  store.actions.perform(ADD, { workroom: room, anchors: [a], text: "読まれた", removeOnRead: false }, ON)
  store.actions.perform(ADD, { workroom: room, anchors: [b], text: "まだ", removeOnRead: false }, ON)
  store.actions.perform(ADD, { workroom: other, anchors: [b], text: "ほか", removeOnRead: false }, ON)
  store.actions.perform(ADD, { workroom: room, anchors: [a], text: "消える", removeOnRead: true }, ON)
  const [read, , elsewhere, removed] = notes().map(n => n.id) as [string, string, string, string]
  store.actions.perform(READ, { note: read }, ON)
  store.actions.perform(READ, { note: elsewhere }, ON)
  store.actions.perform(READ, { note: removed }, ON)
  const talk = () => {
    const s = store.state.getState()
    const world = { ...s, participants: [], counters: {} } as never
    const ctx = {
      catalog: CORE_CATALOG,
      controlCenter: NO_CONTROL_CENTER,
      lang: "en" as const,
      newId: () => "n",
      now: "t",
      today: "2026-01-01",
      actor: USER,
      talkedWorkroom: room,
    }
    return performIn(world, TALKED, {}, ON, ctx)
  }
  const done = talk()
  expect(done.ok).toBe(true)
  const talkedAt = (done as { annotations?: Record<string, Annotation[]> }).annotations?.p1?.map(
    n => (n.props as { talkedAt?: string }).talkedAt,
  )
  expect(talkedAt).toEqual(["t", undefined, undefined, undefined])
  // 利用者が直接行っても（話しかけた AI が無ければ）、どの伝言にも付けない
  expect(store.actions.perform(TALKED, {}, ON).ok).toBe(false)
})

test("利用者トリガートークのときに行うアクションは、アノテーションが対象のアクションだけが名乗れる（型で止める）", () => {
  const talks = defineAction({
    id: "@x/t:talk",
    title: "@matomezu/base:Note",
    aiDescription: "t",
    target: "annotations",
    runsWhenUserTalks: true,
    args: z.strictObject({}),
    run: () => ({ declined: "this action only checks the types" }),
  })
  expect(talks.runsWhenUserTalks).toBe(true)
  defineAction({
    id: "@x/t:book",
    title: "@matomezu/base:Note",
    aiDescription: "t",
    target: "book",
    // @ts-expect-error ブックが対象のアクションは、利用者トリガートークのときに行えない
    runsWhenUserTalks: true,
    args: z.strictObject({}),
    run: () => ({ declined: "this action only checks the types" }),
  })
})

test("読まれた伝言が消えるまでの見込み: 利用者トリガートークまでは設定の時間、数え始めたら残り（切り上げ、過ぎたら 0）。読まれていない・消さない設定は無い", () => {
  const now = new Date("2026-11-06T10:00:00.000Z")
  expect(expiryOutlook({ removeOnRead: false }, "60", now)).toBeNull()
  expect(expiryOutlook({ readAt: "2026-11-06T09:00:00.000Z", removeOnRead: false }, "never", now)).toBeNull()
  expect(expiryOutlook({ readAt: "2026-11-06T09:00:00.000Z", removeOnRead: false }, "480", now)).toEqual({
    kind: "after-talk",
    minutes: 480,
  })
  const talked = { readAt: "2026-11-06T09:00:00.000Z", talkedAt: "2026-11-06T09:30:30.000Z", removeOnRead: false }
  expect(expiryOutlook(talked, "60", now)).toEqual({ kind: "left", minutes: 31 })
  expect(expiryOutlook(talked, "15", now)).toEqual({ kind: "left", minutes: 0 })
  // 形に合わない設定は既定（60 分）
  expect(expiryOutlook(talked, "bad", now)).toEqual({ kind: "left", minutes: 31 })
})

test("読んだら消す伝言の見込み: 読まれたら設定に依らず、まもなく消える。読まれていなければ無い", () => {
  const now = new Date("2026-11-06T10:00:00.000Z")
  expect(expiryOutlook({ removeOnRead: true }, "60", now)).toBeNull()
  const read = { readAt: "2026-11-06T09:59:50.000Z", removeOnRead: true }
  expect(expiryOutlook(read, "60", now)).toEqual({ kind: "left", minutes: 0 })
  expect(expiryOutlook(read, "never", now)).toEqual({ kind: "left", minutes: 0 })
})

test("スタンドで送る物: 新しい伝言は文と送り先があれば付け、付けた伝言は文が変わったときだけ再送する", () => {
  const { store, a, b } = ready()
  const drawn = pagesOf(store.state.getState().books.b1 as Drawing)[0]!
  const fresh = (text: string, workroom = "w") => ({
    on: { page: "p1" },
    note: NEW_NOTE,
    anchors: [a, b] as Anchors,
    texts: {},
    workroom,
    text,
    removeOnRead: true,
  })
  expect(noteSendOf(fresh("見て"), undefined, drawn)).toEqual({
    action: "@matomezu/base:note-add",
    args: { workroom: "w", anchors: [a, b], text: "見て", removeOnRead: true },
  })
  expect(noteSendOf(fresh("  "), undefined, drawn)).toBeNull() // 空白だけの文
  expect(noteSendOf(fresh("見て", NO_RECIPIENT), undefined, drawn)).toBeNull() // 送り先を選んでいない
  const note: Annotation = {
    id: "n1",
    annotation: "@matomezu/base:note",
    anchors: ["a"],
    props: { workroom: "w", text: "前", bubble: true, addedAt: "2026-11-21T00:00:00.000Z" },
  }
  expect(noteSendOf({ on: { page: "p1" }, note: "n1" }, note, MD)).toBeNull() // 書き直していない
  expect(noteSendOf({ on: { page: "p1" }, note: "n1", text: "前" }, note, MD)).toBeNull() // 何も変わらない
  expect(noteSendOf({ on: { page: "p1" }, note: "n1", text: "" }, note, MD)).toBeNull() // 空の文
  expect(noteSendOf({ on: { page: "p1" }, note: "n1", text: "後" }, note, MD)).toEqual({
    action: "@matomezu/base:note-update",
    args: { note: "n1", text: "後", images: [] },
  })
  // 画像だけを変えても再送する（文はそのまま）。同じ並びなら変わらない
  const photo = "e".repeat(64)
  expect(noteSendOf({ on: { page: "p1" }, note: "n1", images: [photo] }, note, MD)).toEqual({
    action: "@matomezu/base:note-update",
    args: { note: "n1", text: "前", images: [photo] },
  })
  expect(noteSendOf({ on: { page: "p1" }, note: "n1", images: [] }, note, MD)).toBeNull()
})

test("新しい伝言のスパンは、選んだときから字が変われば今の字の位置で付け、選んだ字が無くなれば送れない", () => {
  const stand = {
    on: { page: "m" },
    note: NEW_NOTE,
    anchors: [{ field: "text", start: 2, end: 4 }] as Anchors,
    texts: { text: "前 ここ 後" },
    workroom: "w",
    text: "見て",
    removeOnRead: false,
  }
  const now = (text: string) => testPage("@matomezu/markdown:markdown", "m", { text })
  expect(noteSendOf(stand, undefined, now("まえがき 前 ここ 後"))?.args).toEqual({
    workroom: "w",
    anchors: [{ field: "text", start: 7, end: 9 }],
    text: "見て",
    removeOnRead: false,
  })
  expect(noteSendOf(stand, undefined, now("前 後"))).toBeNull()
})

test("新しい伝言は、付ける物の一部がページから消えれば残りに付け、全部消えれば送れない", () => {
  const { store, a, b } = ready()
  const pageNow = () => pagesOf(store.state.getState().books.b1 as Drawing)[0]!
  const stand = {
    on: { page: "p1" },
    note: NEW_NOTE,
    anchors: [a, b] as Anchors,
    texts: {},
    workroom: "w",
    text: "見て",
    removeOnRead: false,
  }
  expect(noteSendOf(stand, undefined, pageNow())?.args).toMatchObject({ anchors: [a, b] })
  expect(noteSendOf({ ...stand, anchors: [a, "gone"] }, undefined, pageNow())?.args).toMatchObject({ anchors: [a] })
  expect(noteSendOf({ ...stand, anchors: ["gone"] }, undefined, pageNow())).toBeNull()
  // レコードの伝言は、付ける物が開いたページに無くても送れる
  const on = { subject: "@matomezu/taskboard:ticket", record: "t1" } as never
  expect(noteSendOf({ ...stand, on, anchors: ["t1"] }, undefined, pageNow())?.args).toMatchObject({ anchors: ["t1"] })
})

test("同じページで選び直すと、書いた文・画像・送り先を引き継ぐ。手を付けていない引用は引き継がない", () => {
  const { store, a, b } = ready()
  const screen = screenOfStage(store.state.getState().window, "s1")?.id ?? ""
  const stand = () => pluginValueOf(store.state.getState().pluginValues, screen, NOTE_STAND)
  const tell = (arg: unknown) => store.actions.command("s1", "@matomezu/base:tell-ai", arg as never)
  const write = (more: object) =>
    store.setPluginState(NOTE_STAND.id, screen, { ...(stand() as object), ...more } as never)
  tell(a)
  write({ text: "見て", images: ["x"], workroom: "w", tab: "direct", removeOnRead: false })
  tell(b)
  expect(stand()).toMatchObject({
    anchors: [b],
    text: "見て",
    images: ["x"],
    workroom: "w",
    tab: "direct",
    removeOnRead: false,
  })
  tell({ anchors: [a], quote: "> 囲んだ字" })
  expect(stand()).toMatchObject({ anchors: [a], text: "見て" })
  write({ text: "> 前の字", quote: "> 前の字" })
  tell(b)
  expect(stand()).toMatchObject({ anchors: [b], text: "" })
  write({ on: { page: "別のページ" }, text: "よそで書いた文" })
  tell(a)
  expect(stand()).toMatchObject({ on: { page: "p1" }, text: "" })
})

test("個別指示のタブが選んでいるものとする送り先: 選んだワークルームが在ればそれ（空室でも）、でなければ空室でない先頭、それも無ければ先頭（無ければ選んでいない）", () => {
  expect(shownRecipient("b", ["a", "b"], ["a"])).toBe("b")
  expect(shownRecipient(NO_RECIPIENT, ["a", "b"], ["b"])).toBe("b")
  expect(shownRecipient("gone", ["a"], ["a"])).toBe("a")
  expect(shownRecipient("gone", ["a"], [])).toBe("a")
  expect(shownRecipient("b", [], [])).toBe(NO_RECIPIENT)
})

test("スタンドのタブは、選んでいなければ、管理者がいれば管理者経由・いなければ個別指示", () => {
  expect(shownTab(undefined, true)).toBe("admin")
  expect(shownTab(undefined, false)).toBe("direct")
  expect(shownTab("direct", true)).toBe("direct")
})

test("「AIに伝える」は、スクリーンのプラグイン状態に、新しく書く伝言のスタンドを置く。選んでいる物があっても押した物だけに付ける", () => {
  const { store, a, b } = ready()
  const screen = screenOfStage(store.state.getState().window, "s1")?.id ?? ""
  const stand = () => pluginValueOf(store.state.getState().pluginValues, screen, NOTE_STAND)
  store.actions.command("s1", "@matomezu/base:tool-set", "@matomezu/base:bird")
  expect(store.actions.command("s1", "@matomezu/base:tell-ai", a)).toBe(true)
  expect(stand()).toEqual({
    on: { page: "p1" },
    note: NEW_NOTE,
    anchors: [a],
    texts: {},
    workroom: "",
    text: "",
    removeOnRead: true,
  })
  store.actions.select("s1", [b, a])
  store.actions.command("s1", "@matomezu/base:tell-ai", a)
  expect(stand()).toMatchObject({ anchors: [a] })
})

test("参加中の AI がいなければ、鳥ツールは使えない（伝言もマークも付けられない）", () => {
  const store = newStore()
  const tool = () => {
    const state = store.state.getState()
    return stageToolOf(store.catalog.core, state.window, "s1", state, USER)
  }
  store.actions.command("s1", "@matomezu/base:tool-set", "@matomezu/base:bird")
  expect(tool()).toBe("@matomezu/base:select")
  joinedWorkroom(store)
  store.actions.command("s1", "@matomezu/base:tool-set", "@matomezu/base:bird")
  expect(tool()).toBe("@matomezu/base:bird")
})

test("「AIに伝える」は、この窓で前に付けた伝言の送り先を選んでおく", () => {
  const { store, a, room } = ready()
  const other = joinedWorkroom(store, "X")
  const screen = screenOfStage(store.state.getState().window, "s1")?.id ?? ""
  const stand = () => pluginValueOf(store.state.getState().pluginValues, screen, NOTE_STAND)
  store.actions.command("s1", "@matomezu/base:tell-ai", a)
  store.setPluginState(NOTE_STAND.id, screen, { ...(stand() as object), workroom: other, text: "見て" })
  expect(store.actions.command("s1", "@matomezu/base:note-send")).toBe(true)
  store.actions.command("s1", "@matomezu/base:tell-ai", a)
  expect(stand()).toMatchObject({ workroom: other })
  expect(other).not.toBe(room)
})

test("参加中の AI がいなければ、「AIに伝える」は押せず、伝言もマークも付けられない", () => {
  const store = sizedStore()
  const page = pagesOf(store.state.getState().books.b1 as Drawing)[0]!.id
  const placed = store.actions.perform(
    "@matomezu/paper:item-place",
    { item: "@matomezu/box:shape-nest-box", at: { x: 40, y: 40 } },
    { page },
  )
  const a = placed.ok ? (placed.result as { item: string }).item : ""
  expect(store.actions.command("s1", "@matomezu/base:tell-ai", a)).toBe(false)
  const perform = store.actions.perform as (id: string, args: unknown, on: typeof ON) => { ok: boolean }
  expect(perform("@matomezu/base:mark-add", { workroom: "w", anchors: [a] }, ON).ok).toBe(false)
  expect(
    perform("@matomezu/base:note-add", { workroom: "w", anchors: [a], text: "x", removeOnRead: false }, ON).ok,
  ).toBe(false)
})

test("初めの送り先が決まっていれば、管理者がいても個別指示のタブで開き、空室でも無くなっていても替えない。利用者が選び直せば、その送り先", () => {
  const now = { first: "b", hasAdmin: true, opening: true, rooms: ["a", "b"], occupied: ["a"] }
  const opened = { workroom: "a" }
  expect(directChoice(opened, now)).toEqual({ tab: "direct", workroom: "b" })
  expect(directChoice(opened, { ...now, rooms: ["a"] })).toEqual({ tab: "direct", workroom: "b" })
  expect(directChoice({ tab: "direct", workroom: "a" }, { ...now, opening: false })).toEqual({
    tab: "direct",
    workroom: "a",
  })
  expect(directChoice({ tab: "admin", workroom: "a" }, now).tab).toBe("admin")
  expect(directChoice(opened, { ...now, first: undefined })).toEqual({ tab: "admin", workroom: "a" })
  expect(directChoice({ workroom: "b" }, { ...now, first: undefined, hasAdmin: false }).workroom).toBe("a")
})
