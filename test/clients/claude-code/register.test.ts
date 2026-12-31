// Claude Code の mod（register.ts）が、matomezu を開く鳥を出すかを、どの合図で訊き直すか。起こす知らせを受けるプログラムが続かない訳を、話しかけのフックに渡すか
import { expect, mock, test } from "bun:test"
import { join } from "node:path"
import { WORDS } from "../../../clients/claude-code/hooks/open-flow"

// SAID は、matomezu が答える字（初めの字と違う物）
const SAID = { ...WORDS, open: `${WORDS.open}!` }

// claude-code は Claude Code が mod に渡す口で、テストには無いので作り物にする。値は $ ごとに持つ
type Values = { values: Map<string, unknown> }
type Kept = { key: string; initial: unknown }
const read = async ($: Values, kept: Kept) => ($.values.has(kept.key) ? $.values.get(kept.key) : kept.initial)
mock.module("claude-code", () => ({
  atom: (ref: { key: string }, initial: unknown): Kept => ({ key: ref.key, initial }),
  read,
  update: async ($: Values, kept: Kept, change: (was: unknown) => unknown) => {
    $.values.set(kept.key, change(await read($, kept)))
  },
}))
// mod は型の確かめの外（tsconfig.json の exclude）なので、型を引き込まないようにパスを組んで読む
const { register } = (await import(join(import.meta.dir, "../../../clients/claude-code/hooks/register.ts"))) as {
  register: (on: (event: string, ...rest: unknown[]) => void) => void
}

type Heard = ($: object, e: object, next: (e: object) => Promise<object>) => Promise<object>

// conversation は、始まった会話 1 つ。asked は鳥を出すかを訊いた会話の id、shown は鳥を出すか
async function conversation(isInteractive: boolean) {
  const hooks = new Map<string, Heard>()
  register((event, ...rest) => {
    hooks.set(event, rest.at(-1) as Heard)
  })
  const asked: string[] = []
  const values = new Map<string, unknown>()
  let session = "S1"
  const $ = {
    values,
    session: { id: async () => session },
    store: { get: async () => undefined, set: async () => undefined },
    clock: { sleep: async () => undefined },
    process: {
      hookEnv: async () => ({}),
      run: async (argv: string[]) => {
        if (argv[2] !== "open-choice") return { exitCode: 1, stdout: "" }
        asked.push(argv.at(-1) ?? "")
        return { exitCode: 0, stdout: JSON.stringify({ running: true, show: true, words: SAID }) }
      },
      // 起こす知らせを受けるプログラムは、動いたまま何も書かない
      spawn: () => ({
        async *[Symbol.asyncIterator]() {
          await new Promise(() => {})
        },
        result: new Promise(() => {}),
      }),
    },
  }
  const fire = async (event: string, e: object) => {
    await hooks.get(event)?.($, e, async () => ({}))
    // 訊き直しは待たずに始まるので、済むまで譲る
    await new Promise(done => setTimeout(done, 0))
  }
  await fire("session.start", { isInteractive })
  return {
    asked,
    fire,
    shown: () => values.get("openShown") === true,
    words: () => values.get("openWords"),
    // Claude Code の /clear と同じに、値を消し、会話の id を替えてから知らせる
    clear: async () => {
      values.clear()
      session = "S2"
      await fire("classic.SessionStart", { source: "clear" })
    },
  }
}

test("会話のクリアのあと、次のターンを待たずに訊き直し、鳥を出す", async () => {
  const chat = await conversation(false)
  expect(chat.shown()).toBe(true)
  await chat.clear()
  expect(chat.asked).toEqual(["--session=S1", "--session=S2"])
  expect(chat.shown()).toBe(true)
  expect(chat.words()).toEqual(SAID)
})

test("会話のクリアのほかの始まりの知らせでは、重ねて訊かない", async () => {
  const chat = await conversation(false)
  for (const source of ["startup", "resume", "compact", "fork"]) await chat.fire("classic.SessionStart", { source })
  expect(chat.asked).toEqual(["--session=S1"])
})

test("端末の会話では、クリアのあとも訊かない", async () => {
  const chat = await conversation(true)
  await chat.clear()
  expect(chat.asked).toEqual([])
  expect(chat.shown()).toBe(false)
})

test("起こす知らせを受けるプログラムが続かない訳を、AI に伝わるまで話しかけのフックの入力に足す", async () => {
  const hooks = new Map<string, Heard>()
  register((event, ...rest) => {
    hooks.set(event, rest.at(-1) as Heard)
  })
  // 起動できず、間が上限まで延びたら、待ったままになる
  const $ = {
    values: new Map(),
    session: { id: async () => "S" },
    store: { get: async () => undefined, set: async () => undefined },
    clock: { sleep: (ms: number) => (ms < 60_000 ? Promise.resolve() : new Promise(() => {})) },
    process: {
      hookEnv: async () => ({}),
      run: async () => ({ exitCode: 1, stdout: "" }),
      spawn: () => {
        throw new Error("ENOENT")
      },
    },
  }
  await hooks.get("session.start")?.($, { isInteractive: false }, async () => ({}))
  await new Promise(done => setTimeout(done, 0))
  const talk = async (answer: object) => {
    let given: object = {}
    await hooks.get("classic.UserPromptSubmit")?.($, { session_id: "S" }, async e => {
      given = e
      return answer
    })
    return given
  }
  const failed = { session_id: "S", matomezu_watch_failed: "ENOENT" }
  expect(await talk({})).toEqual(failed)
  expect(await talk({ additionalContext: ["it keeps stopping (ENOENT)."] })).toEqual(failed)
  expect(await talk({})).toEqual({ session_id: "S" })
})

for (const failure of ["clear", "submit", "none"]) {
  test(`clear and submit report failure for the original session: ${failure}`, async () => {
    const hooks = new Map<string, Heard>()
    register((event, ...rest) => {
      hooks.set(event, rest.at(-1) as Heard)
    })
    let session = "S1"
    const calls: string[][] = []
    const $ = {
      values: new Map(),
      session: { id: async () => session },
      process: {
        hookEnv: async () => ({}),
        run: async (argv: string[]) => {
          if (argv[2] === "refresh-failed") calls.push(argv)
          return {
            exitCode: 0,
            stdout: argv[2] === "refresh-due" ? JSON.stringify({ mode: "clear", text: "new" }) : "",
          }
        },
      },
      command: {
        run: async () => {
          if (failure === "clear") throw new Error("clear")
          session = "S2"
        },
      },
      prompt: {
        submit: async () => {
          if (failure === "submit") throw new Error("submit")
        },
      },
    }
    await hooks.get("turn.complete")?.($, {}, async () => ({}))
    await new Promise(done => setTimeout(done, 0))
    expect(calls).toEqual(failure === "none" ? [] : [["matomezu", "claude-code", "refresh-failed", "--session", "S1"]])
  })
}
