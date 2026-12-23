// 停滞（base の stall.ts）を、タスクボードのカレントワークで確かめる: 作業中のまま、最後に呼ばれてから 12 分を過ぎ、利用者を待っていなければ停滞。
// 待つ許し（wait-allow）は、次のターンが始まるまで停滞を外し、作業が替わったら消える。
// マージ催促は、停滞と同じ「作業中で利用者を待っていない」で、ブランチにだけあるコミットがあれば催促する（利用者を待つ場合分けは停滞のテストが見る）
import { expect, test } from "bun:test"
import { type Actor, USER } from "../../../web/src/core/actor"
import type { CoreCatalog } from "../../../web/src/core/core-catalog"
import { type PerformedIn, performIn, type World } from "../../../web/src/core/perform-world"
import { sourceOf } from "../../../web/src/core/record-source"
import { type Records, withCounters, withRecords } from "../../../web/src/core/records"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { ANSWER_SHEET, type AnswerSheet } from "../../../web/src/plugins/base/answer-sheet"
import { QUESTION_MAIL } from "../../../web/src/plugins/base/answer-sheet/question-mail"
import { INBOX_AI, inboxSectionOf } from "../../../web/src/plugins/base/mail/inbox-section"
import type { Mail } from "../../../web/src/plugins/base/mail/mail"
import { MAIL } from "../../../web/src/plugins/base/mail/subject"
import { WORKROOM } from "../../../web/src/plugins/base/participant/workroom"
import {
  type StallFacts,
  workroomGoOnNudgeFrom,
  workroomMergeNudgeFrom,
  workroomStallFrom,
  worktreeNudgeFrom,
} from "../../../web/src/plugins/base/stall/stall"
import { WAIT_NUDGE_MAIL } from "../../../web/src/plugins/base/wait-nudge/mail"
import { waitNudgesAnsweredFrom, workroomWaitNudgeFrom } from "../../../web/src/plugins/base/wait-nudge/nudge"
import type { Project } from "../../../web/src/plugins/taskboard/project"
import { CORE_CATALOG, libraryWith } from "../../support"

const A = (id: string) => `@matomezu/taskboard:${id}`
type Done = { ok: boolean; reason?: string; result?: Record<string, unknown> }
const ai = (workroom: string): Actor => ({ kind: "ai", workroom: { id: workroom } })
const NOW = "2026-12-05T00:00:00.000Z"
const at = (minutes: number) => new Date(Date.parse(NOW) + minutes * 60_000).toISOString()

function board() {
  let w: World = { ...libraryWith([]), settings: {}, annotations: {}, records: {}, counters: {} } as World
  let n = 0
  const act = (actor: Actor, action: string, args: unknown, on?: { record: string }, now = NOW) => {
    const done = performIn(w, action.includes(":") ? action : A(action), args, on, {
      catalog: CORE_CATALOG,
      controlCenter: BUILTIN_CONTROL_CENTER as never,
      lang: "ja",
      newId: () => `n${++n}`,
      now,
      today: now.slice(0, 10),
      actor,
    }) as PerformedIn
    if (done.ok)
      w = {
        ...w,
        ...(done.records ? { records: withRecords(w.records, done.records) } : {}),
        counters: withCounters(w.counters, done.counters),
      }
    return done as unknown as Done
  }
  const user = (action: string, args: unknown) => act(USER, action, args)
  const room = (
    user("@matomezu/base:workroom-add", { name: "あ", bird: "@matomezu/base:bird-kind-inko" }) as Done & {
      result: { workroom: string }
    }
  ).result.workroom
  user("project-add", { name: "P", prefix: "T-" })
  const project = (Object.values(w.records[A("project")] ?? {})[0] as Project).id
  const ticket = (args: Record<string, unknown> = {}) =>
    (user("ticket-add", { project, name: "鳥", lane: "unsorted", ...args }) as Done & { result: { ticket: string } })
      .result.ticket
  const stall = (facts: Partial<StallFacts>, minutes: number) =>
    workroomStallFrom(
      CORE_CATALOG,
      sourceOf(w.records as Records),
      room,
      { alive: true, askingPermission: false, calledAt: NOW, ...facts },
      Date.parse(at(minutes)),
    ).stalled
  return { act, room, ticket, stall, world: () => w }
}

test("作業中のまま、最後に呼ばれてから 12 分を過ぎると停滞。12 分より前・空き・生きていない・ツールの許可を待っているなら停滞でない", () => {
  const { act, room, ticket, stall } = board()
  expect(stall({}, 30)).toBe(false) // 空き
  act(ai(room), "ticket-start", {}, { record: ticket() })
  expect(stall({}, 11)).toBe(false)
  expect(stall({}, 12)).toBe(true)
  expect(stall({ alive: false }, 30)).toBe(false)
  expect(stall({ askingPermission: true }, 30)).toBe(false)
  expect(stall({ calledAt: undefined }, 30)).toBe(false)
})

test("停滞の知らせの文は、動いていない分と作業の名前を言い、wait-allow を名乗る", () => {
  const { act, room, ticket, world } = board()
  act(ai(room), "ticket-start", {}, { record: ticket() })
  const answer = workroomStallFrom(
    CORE_CATALOG,
    sourceOf(world().records as Records),
    room,
    { alive: true, askingPermission: false, calledAt: NOW },
    Date.parse(at(13)),
  )
  expect(answer.stalled).toBe(true)
  if (!answer.stalled || answer.notice === undefined) throw new Error("not told")
  expect(answer.plugin).toBe("@matomezu/base")
  expect(answer.notice).toContain("no movement for 13 minutes")
  expect(answer.notice).toContain("T-0001")
  expect(answer.notice).toContain("wait-allow")
})

test("待つと答えた作業は、その作業になってから利用者が話しかけるまで停滞でない", () => {
  const { act, room, ticket, stall } = board()
  const t1 = ticket({ assignees: [room], waitingAssignees: [room] })
  act(ai(room), "ticket-start", {}, { record: t1 })
  expect(stall({}, 30)).toBe(false)
  expect(stall({ talkedOn: { subject: A("ticket"), id: "other" } }, 30)).toBe(false)
  expect(stall({ talkedOn: { subject: A("ticket"), id: t1 } }, 30)).toBe(true)
})

test("wait-allow のあと、次のターンが始まるまで停滞でない。作業が無ければ断り、作業が替わったら許しは消える", () => {
  const { act, room, ticket, stall, world } = board()
  expect(act(ai(room), "@matomezu/base:wait-allow", {}).ok).toBe(false)
  act(ai(room), "ticket-start", {}, { record: ticket() })
  const allowed = act(ai(room), "@matomezu/base:wait-allow", {}, undefined, at(5))
  expect(allowed).toMatchObject({ ok: true })
  expect(stall({}, 30)).toBe(false)
  expect(stall({ turnStartedAt: at(1) }, 30)).toBe(false) // 許しより前のターン
  expect(stall({ turnStartedAt: at(6) }, 30)).toBe(true) // 許しのあとにターンが始まった
  act(ai(room), "ticket-start", {}, { record: ticket({ name: "次" }) })
  const record = world().records[WORKROOM.id]?.[room] as { waitAllowedAt?: string }
  expect(record.waitAllowedAt).toBeUndefined()
  expect(stall({}, 30)).toBe(true)
})

test("ワークルームからの、利用者の答えを待つ郵便（答えている途中のクエスチョン）がある間は停滞でない", () => {
  const { act, room, ticket, world } = board()
  act(ai(room), "ticket-start", {}, { record: ticket() })
  const sheet: AnswerSheet = {
    id: "s1",
    book: "b1",
    binder: "q",
    pageType: "@matomezu/question:question",
    workroom: room,
    state: "answering",
    answers: {},
    openedAt: NOW,
  }
  const mail: Mail = {
    id: "m1",
    mail: QUESTION_MAIL.id,
    from: room,
    senderKind: "ai",
    sender: { participant: "p", workroom: room },
    sentAt: NOW,
    order: 1,
    to: { book: "b1" },
    props: { sheet: "s1", title: "問い" },
  }
  const stalled = (records: Records) =>
    workroomStallFrom(
      CORE_CATALOG,
      sourceOf(records),
      room,
      { alive: true, askingPermission: false, calledAt: NOW },
      Date.parse(at(30)),
    ).stalled
  const records = world().records as Records
  expect(stalled(records)).toBe(true)
  expect(stalled({ ...records, [ANSWER_SHEET.id]: { s1: sheet }, [MAIL.id]: { m1: mail } } as Records)).toBe(false)
})

test("作業を答える種類が無い（ほかのホストのワークルームなど、作業が分からない）なら停滞でない", () => {
  const { act, room, ticket, world } = board()
  act(ai(room), "ticket-start", {}, { record: ticket() })
  const none = { ...CORE_CATALOG, subjects: new Map() } as CoreCatalog
  expect(
    workroomStallFrom(
      none,
      sourceOf(world().records as Records),
      room,
      { alive: true, askingPermission: false, calledAt: NOW },
      Date.parse(at(30)),
    ).stalled,
  ).toBe(false)
})

test("マージ催促は、作業中で利用者を待たずにターンを終え、ブランチにだけあるコミットがあるときだけ。文はブランチと数と作業の名前を言う", () => {
  const { act, room, ticket, world } = board()
  const nudge = (only: number, facts: Partial<StallFacts> = {}) =>
    workroomMergeNudgeFrom(
      CORE_CATALOG,
      sourceOf(world().records as Records),
      room,
      { alive: true, askingPermission: false, ...facts },
      { branch: "feat/x", only },
    )
  expect(nudge(2).nudge).toBe(false) // 空き
  const t = ticket()
  act(ai(room), "ticket-start", {}, { record: t })
  expect(nudge(0).nudge).toBe(false)
  expect(nudge(2, { askingPermission: true }).nudge).toBe(false)
  const answer = nudge(2)
  expect(answer).toMatchObject({ nudge: true, plugin: "@matomezu/base", work: { subject: A("ticket"), id: t } })
  if (!answer.nudge) return
  expect(answer.notice).toContain("T-0001")
  expect(answer.notice).toContain("feat/x has 2 commits")
  expect(nudge(1)).toMatchObject({ notice: expect.stringContaining("has 1 commit that") })
})

test("続行催促は、作業中で利用者を待たずにターンを終え、利用者がその作業でまだ話しかけていないときだけ。待つと答えた作業でも促さない。文は作業の名前を言う", () => {
  const { act, room, ticket, world } = board()
  const nudge = (facts: Partial<StallFacts> = {}) =>
    workroomGoOnNudgeFrom(CORE_CATALOG, sourceOf(world().records as Records), room, {
      alive: true,
      askingPermission: false,
      ...facts,
    })
  expect(nudge().nudge).toBe(false) // 空き
  const t = ticket()
  act(ai(room), "ticket-start", {}, { record: t })
  const answer = nudge()
  expect(answer).toMatchObject({ nudge: true, plugin: "@matomezu/base", work: { subject: A("ticket"), id: t } })
  if (!answer.nudge) return
  expect(answer.notice).toContain("T-0001")
  expect(nudge({ talkedOn: { subject: A("ticket"), id: t } }).nudge).toBe(false)
  expect(nudge({ talkedOn: { subject: A("ticket"), id: "other" } }).nudge).toBe(true)

  const { act: act2, room: room2, ticket: ticket2, world: world2 } = board()
  const held = ticket2({ assignees: [room2], waitingAssignees: [room2] })
  act2(ai(room2), "ticket-start", {}, { record: held })
  const nudge2 = (facts: Partial<StallFacts> = {}) =>
    workroomGoOnNudgeFrom(CORE_CATALOG, sourceOf(world2().records as Records), room2, {
      alive: true,
      askingPermission: false,
      ...facts,
    }).nudge
  expect(nudge2()).toBe(false)
  expect(nudge2({ talkedOn: { subject: A("ticket"), id: held } })).toBe(false)
})

test("worktree 重複通知は、空き・作業中のどちらにも、相手のワークルームの名前とブランチを言う。ほかのホストの参加者には文を作らない", () => {
  const { act, room, ticket, world } = board()
  const editor = { workroom: room, name: "あ", branch: "feat/a" }
  const other = { workroom: "far", name: "い", host: "hostB" }
  const nudge = () => worktreeNudgeFrom(CORE_CATALOG, sourceOf(world().records as Records), editor, other)
  expect(nudge()).toEqual({
    plugin: "@matomezu/base",
    editor: expect.stringContaining("AI of workroom い on host hostB is working too"),
    conversation: expect.stringMatching(
      /^Your subagent is editing files .*AI of workroom い on host hostB is working too/,
    ),
  })
  act(ai(room), "ticket-start", {}, { record: ticket() })
  expect(nudge().editor).toBeDefined()
  const back = worktreeNudgeFrom(
    CORE_CATALOG,
    sourceOf(world().records as Records),
    { ...other, host: undefined },
    editor,
  )
  expect(back.other).toContain("AI of workroom い started editing")
  expect(back.editor).toContain("AI of workroom あ (branch feat/a) is working too")
})

// 待ち催促の郵便（送ったときの中身）を、郵便のレコードにする
const nudgeMail = (id: string, props: Record<string, unknown>): Mail => ({
  id,
  mail: WAIT_NUDGE_MAIL.id,
  from: "matomezu",
  senderKind: "matomezu",
  sentAt: NOW,
  order: 9,
  props,
})

test("待ち催促は、作業中で利用者を待ったまま最後に呼ばれてから 60 分で、まだ催促していない AI待機対象があるときだけ。待たせている物・作業が無いときは送らない。生きていない AI は、ツールの許可だけを数えない", () => {
  const { act, room, ticket, world } = board()
  const ask = (facts: Partial<StallFacts>, minutes: number, records = world().records as Records) =>
    workroomWaitNudgeFrom(
      CORE_CATALOG,
      sourceOf(records),
      room,
      { alive: true, askingPermission: false, calledAt: NOW, ...facts },
      Date.parse(at(minutes)),
    )
  const asking = { askingPermission: true, turnStartedAt: at(-1) }
  expect(ask(asking, 90)).toBeUndefined() // 作業が無い
  const t = ticket()
  act(ai(room), "ticket-start", {}, { record: t })
  expect(ask({}, 90)).toBeUndefined() // 待っていない（停滞の側）
  expect(ask(asking, 59)).toBeUndefined()
  expect(ask({ ...asking, alive: false }, 90)).toBeUndefined()
  expect(ask({ toolDenialId: "t1", alive: false }, 90)).toBeUndefined()
  expect(ask({ toolDenialId: "t1" }, 60)?.waits).toEqual([
    { kind: "tool-denied", key: "tool-denied:t1", denial: "t1" }, // ターンが変わっても同じ鍵
  ])
  const sent = ask(asking, 60)
  expect(sent).toMatchObject({
    workroom: room,
    room: "あ",
    work: { subject: A("ticket"), id: t },
    minutes: 60,
    waits: [{ kind: "permission", key: `permission:${at(-1)}` }],
  })
  expect(sent?.workTitle).toContain("T-0001")
  // 催促した AI待機対象は送り直さない。新しい AI待機対象が足されたら送る
  const records = world().records as Records
  const nudged = {
    ...records,
    [WORKROOM.id]: {
      ...records[WORKROOM.id],
      [room]: { ...(records[WORKROOM.id]?.[room] as object), nudgedWaits: [`permission:${at(-1)}`] },
    },
  } as Records
  expect(ask(asking, 90, nudged)).toBeUndefined()
  expect(ask({ ...asking, turnStartedAt: at(0) }, 90, nudged)?.waits).toHaveLength(1)
  // 待つ許しのあと、次のターンまでは待たせている
  act(ai(room), "@matomezu/base:wait-allow", {}, undefined, at(5))
  expect(ask(asking, 90)).toBeUndefined()
})

test("郵便が消えても答えを待つ問い（答えている途中のシート）も、利用者を待つ物として停滞にせず、待ち催促の AI待機対象に数える", () => {
  const { act, room, ticket, world, stall } = board()
  act(ai(room), "ticket-start", {}, { record: ticket() })
  const sheet: AnswerSheet = {
    id: "s1",
    book: "b1",
    binder: "q",
    pageType: "@matomezu/question:question",
    workroom: room,
    state: "answering",
    answers: {},
    openedAt: NOW,
  }
  const records = { ...(world().records as Records), [ANSWER_SHEET.id]: { s1: sheet } } as Records
  const facts = { alive: true, askingPermission: false, calledAt: NOW }
  expect(stall({}, 30)).toBe(true)
  expect(workroomStallFrom(CORE_CATALOG, sourceOf(records), room, facts, Date.parse(at(30))).stalled).toBe(false)
  expect(workroomWaitNudgeFrom(CORE_CATALOG, sourceOf(records), room, facts, Date.parse(at(60)))?.waits).toEqual([
    { kind: "binder", key: "binder:s1", book: "b1", binder: "q" },
  ])
})

test("AI待機対象に全部答えた、まだ答えていない待ち催促の郵便を返す（参加者の居ないワークルームの物も。答え済み・AI待機対象が残る物・許可の AI待機対象だけの物は返さない）", () => {
  const { act, room, ticket, world } = board()
  act(ai(room), "ticket-start", {}, { record: ticket() })
  const base = { workroom: room, room: "あ", work: { subject: A("ticket"), id: "t" }, workTitle: "T", minutes: 60 }
  const permission = { kind: "permission", key: "permission:a" }
  const records = {
    ...(world().records as Records),
    [MAIL.id]: {
      n1: nudgeMail("n1", { ...base, waits: [permission] }),
      n2: nudgeMail("n2", {
        ...base,
        waits: [{ kind: "message", key: "message:x1", message: "x1", senderRoom: "い" }],
      }),
      n3: nudgeMail("n3", { ...base, waits: [permission], answeredAt: NOW }),
      n4: nudgeMail("n4", { ...base, workroom: "other", waits: [permission] }),
      n5: nudgeMail("n5", {
        ...base,
        workroom: "other",
        waits: [permission, { kind: "mail", key: "mail:gone", mail: "gone" }],
      }),
    },
  } as Records
  // 承認待ちの AI 間メッセージは数えないので、それだけを待つ n2 は答えたになる
  expect(waitNudgesAnsweredFrom(CORE_CATALOG, sourceOf(records))).toEqual(["n2", "n5"])
})

test("wait-nudge は送り手 matomezu の待ち催促の郵便を AI のタブに足し、催促した AI待機対象を覚える。同じ AI待機対象は断り、AI は行えない。wait-nudge-answered は答えた時点だけを書く", () => {
  const { act, room, ticket, world } = board()
  const t = ticket()
  act(ai(room), "ticket-start", {}, { record: t })
  const props = {
    workroom: room,
    room: "あ",
    work: { subject: A("ticket"), id: t },
    workTitle: "T-0001 鳥",
    minutes: 60,
    waits: [{ kind: "permission", key: "permission:a" }],
  }
  expect(act(ai(room), "@matomezu/base:wait-nudge", props).ok).toBe(false)
  const sent = act(USER, "@matomezu/base:wait-nudge", props)
  expect(sent.ok).toBe(true)
  const id = sent.result?.mail as string
  const mail = world().records[MAIL.id]?.[id] as Mail
  expect(mail).toMatchObject({ mail: WAIT_NUDGE_MAIL.id, from: "matomezu", senderKind: "matomezu", props })
  expect(mail.sender).toBeUndefined()
  expect(inboxSectionOf(CORE_CATALOG, mail)).toBe(INBOX_AI.id)
  expect((world().records[WORKROOM.id]?.[room] as { nudgedWaits?: string[] } | undefined)?.nudgedWaits).toEqual([
    "permission:a",
  ])
  expect(act(USER, "@matomezu/base:wait-nudge", props).ok).toBe(false)
  // 待ち催促は利用者の答えを待つ郵便ではない
  expect(CORE_CATALOG.mails.get(WAIT_NUDGE_MAIL.id)?.awaitsUser).toBeUndefined()
  expect(act(ai(room), "@matomezu/base:wait-nudge-answered", {}, { record: id }).ok).toBe(false)
  expect(act(USER, "@matomezu/base:wait-nudge-answered", {}, { record: id }, at(5)).ok).toBe(true)
  const answered = world().records[MAIL.id]?.[id] as Mail
  expect(answered.seenAt).toBeUndefined()
  expect(answered.props).toMatchObject({ answeredAt: at(5) })
  expect(act(USER, "@matomezu/base:wait-nudge-answered", {}, { record: id }).ok).toBe(false)
})
