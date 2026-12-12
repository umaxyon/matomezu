import { describe, expect, test } from "bun:test"
import {
  envOf,
  failedText,
  type Matomezu,
  mcpServer,
  onPath,
  type Processes,
  type PromptEvent,
  type Ran,
  type SessionApi,
  sendModel,
  startWatch,
  talked,
  type WatchChild,
  wokenTurn,
} from "../../../clients/opencode/matomezu"

// 偽の子プロセス: run は呼ばれた引数と標準入力を残し、ターンの始まり（opencode hook prompt）には answer（文字列なら標準出力）を返す。spawn は立てた watch を残す
const fakeProcesses = (answer: string | Ran = "") => {
  const runs: { args: string[]; input?: string }[] = []
  const spawned: (WatchChild & { killed: number; args: string[] })[] = []
  const p: Processes = {
    run: async (_m, args, input) => {
      runs.push({ args, input })
      if (args.slice(0, 3).join(" ") !== "opencode hook prompt") return { out: "" }
      return typeof answer === "string" ? { out: answer } : answer
    },
    spawn: (_m, args) => {
      const child = {
        exitCode: null as number | null,
        signalCode: null as string | null,
        killed: 0,
        args,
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
const fakeSession = (parentID?: string) => {
  const calls: string[] = []
  const session = {
    hook: async () => {},
    get: async () => (parentID ? { parentID } : {}),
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

  test("止まった watch は、次の setup で立て直す", () => {
    const { p, spawned } = fakeProcesses()
    const a: Matomezu = { bin: "/w2/matomezu" }
    const stop1 = startWatch(a, p)
    spawned[0]!.exitCode = 1
    const stop2 = startWatch(a, p)
    expect(spawned.length).toBe(2)
    stop1()
    expect(spawned[1]?.killed).toBe(0)
    stop2()
    expect(spawned[1]?.killed).toBe(1)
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
    expect(woken.runs.map(r => r.args)).toEqual([["opencode", "hook", "prompt", "--woken"]])
    expect(JSON.parse(woken.runs[0]?.input ?? "")).toEqual({ session_id: e.sessionID, prompt: "hi" })
    for (const metadata of [undefined, { matomezu: "other" }, { other: "wake" }]) {
      const talk = fakeProcesses()
      await talked(session, m, say, event(metadata), talk.p)
      expect(talk.runs.map(r => r.args)).toEqual([["opencode", "hook", "prompt"]])
    }
  })

  test("AI に足す文があれば文脈の項目に入れ、無ければ項目を消す", async () => {
    const put = fakeSession()
    await talked(put.session, m, say, event(), fakeProcesses(`{"forAi":"NOTE"}\n`).p)
    expect(put.calls).toEqual(["put matomezu NOTE"])
    const remove = fakeSession()
    await talked(remove.session, m, say, event(), fakeProcesses("").p)
    expect(remove.calls).toEqual(["remove matomezu"])
  })

  test("matomezu が 0 でない値で終わったら（部品の行を読めない古い matomezu など）、落ちた行と訳と外し方を文脈の項目に入れる", async () => {
    const { session, calls } = fakeSession()
    const failed = "error: unexpected argument opencode"
    await talked(session, m, say, event(), fakeProcesses({ out: "", failed }).p)
    const text = failedText(m, ["opencode", "hook", "prompt"], failed)
    expect(calls).toEqual([`put matomezu ${text}`])
    for (const part of [
      "`matomezu opencode hook prompt`",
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
    const answer = `{"message":"参加しました","forAi":"You joined","sessionTitle":"ひよこ"}\n`
    await talked(session, m, async (id, message) => said.push(`${id} ${message}`), e, fakeProcesses(answer).p)
    expect(calls).toEqual(["put matomezu You joined", "update ひよこ"])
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

  test("最後の入力が起こす知らせなら、1 度だけ --woken を付けて知らせ、AI に足す文をこの呼び出しの system にも足す", async () => {
    const { session, calls } = fakeSession()
    const { p, runs } = fakeProcesses(`{"forAi":"You joined"}`)
    const id = sessionID()
    const system: unknown[] = []
    const e = { sessionID: id, messages: [wake(`msg_${id}`)], system }
    await wokenTurn(session, m, say, e, p)
    await wokenTurn(session, m, say, e, p)
    expect(runs.map(r => r.args)).toEqual([["opencode", "hook", "prompt", "--woken"]])
    expect(JSON.parse(runs[0]?.input ?? "")).toEqual({ session_id: id, prompt: "matomezu: the user accepted" })
    expect(calls).toEqual(["put matomezu You joined"])
    expect(system).toEqual([{ type: "text", text: "You joined" }])
  })

  test("印の無い入力・利用者の発言でない最後の物では、何もしない", async () => {
    const { session, calls } = fakeSession()
    const { p, runs } = fakeProcesses(`{"forAi":"x"}`)
    const id = sessionID()
    await wokenTurn(session, m, say, { sessionID: id, messages: [wake(`msg_a_${id}`, {})], system: [] }, p)
    await wokenTurn(session, m, say, { sessionID: id, messages: [{ ...wake(`msg_b_${id}`), role: "assistant" }] }, p)
    await wokenTurn(session, m, say, { sessionID: id }, p)
    expect(runs).toEqual([])
    expect(calls).toEqual([])
  })
})

describe("モデル", () => {
  test("会話のモデルが変わったときだけ、プロバイダとモデルの名前を --host なしで知らせる", async () => {
    const { session } = fakeSession()
    const { p, runs } = fakeProcesses()
    const id = sessionID()
    const model = { providerID: "opencode", id: "deepseek" }
    await sendModel(session, m, { sessionID: id, model }, p)
    await sendModel(session, m, { sessionID: id, model }, p)
    await sendModel(session, m, { sessionID: id, model: { providerID: "opencode", id: "other" } }, p)
    expect(runs.map(r => [r.args, JSON.parse(r.input ?? "")])).toEqual([
      [["opencode", "hook", "model"], { session_id: id, model: "opencode/deepseek" }],
      [["opencode", "hook", "model"], { session_id: id, model: "opencode/other" }],
    ])
  })
})

// MCP は matomezu opencode mcp で立てる（opencode が _meta に添えるセッション id の置き場所は、そのコマンドが知る）
test("the MCP is started with matomezu opencode mcp", () => {
  expect(mcpServer({ bin: "mz" }).command).toEqual(["mz", "opencode", "mcp"])
  expect(mcpServer({ bin: "mz", root: "/nowhere" }).command.slice(0, 3)).toEqual(["mz", "opencode", "mcp"])
})

describe("PATH の matomezu", () => {
  // 偽の PATH: files にあるファイルだけが動かせる。ask は聞かれた入口を残して answer を返す
  const look = (platform: string, files: string[], answer = "") => {
    const asks: string[] = []
    return {
      asks,
      look: {
        platform,
        path: "/a:/b",
        executable: (path: string) => files.includes(path),
        ask: async (cmd: string) => {
          asks.push(cmd)
          return answer
        },
      },
    }
  }

  test("実行ファイルがあればそれを使い、入口には聞かない", async () => {
    const linux = look("linux", ["/b/matomezu"])
    expect(await onPath(linux.look)).toEqual({ bin: "/b/matomezu" })
    const win = look("win32", ["/a/matomezu.cmd", "/b/matomezu.exe"])
    expect(await onPath(win.look)).toEqual({ bin: "/b/matomezu.exe" })
    expect(win.asks).toEqual([])
  })

  test("Windows で入口 matomezu.cmd だけがあれば、本体の場所を 1 度だけ聞いて直に使う", async () => {
    // 聞いた答えはプロセスに 1 つの表に残るので、入口の場所はテストごとに変える
    const dir = `/w${++seq}`
    const win = look("win32", [`${dir}/matomezu.cmd`, "/npm/cli/matomezu.exe"], "/npm/cli/matomezu.exe")
    win.look.path = `${dir}:/b`
    expect(await onPath(win.look)).toEqual({ bin: "/npm/cli/matomezu.exe" })
    expect(await onPath(win.look)).toEqual({ bin: "/npm/cli/matomezu.exe" })
    expect(win.asks).toEqual([`${dir}/matomezu.cmd`])
  })

  test("入口が本体の場所を答えなければ（古い matomezu）、AI に伝える文を返す。Windows でなければ入口を探さない", async () => {
    const win = look("win32", ["/b/matomezu.cmd"], "error: unexpected argument")
    const found = await onPath(win.look)
    expect(found !== undefined && "missing" in found && found.missing).toContain("/b/matomezu.cmd")
    expect(await onPath(look("linux", ["/b/matomezu.cmd"]).look)).toBeUndefined()
  })
})
