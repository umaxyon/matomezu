import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test"
import { readFileSync } from "node:fs"
import { delimiter, join } from "node:path"
import { PassThrough } from "node:stream"
import { CLEARABLE_KEEP } from "../../../clients/opencode/clearable"
import {
  addUpdates,
  type ContextEvent,
  clearsOf,
  compactedTurn,
  editedPaths,
  envOf,
  failedText,
  type Matomezu,
  mcpServer,
  noteClearable,
  onCompaction,
  onPath,
  openSkill,
  type Processes,
  type PromptEvent,
  processes,
  type Ran,
  RESTART_MAX,
  type SessionApi,
  sendModel,
  startWatch,
  talked,
  textsOf,
  toolEdited,
  toolUsed,
  WATCH_STEADY,
  type WatchChild,
  watchUsage,
  wokenTurn,
  worktreeTurn,
} from "../../../clients/opencode/matomezu"
import { fakeWatch } from "./fakes"

// 偽の子プロセス: run は呼ばれた引数と標準入力を残し、ターンの始まり（opencode hook prompt）と会話のコンパクトのあと（opencode hook compacted）には answer（文字列なら標準出力）を返す。spawn は立てた watch を残す
const fakeProcesses = (answer: string | Ran = "") => {
  const runs: { args: string[]; input?: string }[] = []
  const spawned: (WatchChild & {
    killed: number
    args: string[]
    log?: string
    stdin: PassThrough
    end(why: string): void
  })[] = []
  const p: Processes = {
    run: async (_m, args, input) => {
      runs.push({ args, input })
      if (args.join(" ") === "opencode hook model") return { out: `{"sent":true}\n` }
      if (!["opencode hook prompt", "opencode hook compacted"].includes(args.slice(0, 3).join(" "))) return { out: "" }
      return typeof answer === "string" ? { out: answer } : answer
    },
    spawn: (_m, args, ended, log) => {
      const child = {
        stdin: new PassThrough(),
        killed: 0,
        args,
        log,
        end: (why: string) => ended(() => why),
        kill() {
          child.killed++
        },
      }
      spawned.push(child)
      return child
    },
  }
  return { p, runs, spawned }
}

// 偽の会話の口: 親（parentID）を答え、文脈の項目・題名の変更を残す
const fakeSession = (parentID?: string, parents: Record<string, string> = {}) => {
  const calls: string[] = []
  const session = {
    hook: async () => {},
    get: async (input: { sessionID: string }) => {
      const parent = parents[input.sessionID] ?? (input.sessionID === parentID ? undefined : parentID)
      return parent ? { parentID: parent } : {}
    },
    update: async (input: { title: string }) => calls.push(`update ${input.title}`),
    instructions: {
      entry: {
        put: async (input: { key: string; value: string }) => calls.push(`put ${input.key} ${input.value}`),
        remove: async (input: { key: string }) => calls.push(`remove ${input.key}`),
      },
    },
  } as unknown as SessionApi
  return { session, calls }
}

let seq = 0
// 会話の id は、テストごとに違う物（親を持つかは会話ごとに覚えるため）
const sessionID = () => `ses_test_${++seq}`
const m: Matomezu = { bin: "/x/matomezu" }

describe("watch", () => {
  test("実行ファイルと保管庫の組ごとに 1 本だけ立て、最後の後始末で止める", () => {
    const { p, spawned } = fakeProcesses()
    const a: Matomezu = { bin: "/w1/matomezu" }
    const b: Matomezu = { bin: "/w1/matomezu", home: "/w1/.dev-home" }
    const stopA1 = startWatch(a, p)
    const stopA2 = startWatch(a, p)
    const stopB = startWatch(b, p)
    expect(spawned.length).toBe(2)
    expect(spawned[0]?.args).toEqual(["opencode", "watch", "--host", String(process.pid)])
    stopA1()
    stopA1()
    expect(spawned[0]?.killed).toBe(0)
    stopA2()
    expect(spawned[0]?.killed).toBe(1)
    stopB()
    expect(spawned[1]?.killed).toBe(1)
  })
})

describe("watch の立て直し", () => {
  beforeEach(() => {
    jest.useFakeTimers()
  })
  afterEach(() => {
    jest.useRealTimers()
  })

  // fail は、最後に起こした watch を終わらせ、間 wait の直前には起こさず、過ぎたら起こすのを確かめる
  const fail = (spawned: ReturnType<typeof fakeProcesses>["spawned"], wait: number) => {
    const n = spawned.length
    spawned.at(-1)!.end("exit status 5")
    jest.advanceTimersByTime(wait - 1)
    expect(spawned.length).toBe(n)
    jest.advanceTimersByTime(1)
    expect(spawned.length).toBe(n + 1)
  }
  const WAITS = [1_000, 2_000, 4_000, 8_000, 16_000, 32_000, RESTART_MAX]

  test("終わったら間をおいて立て直し、続けて終わると間が上限まで延び、動き続けたあとは初めの間に戻る", () => {
    const { p, spawned } = fakeProcesses()
    const stop = startWatch({ bin: "/r1/matomezu" }, p)
    for (const wait of [...WAITS, RESTART_MAX]) fail(spawned, wait)
    jest.advanceTimersByTime(WATCH_STEADY)
    fail(spawned, 1_000)
    stop()
  })

  test("終わった訳と動いていた長さを、次に起こす watch に渡す。間が上限まで延びたあとの分は渡さない", () => {
    const { p, spawned } = fakeProcesses()
    const stop = startWatch({ bin: "/r5/matomezu" }, p)
    jest.advanceTimersByTime(300)
    fail(spawned, 1_000)
    expect(spawned.map(child => child.log)).toEqual([undefined, "ran 300ms: exit status 5"])
    for (const wait of WAITS.slice(1)) fail(spawned, wait)
    expect(spawned.at(-1)!.log).toBe("ran 0ms: exit status 5")
    fail(spawned, RESTART_MAX)
    expect(spawned.at(-1)!.log).toBeUndefined()
    stop()
  })

  test("待つ間の setup はすぐに 1 本だけ起こす。止めたあとと、止めた watch の終わりでは起こさない", () => {
    const { p, spawned } = fakeProcesses()
    const a: Matomezu = { bin: "/r2/matomezu" }
    const stop1 = startWatch(a, p)
    spawned[0]!.end("exit status 5")
    const stop2 = startWatch(a, p)
    expect(spawned.length).toBe(2)
    spawned[0]!.end("exit status 5")
    jest.advanceTimersByTime(RESTART_MAX)
    expect(spawned.length).toBe(2)
    spawned[1]!.end("exit status 5")
    stop1()
    stop2()
    jest.advanceTimersByTime(RESTART_MAX)
    expect(spawned.length).toBe(2)
    const stop3 = startWatch(a, p)
    stop3()
    expect(spawned[2]?.killed).toBe(1)
    spawned[2]!.end("signal SIGTERM")
    jest.advanceTimersByTime(RESTART_MAX)
    expect(spawned.length).toBe(3)
  })

  test("立て直したあとも、進んでいるクリアの返事と、クリアできる会話の集まりを、新しい watch に送る", () => {
    const { p, spawned } = fakeProcesses()
    const a: Matomezu = { bin: "/r3/matomezu" }
    const stop = startWatch(a, p)
    const clears = clearsOf(a)!
    let request = ""
    clears.ready("ses_r3", async (_event, data) => {
      request = data.request
    })
    clears.receive(JSON.stringify({ mode: "clear", session: "ses_r3", text: "next" }))
    noteClearable(["ses_r3"])
    fail(spawned, 1_000)
    expect(clears.claim({ sessionID: "ses_r3", request })).toBe("next")
    clears.failed({ sessionID: "ses_r3", request })
    const { stdin } = spawned[1]!
    const lines = [stdin.read(), stdin.read()].map(String)
    expect(lines).toEqual(['{"clearable":["ses_r3"]}\n', '{"session":"ses_r3","result":"failed"}\n'])
    noteClearable([], Date.now() + CLEARABLE_KEEP + 1) // ほかのテストに会話を残さない
    stop()
  })

  test("間が上限まで延びても続かなければ、参加している会話の利用者の発言のターンに、訳を 1 度だけ渡す", async () => {
    const { p, runs, spawned } = fakeProcesses('{"joinedState":"held"}')
    const a: Matomezu = { bin: "/r4/matomezu" }
    const { session } = fakeSession()
    const talk = async (id: string, metadata?: Record<string, unknown>, q = p) => {
      await talked(session, a, async () => {}, { sessionID: id, prompt: { text: "hi" }, metadata }, q)
      return runs.at(-1)?.args.find(arg => arg.startsWith("--watch-failed"))
    }
    const stop = startWatch(a, p)
    for (const wait of WAITS.slice(0, -1)) fail(spawned, wait)
    const [one, two] = [sessionID(), sessionID()]
    expect(await talk(one)).toBeUndefined()
    fail(spawned, RESTART_MAX)
    expect(await talk(one, { matomezu: "wake" })).toBeUndefined()
    // 参加していない会話では、伝えたことにしない
    const none = fakeProcesses('{"joinedState":"none"}')
    await talk(two, undefined, none.p)
    expect(none.runs[0]?.args).toContain("--watch-failed=exit status 5")
    expect(await talk(one)).toBe("--watch-failed=exit status 5")
    expect(await talk(one)).toBeUndefined()
    expect(await talk(two)).toBe("--watch-failed=exit status 5")
    jest.advanceTimersByTime(WATCH_STEADY)
    expect(await talk(sessionID())).toBeUndefined()
    stop()
  })
})

describe("本物の watch のプロセス", () => {
  // endOf は、終わりを待ち、少しおいて（標準エラーの残りと、2 度目の知らせを待つ）、知らせの数と訳を返す
  const endOf = async (bin: string, args: string[]) => {
    let ends = 0
    const why = await new Promise<() => string>(resolve => {
      processes.spawn({ bin }, args, why => {
        ends++
        resolve(why)
      })
    })
    await new Promise(resolve => setTimeout(resolve, 100))
    return { ends, why: why() }
  }

  test("終わりは 1 度だけ知らせ、訳は終わりの値と、標準エラーの最後の行（Go が落ちたときは、その訳の行）。起動できなかったときも知らせる", async () => {
    expect(await endOf("/no/such/matomezu", [])).toEqual({ ends: 1, why: expect.stringContaining("ENOENT") })
    expect(await endOf(process.execPath, ["-e", "process.exit(5)"])).toEqual({ ends: 1, why: "exit status 5" })
    const failing = ["-e", "console.error('a\\nboom'); process.exit(1)"]
    expect(await endOf(process.execPath, failing)).toEqual({ ends: 1, why: "exit status 1; last output: boom" })
    const panicking = ["-e", "console.error('old\\npanic: nil map\\n\\nmain.go:3 +0x5b'); process.exit(2)"]
    expect(await endOf(process.execPath, panicking)).toEqual({
      ends: 1,
      why: "exit status 2; last output: panic: nil map",
    })
  })
})

describe("ターンの始まり", () => {
  const say = async () => {}
  const event = (metadata?: Record<string, unknown>): PromptEvent => ({
    sessionID: sessionID(),
    prompt: { text: "hi" },
    metadata,
  })

  test("起こす知らせの印のある発言には --woken を付け、ない発言には付けない。--host は付けない", async () => {
    const { session } = fakeSession()
    const woken = fakeProcesses()
    const e = event({ matomezu: "wake" })
    await talked(session, m, say, e, woken.p)
    expect(woken.runs.map(r => r.args)).toEqual([["opencode", "hook", "prompt", "--woken", "--joined=split"]])
    expect(JSON.parse(woken.runs[0]?.input ?? "")).toEqual({ session_id: e.sessionID, prompt: "hi" })
    for (const metadata of [undefined, { matomezu: "other" }, { other: "wake" }]) {
      const talk = fakeProcesses()
      await talked(session, m, say, event(metadata), talk.p)
      expect(talk.runs.map(r => r.args)).toEqual([["opencode", "hook", "prompt", "--joined=split"]])
    }
  })

  test("AI に足す文があればターンごとの項目に入れ、無ければ消す。参加を伝える文は別の項目に入れ、無いターンにも消さず、参加者が結ばれていなければ消す", async () => {
    const put = fakeSession()
    await talked(
      put.session,
      m,
      say,
      event(),
      fakeProcesses(`{"forAi":"NOTE","joined":"You joined","joinedState":"held"}\n`).p,
    )
    expect(put.calls).toEqual(["put matomezu NOTE", "put matomezu-joined You joined"])
    const keep = fakeSession()
    await talked(keep.session, m, say, event(), fakeProcesses(`{"joinedState":"held"}\n`).p)
    expect(keep.calls).toEqual(["remove matomezu"])
    const old = fakeSession()
    await talked(old.session, m, say, event(), fakeProcesses("").p)
    expect(old.calls).toEqual(["remove matomezu"])
    const none = fakeSession()
    await talked(none.session, m, say, event(), fakeProcesses(`{"joinedState":"none"}\n`).p)
    expect(none.calls).toEqual(["remove matomezu", "remove matomezu-joined"])
  })

  test("matomezu が 0 でない値で終わったら（部品の行を読めない古い matomezu など）、落ちた行と訳と外し方を文脈の項目に入れる", async () => {
    const { session, calls } = fakeSession()
    const failed = "error: unexpected argument opencode"
    await talked(session, m, say, event(), fakeProcesses({ out: "", failed }).p)
    const text = failedText(m, ["opencode", "hook", "prompt", "--joined=split"], failed)
    expect(calls).toEqual([`put matomezu ${text}`])
    for (const part of [
      "`matomezu opencode hook prompt --joined=split`",
      "/x/matomezu",
      "unexpected argument",
      "`opencode plugin remove matomezu-opencode`",
    ]) {
      expect(text).toContain(part)
    }
    expect(failedText({ ...m, root: "/repo" }, ["opencode"], "x")).toContain("build that matomezu again")
  })

  test("matomezu を動かすときは、このプラグインのフォルダ（package.json の在る所）を環境変数で渡す", () => {
    expect(envOf(m).MATOMEZU_OPENCODE_PLUGIN_ROOT).toMatch(/clients[\\/]opencode$/)
    expect(envOf({ ...m, home: "/h" }).MATOMEZU_HOME).toBe("/h")
  })

  test("題名は会話の題名に、利用者に見せる文は会話の id を添えて渡す", async () => {
    const { session, calls } = fakeSession()
    const said: string[] = []
    const e = event()
    const answer = `{"message":"参加しました","joined":"You joined","sessionTitle":"ひよこ"}\n`
    await talked(session, m, async (id, message) => said.push(`${id} ${message}`), e, fakeProcesses(answer).p)
    expect(calls).toEqual(["remove matomezu", "put matomezu-joined You joined", "update ひよこ"])
    expect(said).toEqual([`${e.sessionID} 参加しました`])
  })

  test("親を持つ会話（サブエージェント）では、matomezu を呼ばず、文脈の項目にも触らない", async () => {
    const { session, calls } = fakeSession("ses_parent")
    const { p, runs } = fakeProcesses(`{"forAi":"NOTE"}`)
    await talked(session, m, say, event(), p)
    await sendModel(session, m, { sessionID: sessionID(), model: { providerID: "opencode", id: "x" } }, p)
    expect(runs).toEqual([])
    expect(calls).toEqual([])
  })
})

describe("起こす知らせで始まったターン", () => {
  const say = async () => {}
  const wake = (id: string, metadata: Record<string, unknown> = { matomezu: "wake" }) => ({
    id,
    role: "user",
    content: [{ type: "text", text: "matomezu: the user accepted" }],
    metadata,
  })

  test("最後の入力が起こす知らせなら、1 度だけ --woken を付けて知らせ、AI に足す文と参加を伝える文をこの呼び出しにも足す物として返す", async () => {
    const { session, calls } = fakeSession()
    const { p, runs } = fakeProcesses(`{"forAi":"NOTE","joined":"You joined"}`)
    const id = sessionID()
    const e = { sessionID: id, messages: [wake(`msg_${id}`)] }
    expect(await wokenTurn(session, m, say, e, p)).toEqual(["You joined", "NOTE"])
    expect(await wokenTurn(session, m, say, e, p)).toEqual([])
    expect(runs.map(r => r.args)).toEqual([["opencode", "hook", "prompt", "--woken", "--joined=split"]])
    expect(JSON.parse(runs[0]?.input ?? "")).toEqual({ session_id: id, prompt: "matomezu: the user accepted" })
    expect(calls).toEqual(["put matomezu NOTE", "put matomezu-joined You joined"])
  })

  test("印の無い入力・利用者の発言でない最後の物では、何もしない", async () => {
    const { session, calls } = fakeSession()
    const { p, runs } = fakeProcesses(`{"forAi":"x"}`)
    const id = sessionID()
    await wokenTurn(session, m, say, { sessionID: id, messages: [wake(`msg_a_${id}`, {})] }, p)
    await wokenTurn(session, m, say, { sessionID: id, messages: [{ ...wake(`msg_b_${id}`), role: "assistant" }] }, p)
    await wokenTurn(session, m, say, { sessionID: id }, p)
    expect(runs).toEqual([])
    expect(calls).toEqual([])
  })
})

describe("モデルの呼び出しに足す文", () => {
  const said = (id: string, role: string, metadata?: Record<string, unknown>) => ({ id, role, metadata })
  const update = (text: string) => ({ role: "system", content: [{ type: "text", text }] })

  test("最後の入力のすぐ前に 1 つのメッセージとして足し、前の物と会話より前の system は変えない", () => {
    const [past, input] = [said("a", "assistant"), said("b", "user")]
    const system = [{ type: "text", text: "SYSTEM" }]
    const e: ContextEvent & { system: unknown[] } = { sessionID: "s", messages: [past, input], system }
    addUpdates(e, ["You joined", "NOTE"])
    expect(e.messages).toEqual([past, update("You joined\nNOTE"), input])
    expect(e.system).toEqual([{ type: "text", text: "SYSTEM" }])
  })

  test("最後の物がツールの結果か会話のコンパクトの要約なら、そのあとに足す", () => {
    for (const last of [said("t", "tool"), said("c", "user", { keepID: "k" })]) {
      const e: ContextEvent = { sessionID: "s", messages: [last] }
      addUpdates(e, ["CHECK"])
      expect(e.messages).toEqual([last, update("CHECK")])
    }
  })

  test("足す文が無ければ、何も足さない", () => {
    const input = said("a", "user")
    const e: ContextEvent = { sessionID: "s", messages: [input] }
    addUpdates(e, [])
    expect(e.messages).toEqual([input])
  })

  test("文を集める関数が投げたら、空にする", async () => {
    expect(await textsOf(() => Promise.reject(new Error("x")))).toEqual([])
  })
})

describe("会話のコンパクト", () => {
  const user = (id: string) => ({ id, role: "user", content: [{ type: "text", text: "hi" }] })
  const checkpoint = (id: string) => ({ ...user(id), metadata: { keepID: "msg_kept" } })

  test("compaction のフックのあと、会話の頭が新しい要約になった最初の呼び出しで 1 度だけ hook compacted を呼び、参加を伝える文を項目に入れ、この呼び出しにも足す物として返す", async () => {
    const { session, calls } = fakeSession()
    const { p, runs } = fakeProcesses(`{"joined":"Your conversation was compacted"}`)
    const id = sessionID()
    await compactedTurn(session, m, { sessionID: id, messages: [user(`a_${id}`)] }, p)
    onCompaction(id)
    // 要約させる呼び出しなどで会話の頭が変わらなければ、まだ呼ばない
    await compactedTurn(session, m, { sessionID: id, messages: [user(`a_${id}`)] }, p)
    expect(runs).toEqual([])
    const e = { sessionID: id, messages: [checkpoint(`c_${id}`)] }
    expect(await compactedTurn(session, m, e, p)).toEqual(["Your conversation was compacted"])
    expect(await compactedTurn(session, m, e, p)).toEqual([])
    expect(runs.map(r => r.args)).toEqual([["opencode", "hook", "compacted"]])
    expect(JSON.parse(runs[0]?.input ?? "")).toEqual({ session_id: id })
    expect(calls).toEqual(["put matomezu-joined Your conversation was compacted"])
  })

  test("compaction のフックが無ければ、会話の頭が要約でも呼ばない。サブエージェントの会話でも呼ばない", async () => {
    const { session, calls } = fakeSession()
    const { p, runs } = fakeProcesses(`{"joined":"x"}`)
    const id = sessionID()
    await compactedTurn(session, m, { sessionID: id, messages: [checkpoint(`c_${id}`)] }, p)
    const child = fakeSession("ses_parent")
    const cid = sessionID()
    onCompaction(cid)
    await compactedTurn(child.session, m, { sessionID: cid, messages: [checkpoint(`c_${cid}`)] }, p)
    expect(runs).toEqual([])
    expect([...calls, ...child.calls]).toEqual([])
  })

  test("古い matomezu が hook compacted を読めず部品の食い違いを forAi で返したら、ターンごとの項目に入れ、参加を伝える文の項目には触らない", async () => {
    const { session, calls } = fakeSession()
    const { p } = fakeProcesses(`{"forAi":"the plugin is newer"}`)
    const id = sessionID()
    onCompaction(id)
    await compactedTurn(session, m, { sessionID: id, messages: [checkpoint(`c_${id}`)] }, p)
    expect(calls).toEqual(["put matomezu the plugin is newer"])
  })
})

describe("モデル", () => {
  test("会話のモデルか effort が変わったときだけ、プロバイダとモデルの名前と effort（選んでいなければ空）を --host なしで知らせる", async () => {
    const { session } = fakeSession()
    const { p, runs } = fakeProcesses()
    const id = sessionID()
    const model = { providerID: "opencode", id: "deepseek" }
    await sendModel(session, m, { sessionID: id, model }, p)
    await sendModel(session, m, { sessionID: id, model }, p)
    await sendModel(session, m, { sessionID: id, model: { providerID: "opencode", id: "other" } }, p)
    const other = { providerID: "opencode", id: "other" }
    await sendModel(session, m, { sessionID: id, model: { ...other, variant: "default" } }, p)
    await sendModel(session, m, { sessionID: id, model: { ...other, variant: "high" } }, p)
    expect(runs.map(r => [r.args, JSON.parse(r.input ?? "")])).toEqual([
      [["opencode", "hook", "model"], { session_id: id, model: "opencode/deepseek", effort: { level: "" } }],
      [["opencode", "hook", "model"], { session_id: id, model: "opencode/other", effort: { level: "" } }],
      [["opencode", "hook", "model"], { session_id: id, model: "opencode/other", effort: { level: "high" } }],
    ])
  })

  const model = { providerID: "opencode", id: "deepseek" }
  const say = async () => {}

  test("ターンが始まったら、変わっていなくても 1 度知らせる（起こす知らせで始まったターンも）", async () => {
    const { session } = fakeSession()
    const { p, runs } = fakeProcesses()
    const id = sessionID()
    const sends = () => runs.filter(r => r.args[2] === "model").length
    const calls = async () => {
      await sendModel(session, m, { sessionID: id, model }, p)
      await sendModel(session, m, { sessionID: id, model }, p)
    }
    await calls()
    expect(sends()).toBe(1)
    await talked(session, m, say, { sessionID: id, prompt: { text: "hi" } }, p)
    await calls()
    expect(sends()).toBe(2)
    const wake = { id: `w_${id}`, role: "user", metadata: { matomezu: "wake" }, content: [{ text: "PING" }] }
    await wokenTurn(session, m, say, { sessionID: id, messages: [wake] }, p)
    await calls()
    expect(sends()).toBe(3)
  })

  test("知らせたと答えが無ければ次の呼び出しで送り直し、送っている間の呼び出しは重ねて送らない", async () => {
    const { session } = fakeSession()
    const { p } = fakeProcesses()
    const id = sessionID()
    const answers: ((out: string) => void)[] = []
    const run: Processes["run"] = () => new Promise(resolve => answers.push(out => resolve({ out })))
    const send = (id_ = model.id) =>
      sendModel(session, m, { sessionID: id, model: { ...model, id: id_ } }, { ...p, run })
    const first = send()
    await send()
    expect(answers.length).toBe(1)
    answers[0]?.("")
    await first
    const second = send()
    await Bun.sleep(0)
    expect(answers.length).toBe(2)
    // 前のモデルの失敗があとから分かっても、今のモデルの控えは消さない
    const other = send("other")
    await Bun.sleep(0)
    answers[2]?.(`{"sent":true}`)
    await other
    answers[1]?.("")
    await second
    await send("other")
    expect(answers.length).toBe(3)
  })
})

// MCP は matomezu opencode mcp で立てる（opencode が _meta に添えるセッション id の置き場所は、そのコマンドが知る）
test("the MCP is started with matomezu opencode mcp", () => {
  expect(mcpServer({ bin: "mz" }).command).toEqual(["mz", "opencode", "mcp"])
  expect(mcpServer({ bin: "mz", root: "/nowhere" }).command.slice(0, 3)).toEqual(["mz", "opencode", "mcp"])
})

describe("PATH の matomezu", () => {
  // 偽の PATH: files にあるファイルだけが動かせる。ask は聞かれた入口を残して answer を返す。
  // 道は、動かしている OS の書き方で作る（onPath が node:path で読むため）
  const look = (platform: string, files: string[], answer = "") => {
    const asks: string[] = []
    return {
      asks,
      look: {
        platform,
        path: ["/a", "/b"].join(delimiter),
        executable: (path: string) => files.includes(path),
        ask: async (cmd: string) => {
          asks.push(cmd)
          return answer
        },
      },
    }
  }

  test("実行ファイルがあればそれを使い、入口には聞かない", async () => {
    const linux = look("linux", [join("/b", "matomezu")])
    expect(await onPath(linux.look)).toEqual({ bin: join("/b", "matomezu") })
    const win = look("win32", [join("/a", "matomezu.cmd"), join("/b", "matomezu.exe")])
    expect(await onPath(win.look)).toEqual({ bin: join("/b", "matomezu.exe") })
    expect(win.asks).toEqual([])
  })

  test("Windows で入口 matomezu.cmd だけがあれば、本体の場所を 1 度だけ聞いて直に使う", async () => {
    // 聞いた答えはプロセスに 1 つの表に残るので、入口の場所はテストごとに変える
    const dir = `/w${++seq}`
    const cmd = join(dir, "matomezu.cmd")
    const win = look("win32", [cmd, "/npm/cli/matomezu.exe"], "/npm/cli/matomezu.exe")
    win.look.path = [dir, "/b"].join(delimiter)
    expect(await onPath(win.look)).toEqual({ bin: "/npm/cli/matomezu.exe" })
    expect(await onPath(win.look)).toEqual({ bin: "/npm/cli/matomezu.exe" })
    expect(win.asks).toEqual([cmd])
  })

  test("入口が本体の場所を答えなければ（古い matomezu）、AI に伝える文を返す。Windows でなければ入口を探さない", async () => {
    const cmd = join("/b", "matomezu.cmd")
    const win = look("win32", [cmd], "error: unexpected argument")
    const found = await onPath(win.look)
    expect(found !== undefined && "missing" in found && found.missing).toContain(cmd)
    expect(await onPath(look("linux", [cmd]).look)).toBeUndefined()
  })
})

describe("worktree 重複通知", () => {
  test("編集のツールの入力から、編集したファイルを読む（patch は足す・直す・消す・移す行）。ほかのツールは読まない", () => {
    expect(editedPaths("edit", { filePath: "/w/a.ts" })).toEqual(["/w/a.ts"])
    expect(editedPaths("write", { path: "b.ts", content: "x" })).toEqual(["b.ts"])
    expect(editedPaths("write", { filePath: "b.ts" })).toEqual(["b.ts"])
    const patchText =
      "*** Begin Patch\n*** Update File: web/c.ts\n*** Move to: web/d.ts\n@@\n-*** Add File: no\n*** Delete File: e.md\n*** End Patch"
    expect(editedPaths("apply_patch", { patchText })).toEqual(["web/c.ts", "web/d.ts", "e.md"])
    expect(editedPaths("patch", { patchText })).toEqual(["web/c.ts", "web/d.ts", "e.md"])
    expect(editedPaths("read", { filePath: "/w/a.ts" })).toEqual([])
    expect(editedPaths("edit", undefined)).toEqual([])
  })

  test("編集のあと、一番上の会話で matomezu に知らせ、答えの文をその会話の次のモデルの呼び出しに足す物として 1 度だけ返す", async () => {
    const runs: { args: string[]; input?: string }[] = []
    const p: Processes = {
      run: async (_m, args, input) => {
        runs.push({ args, input })
        return { out: `{"notice":"CHECK"}\n` }
      },
      spawn: () => {
        throw new Error("no spawn")
      },
    }
    const { session } = fakeSession(undefined, { child: "middle", middle: "parent" })
    await toolEdited(session, m, { sessionID: "child", tool: "read", input: { filePath: "/w/a" } }, "/w", p)
    expect(runs).toEqual([])
    await toolEdited(session, m, { sessionID: "child", tool: "edit", input: { filePath: "/w/a" } }, "/w", p)
    expect(runs).toEqual([
      {
        args: ["opencode", "hook", "edit"],
        input: JSON.stringify({ session_id: "parent", agent_id: "child", cwd: "/w", paths: ["/w/a"] }),
      },
    ])
    expect(worktreeTurn({ sessionID: "child" })).toEqual(["CHECK"])
    expect(worktreeTurn({ sessionID: "child" })).toEqual([])
  })
})

describe("ツールの使い終わりとターンの終わり", () => {
  // slow は、run がすぐ終わらず、done を呼ぶと 1 つ終わる偽の子プロセス
  const slow = () => {
    const { p, runs } = fakeProcesses()
    const waits: (() => void)[] = []
    const run = p.run
    p.run = async (...args) => {
      const answer = run(...args)
      await new Promise<void>(resolve => waits.push(resolve))
      return answer
    }
    return { p, runs, done: () => waits.shift()?.() }
  }
  const settle = () => new Promise(resolve => setTimeout(resolve, 5))
  const ends = (...rows: [string, string][]) => ({
    async subscribe() {
      return (async function* () {
        for (const [sessionID, result] of rows)
          yield { type: `session.execution.${result}`, data: { sessionID, assistantMessageID: "" } }
      })()
    },
  })
  const signal = new AbortController().signal

  test("ツールの使い終わりを、サブエージェントなら一番上の会話で知らせる", async () => {
    const [own, child] = [sessionID(), sessionID()]
    const { p, runs } = fakeProcesses()
    await toolUsed(fakeSession().session, m, own, p)
    await toolUsed(fakeSession(undefined, { [child]: own }).session, m, child, p)
    const args = ["opencode", "hook", "tool-used"]
    expect(runs).toEqual([
      { args, input: JSON.stringify({ session_id: own }) },
      { args, input: JSON.stringify({ session_id: own, agent_id: child }) },
    ])
  })

  test("送っている間に使い終えたツールは、次の 1 つにまとめる", async () => {
    const id = sessionID()
    const { p, runs, done } = slow()
    const { session } = fakeSession()
    const sent = [1, 2, 3, 4].map(() => toolUsed(session, m, id, p))
    await settle()
    expect(runs).toHaveLength(1)
    done()
    await settle()
    expect(runs).toHaveLength(2)
    done()
    await Promise.all(sent)
    expect(runs).toHaveLength(2)
  })

  test("ターンの終わりは、応答の前の失敗でも中断でも、このフォルダで始まった会話で 1 度だけ知らせる。サブエージェントの会話は知らせない", async () => {
    const [ok, failed, stopped, child, elsewhere] = [1, 2, 3, 4, 5].map(sessionID) as [
      string,
      string,
      string,
      string,
      string,
    ]
    const { p, runs } = fakeProcesses()
    const event = ends(
      [ok, "succeeded"],
      [ok, "succeeded"],
      [failed, "failed"],
      [stopped, "interrupted"],
      [child, "succeeded"],
      [elsewhere, "succeeded"],
    )
    const { session } = fakeSession(undefined, { [child]: ok })
    const api = { session, location: { directory: "/one" }, event, model: { list: async () => ({ data: [] }) } }
    await watchUsage(api, m, signal, p, undefined, new Set([ok, failed, stopped, child]))
    expect(runs).toEqual(
      [ok, failed, stopped].map(id => ({
        args: ["opencode", "hook", "turn-ended"],
        input: JSON.stringify({ session_id: id, cwd: "/one" }),
      })),
    )
  })

  test("ターンの終わりは、送っている途中のツールの使い終わりのあとに知らせる", async () => {
    const [id, child] = [sessionID(), sessionID()]
    const { p, runs, done } = slow()
    const { session } = fakeSession(undefined, { [child]: id })
    void toolUsed(session, m, child, p)
    const api = {
      session,
      location: { directory: "/one" },
      event: ends([id, "interrupted"]),
      model: { list: async () => ({ data: [] }) },
    }
    const watched = watchUsage(api, m, signal, p, undefined, new Set([id]))
    await settle()
    expect(runs.map(r => r.args[2])).toEqual(["tool-used"])
    done()
    await settle()
    expect(runs.map(r => r.args[2])).toEqual(["tool-used", "turn-ended"])
    done()
    await watched
  })

  test("ターンの終わりは、ほかの会話のツールの使い終わりを待たない", async () => {
    const [id, other] = [sessionID(), sessionID()]
    const { p, runs, done } = slow()
    const { session } = fakeSession()
    const used = toolUsed(session, m, other, p)
    const api = {
      session,
      location: { directory: "/one" },
      event: ends([id, "succeeded"]),
      model: { list: async () => ({ data: [] }) },
    }
    const watched = watchUsage(api, m, signal, p, undefined, new Set([id]))
    await settle()
    expect(runs.map(r => r.args[2])).toEqual(["tool-used", "turn-ended"])
    done()
    done()
    await Promise.all([used, watched])
  })

  test("次のターンの始まりは、量の知らせを待つ前のターンの終わりのあとに知らせる", async () => {
    const id = sessionID()
    const { p, runs, done } = slow()
    const { session } = fakeSession()
    const data = { sessionID: id, assistantMessageID: "a1" }
    const event = {
      async subscribe() {
        return (async function* () {
          for (const type of ["session.step.started", "session.step.ended", "session.execution.succeeded"])
            yield { type, location: { directory: "/one" }, data }
        })()
      },
    }
    const api = { session, location: { directory: "/one" }, event, model: { list: async () => ({ data: [] }) } }
    const watched = watchUsage(api, m, signal, p, undefined, new Set([id]))
    await settle()
    const next = talked(session, m, async () => {}, { sessionID: id, prompt: { text: "hi" } }, p)
    const sent = ["context-use", "turn-ended", "prompt"]
    for (let n = 1; n <= sent.length; n++) {
      await settle()
      expect(runs.map(r => r.args[2])).toEqual(sent.slice(0, n))
      done()
    }
    await Promise.all([watched, next])
  })
})

test("クリア後の起こす知らせで参加が移らなければ、元の会話へ一度だけ失敗を返す", async () => {
  for (const answer of ["", '{"joinedState":"none"}', '{"joinedState":"held"}']) {
    const { p, runs } = fakeProcesses(answer)
    const stdin = new PassThrough()
    p.spawn = () => fakeWatch(stdin)
    const stop = startWatch(m, p)
    try {
      const clears = clearsOf(m)!
      let request = ""
      clears.ready("old", async (_event, data) => {
        request = data.request
        clears.claim(data)
      })
      clears.receive(JSON.stringify({ mode: "clear", session: "old", text: "next" }))
      const last = {
        role: "user",
        id: crypto.randomUUID(),
        metadata: { matomezu: "wake", request, from: "old" },
        content: [{ text: "next" }],
      }
      const event = { sessionID: "new", messages: [last] }
      await wokenTurn(fakeSession().session, m, async () => {}, event, p)
      expect(runs[0]?.args).toContain("--replaces=old")
      clears.failed({ sessionID: "old", request })
      stdin.end()
      let report = ""
      for await (const chunk of stdin) report += chunk
      const rows = report
        .trim()
        .split("\n")
        .map((s: string) => JSON.parse(s).result)
      expect(rows).toEqual(answer.includes("held") ? ["ready"] : ["ready", "failed"])
    } finally {
      stop()
    }
  }
})

test("クリアの準備は同じフォルダで応答した会話の正常終了だけ。終了の知らせにはフォルダがない", async () => {
  const { p } = fakeProcesses()
  const stdin = new PassThrough()
  p.spawn = () => fakeWatch(stdin)
  const stop = startWatch(m, p)
  try {
    const location = { directory: "/one" }
    const event = {
      async subscribe() {
        return (async function* () {
          for (const [sessionID, result] of [
            ["other", "succeeded"],
            ["interrupted", "interrupted"],
            ["failed", "failed"],
            ["own", "succeeded"],
          ] as const) {
            const data = { sessionID, assistantMessageID: "a" }
            const folder = sessionID === "other" ? { directory: "/two" } : location
            yield { type: "session.step.started", data, location: folder }
            yield { type: "session.step.ended", data, location: folder }
            yield { type: `session.execution.${result}`, data }
          }
        })()
      },
    }
    const api = { session: fakeSession().session, location, event, model: { list: async () => ({ data: [] }) } }
    await watchUsage(api, m, new AbortController().signal, p, async () => {})
    expect(stdin.read()?.toString()).toBe('{"session":"own","result":"ready"}\n')
  } finally {
    stop()
  }
})

test("opencode は同じ呼び出しの開始と完了を組にし、直近の量とそのモデルの上限を送る", async () => {
  const { session } = fakeSession()
  const { p, runs } = fakeProcesses()
  const model = { id: "test", providerID: "local" }
  const start = { assistantMessageID: "a", model }
  const end = {
    assistantMessageID: "a",
    tokens: { input: 100, output: 10, reasoning: 3, cache: { read: 500, write: 2 } },
  }
  const events = (sessionID: string) => ({
    async subscribe() {
      return (async function* () {
        const location = { directory: "/one" }
        yield { location, type: "session.step.started", data: { ...start, sessionID } }
        yield { location, type: "session.step.ended", data: { ...end, sessionID, assistantMessageID: "old" } }
        yield { location, type: "session.step.ended", data: { ...end, sessionID } }
        yield {
          location,
          type: "session.step.started",
          data: { ...start, sessionID, model: { ...model, providerID: "other" } },
        }
        yield { location, type: "session.step.ended", data: { ...end, sessionID, tokens: { ...end.tokens, input: 1 } } }
      })()
    },
  })
  const api = {
    location: { directory: "/one" },
    session,
    event: events("usage-root"),
    model: { list: async () => ({ data: [{ ...model, limit: { context: 49152 } }] }) },
  }
  const signal = new AbortController().signal
  await watchUsage(api, m, signal, p)
  await watchUsage({ ...api, location: { directory: "/two" } }, m, signal, p)
  await watchUsage({ ...api, event: events("usage-child"), session: fakeSession("parent").session }, m, signal, p)
  const args = ["opencode", "hook", "context-use"]
  expect(runs).toEqual([
    { args, input: JSON.stringify({ session_id: "usage-root", used: 615, limit: 49152 }) },
    { args, input: JSON.stringify({ session_id: "usage-root", used: 516 }) },
  ])
  await watchUsage(
    {
      ...api,
      model: {
        list: async () => {
          throw new Error("unavailable")
        },
      },
    },
    m,
    signal,
    p,
  )
  expect(runs[2]?.input).toBe(JSON.stringify({ session_id: "usage-root", used: 615 }))
})

test("参加前に使う open のスキルは、各プラグインで同じ依頼を受けて同じコマンドを呼ぶ", () => {
  expect(openSkill.id).toBe("matomezu-open")
  expect(openSkill.content).toContain("invoking this skill by name alone")
  expect(openSkill.content).toContain("@matomezu-open")
  expect(openSkill.content).toContain("only `matomezu open`")
  expect(openSkill.content).toContain("Never show or retrieve a screen URL")
  for (const client of ["claude-code", "codex", "grok", "grok/desktop/plugin", "antigravity"]) {
    const name = client === "claude-code" ? "open" : openSkill.id
    const file = join(import.meta.dir, "../../../clients", client, "skills", name, "SKILL.md")
    const [header, body = ""] = readFileSync(file, "utf8").replaceAll("\r\n", "\n").split("\n---\n")
    expect(header).toBe(`---\nname: ${name}\ndescription: ${openSkill.description}`)
    const invocation =
      client === "claude-code" ? "/matomezu:open" : client === "codex" ? "$matomezu-open" : "matomezu-open"
    const expected = openSkill.content.replace("@matomezu-open", invocation)
    if (client === "codex" || client === "antigravity") {
      if (client === "antigravity") {
        expect(body).toContain("On Windows and macOS when sandboxed")
        expect(body).toContain("one-time run")
        expect(body).toContain("Never change permission settings")
      }
      expect(body.trim().split("\n")[0]).toBe(expected.split("\n")[0])
      expect(body).toContain("only `matomezu open`")
      expect(body).toContain("outside the sandbox from the start")
      expect(body).toContain("Never show or retrieve a screen URL")
    } else expect(body.trim()).toBe(expected)
  }
  // Muse Code は Codex と同じ形で、サンドボックスの外での 1 回の実行を頼む
  const skill = (client: string) =>
    readFileSync(join(import.meta.dir, "../../../clients", client, "skills/matomezu-open/SKILL.md"), "utf8").replaceAll(
      "\r\n",
      "\n",
    )
  expect(skill("muse")).toBe(skill("codex").replace("$matomezu-open", "matomezu-open"))
})
