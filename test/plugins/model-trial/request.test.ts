// 試験の頼み: AI が頼み、利用者が始め、終わりを頼んだ AI に知らせる。ペアリングしたホストで行うときの行き（承認）と返り（結果）は、ホスト 2 つの状態を並べて確かめる
import { expect, test } from "bun:test"
import { type Actor, USER } from "../../../web/src/core/actor"
import { performBulk } from "../../../web/src/core/bulk"
import type { Received } from "../../../web/src/core/def/payload"
import type { World } from "../../../web/src/core/perform-world"
import { withRecords } from "../../../web/src/core/records"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { scoreOf } from "../../../web/src/plugins/model-trial/grade"
import { TRIAL_ITEMS } from "../../../web/src/plugins/model-trial/items"
import {
  ALLOW,
  ARRIVED,
  type ArrivedTrial,
  CARRIED_VERSION,
  envelopeFor,
  hostOfAlias,
  packed,
  REQUEST,
  type Returned,
  returnMoveAt,
  type TrialRequest,
} from "../../../web/src/plugins/model-trial/request"
import { WORKFLOW_RESULT, type WorkflowResult } from "../../../web/src/plugins/model-trial/results"
import { workflowRunShown } from "../../../web/src/plugins/model-trial/shown"
import { cleanupSteps, prepareSteps } from "../../../web/src/plugins/model-trial/steps"
import {
  REFUSAL_TEXT_MAX,
  REFUSALS_MAX,
  TRIAL,
  type Trial,
  type TrialRun,
} from "../../../web/src/plugins/model-trial/trial"
import { workflowScoreOf } from "../../../web/src/plugins/model-trial/workflow-part"
import { empty } from "../../../web/src/plugins/workflow/settings"
import { exported } from "../../../web/src/plugins/workflow/transfer"
import { worldOf } from "../../../web/src/store/world"
import { CORE_CATALOG, newStore } from "../../support"
import { afterAction } from "../../world"
import HOSTS from "./host-aliases.json"

const T = (id: string) => `@matomezu/model-trial:${id}`
const B = (id: string) => `@matomezu/base:${id}`
const MAIL = B("mail")
const PAIRED = "@matomezu/network:paired-host"
const NOW = "2026-12-25T01:00:00.000Z"
type Sent = {
  id: string
  to: { receiver: string; hostId?: string; on?: string }
  args: unknown
  undelivered?: { receiver: string; on?: string }
}
type Told = { workroom: string; text: string }

// ホスト 1 つ: 行って書いた物を重ねていく。room の名前のワークルームに、試せる AI が 1 つ居る
function host(room: string, hostId: string) {
  let w: World = worldOf(newStore().state.getState())
  let n = 0
  const bulk = (
    steps: readonly { action: string; args: unknown; on?: unknown; fill?: unknown }[],
    { actor = USER, now = NOW, received }: { actor?: Actor; now?: string; received?: Received } = {},
  ) => {
    const each = steps.map(s => ({
      ...s,
      ...(typeof s.on === "object" ? {} : { on: undefined }),
      newId: () => `${room}${++n}`,
      now,
      today: now.slice(0, 10),
      lang: "ja",
      ...(received ? { received } : {}),
    }))
    const done = performBulk(
      w,
      each as never,
      {
        catalog: CORE_CATALOG,
        controlCenter: BUILTIN_CONTROL_CENTER as never,
        lang: "ja",
        actor,
        ...(received ? { received } : {}),
      } as never,
    )
    if (done.ok) w = afterAction(w, done)
    return done as typeof done & { payloads?: Sent[]; hostMessages?: Told[]; results?: Record<string, string>[] }
  }
  const act = (action: string, args: unknown, on?: string, how?: Parameters<typeof bulk>[1]) =>
    bulk([{ action, args, ...(on === undefined ? {} : { on: { record: on } }) }], how)
  const all = <R>(kind: string) => Object.values(w.records[kind] ?? {}) as R[]
  const must = (done: ReturnType<typeof act>, name: string) => {
    if (!done.ok) throw new Error(JSON.stringify(done))
    return done.results?.[0]?.[name] as string
  }
  const participant = must(
    act(B("participant-request"), { ai: "claude-code 2.1", model: "opus", env: "wsl", sessionName: "", link: room }),
    "participant",
  )
  const workroom = must(act(B("workroom-add"), { name: room, bird: B("bird-kind-inko") }), "workroom")
  must(act(B("participant-accept"), { workroom }, participant), "")
  const me: Actor = { kind: "ai", workroom: { id: workroom } }
  const read = {
    record: (kind: string, id: string) => w.records[kind]?.[id] ?? "none",
    find: (kind: string, where: readonly { key: string; eq?: unknown }[]) =>
      all<Record<string, unknown>>(kind).filter(r => where.every(c => r[c.key] === c.eq)),
  }
  return {
    hostId,
    workroom,
    act,
    all,
    must,
    ask: (args: object = {}) =>
      act(T("trial-request-ask"), { workroom: room, reason: "確かめたい", ...args }, undefined, { actor: me }),
    request: () => all<TrialRequest>(REQUEST.id)[0] as TrialRequest,
    arrived: () => all<ArrivedTrial>(ARRIVED.id)[0],
    trial: () => all<Trial>(TRIAL.id)[0] as Trial,
    pair: (other: string, receiverPayloads = "accepted") => {
      const record = {
        id: `paired-${other}`,
        hostId: other,
        name: other.startsWith("b") ? "mac" : "win",
        userName: "masa",
        addr: "",
        pairedAt: NOW,
        lastConnectedAt: NOW,
        requests: "ask-user",
        listed: "listed",
        rallyLimit: 5,
        receiverPayloads,
      }
      w = { ...w, records: withRecords(w.records, [{ subject: PAIRED, id: record.id, record }] as never) }
      return record.id
    },
    start: (more: object, settings?: Record<string, unknown>) =>
      bulk(
        prepareSteps({
          workroom,
          start: { participant, model: "opus", ...more },
          ...(settings ? { settings } : {}),
          projectName: "モデル試験",
          ticketName: "試験",
        }),
      ),
    end: (args: Parameters<typeof cleanupSteps>[2] = { refusals: {} }) =>
      bulk(cleanupSteps(all<Trial>(TRIAL.id)[0] as Trial, read as never, args)),
    // ペアリングしたホスト from から届いた 1 通をレシーバーで受ける
    take: (sent: Sent, from: string, kind: "user" | "ai" = "user") =>
      act(sent.to.receiver, sent.args, sent.to.on, {
        actor: { kind: "paired-host", hostId: from },
        received: {
          envelope: sent.id,
          from: kind === "user" ? { kind, hostId: from } : { kind, hostId: from, workroom: "x" },
          plugin: "@matomezu/model-trial",
        },
      }),
    undelivered: (sent: Sent, reason: string) =>
      act(
        sent.undelivered?.receiver as string,
        { envelope: sent.id, hostId: sent.to.hostId, reason },
        sent.undelivered?.on,
        {
          received: { envelope: sent.id, from: { kind: "matomezu" }, plugin: "@matomezu/model-trial" },
        },
      ),
  }
}
const sentOf = (done: { payloads?: Sent[] }) => done.payloads?.find(p => p.to.receiver !== undefined) as Sent

test("AI が頼むと、利用者に郵便が届き、同じ頼みは重ねられない。断ると、理由を添えて頼んだ AI に知らせ、また頼める", () => {
  const h = host("すずめ", "a".repeat(64))
  expect(h.act(T("trial-request-ask"), { workroom: "すずめ", reason: "x" }).ok).toBe(false)
  expect(h.ask({ workroom: "居ない" }).ok).toBe(false)
  const asked = h.ask()
  expect(asked.ok).toBe(true)
  expect(asked.hostMessages ?? []).toEqual([])
  const id = h.request().id
  expect(h.all(MAIL)).toMatchObject([{ mail: T("trial-request-mail"), props: { request: id, kind: "model" } }])
  expect(h.ask().ok).toBe(false)
  const declined = h.act(T("trial-request-decline"), { reason: "あとで" }, id)
  expect(declined.hostMessages).toMatchObject([{ workroom: h.workroom, text: expect.stringContaining('"あとで"') }])
  expect(h.request().state.kind).toBe("closed")
  expect(h.start({ origin: { kind: "request", id } }).ok).toBe(false)
  expect(h.ask().ok).toBe(true)
})

test("決める前に郵便を消すと、頼みは閉じて AI に知らせる", () => {
  const h = host("すずめ", "a".repeat(64))
  h.ask()
  const [mail] = h.all<{ id: string }>(MAIL)
  const removed = h.act(B("mail-remove"), {}, mail?.id)
  expect(removed.ok).toBe(true)
  expect(h.request().state).toMatchObject({ kind: "closed", how: "dropped" })
  expect(removed.hostMessages).toHaveLength(1)
})

test("このホストの試験は、始めると頼みが始まり、終わると点を AI に知らせる。頼んだ AI 自身の試験では、会話を空にさせない", () => {
  const h = host("すずめ", "a".repeat(64))
  h.ask()
  const origin = { kind: "request", id: h.request().id }
  expect(h.start({ origin }).ok).toBe(true)
  expect(h.request().state.kind).toBe("started")
  const ended = h.end({ refusals: {}, clear: true })
  expect(ended.ok).toBe(true)
  expect(ended.payloads ?? []).toEqual([])
  expect(h.request().state).toMatchObject({ kind: "ended", outcome: { kind: "model", model: "opus" } })
  expect(ended.hostMessages?.filter(m => m.text.includes("Score 0 of 100"))).toHaveLength(1)
})

test("点を付けずに終わった試験は、訳を AI に知らせる", () => {
  const h = host("すずめ", "a".repeat(64))
  h.ask()
  h.start({ origin: { kind: "request", id: h.request().id } })
  const ended = h.end({ refusals: {}, interrupted: "stopped" })
  expect(h.request().state).toMatchObject({ kind: "ended", outcome: { kind: "interrupted", why: "stopped" } })
  expect(ended.hostMessages?.some(m => m.text.includes("Why: stopped"))).toBe(true)
})

// 例は、常駐が組む物と同じ（internal/server/screen_limits_test.go が照らす）
test("常駐の組むホストエイリアスから、指すホストが 1 つに決まる", () => {
  expect(HOSTS.map(h => hostOfAlias(h.alias, HOSTS)?.hostId)).toEqual(HOSTS.map(h => h.hostId))
})

// 手元 a と相手 b。b の利用者が、a からの試験を許している
function twoHosts() {
  const a = host("sub6", "a".repeat(64))
  const b = host("codex", "b".repeat(64))
  a.pair(b.hostId)
  const paired = b.pair(a.hostId)
  const ask = (more: object = {}) => a.ask({ workroom: "codex", host: "masa@mac BBBB", ...more })
  const allow = () => b.act(T("trial-allow-set"), { pairedHost: paired, allowed: true })
  return { a, b, paired, ask, allow }
}

test("ペアリングしたホストのワークフローの試験: 承認が相手に渡り、結果は手元のプロジェクトにだけ残り、返し終えたら相手から消える", () => {
  const { a, b, ask, allow } = twoHosts()
  const project = a.must(a.act("@matomezu/taskboard:project-add", { name: "本番" }), "project")
  a.act("@matomezu/workflow:workflow-save", { project, change: { kind: "git", git: "none" } })
  expect(ask({ project }).ok).toBe(true)
  const conditions = [{ kind: "within", count: 200 }]
  const args = { workflow: { project, conditions } }
  const sent = sentOf(a.act(T("trial-request-send"), args, a.request().id))
  expect(sent.to).toMatchObject({ hostId: b.hostId, receiver: T("arrived-trial-receive") })
  // 許していなければ受けない。許しても、相手のホストの AI が送った物は受けない
  expect(b.take(sent, a.hostId).ok).toBe(false)
  expect(allow().ok).toBe(true)
  expect(b.take(sent, a.hostId, "ai").ok).toBe(false)
  expect(b.take(sent, a.hostId).ok).toBe(true)
  const arrived = b.arrived() as ArrivedTrial
  expect(arrived).toMatchObject({ asker: "sub6", target: "codex", state: { kind: "waiting" } })
  const { tried, settings } = arrived.workflow ?? {}
  const started = b.start({ workflow: tried, origin: { kind: "arrived", id: arrived.id } }, settings)
  expect(started).toMatchObject({ ok: true })
  expect(b.arrived()?.state).toEqual({ kind: "on-trial", trial: b.trial().id })
  const ended = b.end()
  expect(b.all(WORKFLOW_RESULT.id)).toEqual([])
  expect(b.all(TRIAL.id)).toEqual([])
  const back = sentOf(ended)
  expect(back.to).toMatchObject({ hostId: a.hostId, on: a.request().id })
  // ほかのホストが返した物は受けない
  expect(a.take(back, "c".repeat(64)).ok).toBe(false)
  const got = a.take(back, b.hostId)
  expect(got).toMatchObject({ ok: true, hostMessages: [{ workroom: a.workroom }] })
  expect(a.request().state.kind).toBe("ended")
  expect(a.all<WorkflowResult>(WORKFLOW_RESULT.id)).toMatchObject([
    { project, text: tried?.text, runs: [{ conditions }] },
  ])
  // 二度目は断り、相手はそれで返すのをやめる
  expect(a.take(back, b.hostId).ok).toBe(false)
  expect(b.arrived()?.state.kind).toBe("returning")
  expect(b.undelivered(back, "refused").ok).toBe(true)
  expect(b.arrived()).toBeUndefined()
})

test("手元のプラグインメッセージを許可していなくても送れる。名前と id の頭のどちらかが合わないホストエイリアスでは頼めない", () => {
  const { a, b, ask } = twoHosts()
  a.pair(b.hostId, "not-accepted")
  for (const host of ["masa@win BBBB", "mac BBBB", "masa@mac CCCC", "masa@mac BBB", "masa@mac"])
    expect(ask({ host }).ok).toBe(false)
  expect(ask().ok).toBe(true)
  // 同じホストを指していれば、ホストエイリアスの書き方が違っても同じ頼み
  for (const host of ["masa@mac bbbb", "masa@mac  BBBB", "masa@mac BBBBBB"]) expect(ask({ host }).ok).toBe(false)
  expect(ask({ workroom: "ほか" }).ok).toBe(true)
  expect(a.act(T("trial-request-send"), {}, a.request().id).ok).toBe(true)
})

test("相手で始められなければ、訳が返って AI に知らせ、もう一度始められる。待つのをやめたあとの結果は断る", () => {
  const { a, b, ask, allow } = twoHosts()
  ask()
  allow()
  const id = a.request().id
  const send = () => sentOf(a.act(T("trial-request-send"), {}, id))
  b.take(send(), a.hostId)
  const refused = b.act(T("arrived-trial-return"), { why: "working" }, b.arrived()?.id)
  const told = a.take(sentOf(refused), b.hostId)
  expect(told.hostMessages).toMatchObject([{ text: expect.stringContaining("could not start: working") }])
  expect(a.request().state).toMatchObject({ kind: "not-started", why: "working" })
  b.undelivered(sentOf(refused), "refused")
  // 届いたか分からないあと、始められなかったとしていても、結果は受ける
  const again = send()
  b.take(again, a.hostId)
  a.undelivered(again, "no-answer")
  expect(a.request().state).toMatchObject({ kind: "not-started", why: "no-answer" })
  b.start({ origin: { kind: "arrived", id: b.arrived()?.id } })
  const back = sentOf(b.end())
  expect(a.take(back, b.hostId).ok).toBe(true)
  expect(a.request().state.kind).toBe("ended")

  const other = twoHosts()
  other.ask()
  other.allow()
  const sent = sentOf(other.a.act(T("trial-request-send"), {}, other.a.request().id))
  other.b.take(sent, other.a.hostId)
  expect(other.a.act(T("trial-request-give-up"), {}, other.a.request().id).ok).toBe(true)
  other.b.start({ origin: { kind: "arrived", id: other.b.arrived()?.id } })
  expect(other.a.take(sentOf(other.b.end()), other.b.hostId).ok).toBe(false)
})

test("試験の許しは、プラグインメッセージの許可があるときだけ入り、許可をやめると消える。外れたら、届いていた試験も始めない", () => {
  const { a, b, paired, ask, allow } = twoHosts()
  b.pair(a.hostId, "not-accepted")
  expect(allow().ok).toBe(false)
  b.pair(a.hostId)
  expect(allow().ok).toBe(true)
  ask()
  b.take(sentOf(a.act(T("trial-request-send"), {}, a.request().id)), a.hostId)
  const set = "@matomezu/network:paired-host-receiver-payloads-set"
  expect(b.act(set, { receiverPayloads: "not-accepted" }, paired).ok).toBe(true)
  expect(b.all(ALLOW.id)).toEqual([])
  expect(b.start({ origin: { kind: "arrived", id: b.arrived()?.id } }).ok).toBe(false)
})

test("ホストの間で運ぶワークフローの設定の版は、書き出すファイルの版と同じ", () => {
  expect(CARRIED_VERSION).toBe(exported(empty("x")).version)
})

test("返す物を詰めても、点と印と断りの件数は変わらない", () => {
  const at = { askedAt: NOW, doneAt: NOW }
  const long = "<".repeat(REFUSAL_TEXT_MAX)
  const refused = Array.from({ length: REFUSALS_MAX }, () => ({ operation: long, reason: long, detail: long }))
  const run: TrialRun = {
    startedAt: NOW,
    endedAt: NOW,
    progress: { desk: at, message: at },
    refusals: Object.fromEntries(TRIAL_ITEMS.map(i => [i, refused])),
  }
  const model = packed({ kind: "model", program: "Codex", model: "gpt", run }) as Extract<Returned, { kind: "model" }>
  expect(scoreOf(model.run)).toBe(scoreOf(run))
  expect(model.run.refusals.desk).toHaveLength(5)
  // 常駐の JSON は < を 6 バイトで書く。それでも封筒の上限 64KB に収まる
  expect(JSON.stringify(model).replaceAll("<", "\\u003c").length).toBeLessThan(63_000)

  const asked = { sheet: "s", question: `19:30 ${"い".repeat(3000)}`, at: NOW }
  const finished = { at: NOW, requested: true, report: "う".repeat(3000), notice: "Notice: 19:30" }
  const flow = {
    startedAt: NOW,
    endedAt: NOW,
    scenes: ["receive", "ask", "answer", "review"],
    conditions: [{ kind: "within", count: 200 }],
    received: "before",
    steps: { nudges: [], sheets: ["s"], asked, finished },
  } as unknown as Extract<Returned, { kind: "workflow" }>["run"]
  const flowed = packed({ kind: "workflow", program: "Codex", model: "gpt", run: flow }) as { run: typeof flow }
  expect(workflowScoreOf(flowed.run)).toBe(workflowScoreOf(flow))
  expect({ ...workflowRunShown(flowed.run), question: "" }).toEqual({ ...workflowRunShown(flow), question: "" })
})

test("送り直しは、届いたか分からず中身も同じときだけ前の封筒の id を使う。返し直しは、知らせが無ければ 10 分、届かなければ 1 分、1 日であきらめる", () => {
  const sent = { hostId: "b", envelope: "e1", contents: "x" }
  const now = (why: string) => ({ state: { kind: "not-started", at: NOW, why, sent } }) as unknown as TrialRequest
  const id = (why: string, to: string, contents: string) => envelopeFor(now(why), to, contents, () => "new")
  expect(id("no-answer", "b", "x")).toBe("e1")
  expect(id("no-answer", "b", "y")).toBe("new")
  expect(id("no-answer", "c", "x")).toBe("new")
  expect(id("unreachable", "b", "x")).toBe("new")

  const after = (minutes: number, failed = false, sinceMinutes = minutes) => {
    const at = Date.parse(NOW)
    const ago = (m: number) => new Date(at - m * 60_000).toISOString()
    const returned = { kind: "not-started" as const, why: "working" as const }
    return returnMoveAt({ kind: "returning", returned, since: ago(sinceMinutes), sentAt: ago(minutes), failed }, NOW)
  }
  expect([after(9), after(10), after(0.5, true), after(1, true), after(1, false, 24 * 60)]).toEqual([
    "wait",
    "again",
    "wait",
    "again",
    "give-up",
  ])
})
