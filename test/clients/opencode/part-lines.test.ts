import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  compactedTurn,
  type Matomezu,
  mcpServer,
  onCompaction,
  type Processes,
  type SessionApi,
  sendModel,
  sendOffscreen,
  startOffscreen,
  startWatch,
  talked,
} from "../../../clients/opencode/matomezu"
import { newSeen, onShown } from "../../../clients/opencode/offscreen"
import { newReplaced, onArrived } from "../../../clients/opencode/replaced"

const repo = join(import.meta.dir, "..", "..", "..")

// 出した部品の行の表（cmd/matomezu/testdata/part-lines.txt。matomezu の後ろ）
const known = new Set(
  readFileSync(join(repo, "cmd", "matomezu", "testdata", "part-lines.txt"), "utf8")
    .split("\n")
    .map(line => line.trim())
    .filter(line => line !== "" && !line.startsWith("#")),
)

// lineOf は、部品が渡した引数を、表の書き方にする（実行のときに入れる値を <...> に。--web のフォルダは表では .）
const lineOf = (args: string[]) =>
  args
    .join(" ")
    .replace(/--host \d+/, "--host <pid>")
    .replace(/--host=\d+/, "--host=<pid>")
    .replace(/--replaces=\S+/, "--replaces=<id>")
    .replace(/--web \S+/, "--web .")

// 今の部品が呼ぶ行は、どれも表に載っている（表は消さずに足すので、載っていれば後の版の matomezu でも読めると Go のテストが見張る）
test("the lines the opencode plugin runs are in part-lines.txt", async () => {
  const lines: string[] = []
  const p: Processes = {
    run: async (_m, args) => {
      lines.push(lineOf(args))
      return { out: "" }
    },
    spawn: (_m, args) => {
      lines.push(lineOf(args))
      return { exitCode: null, signalCode: null, kill() {} }
    },
  }
  const session = {
    hook: async () => {},
    get: async () => ({ tokens: { input: 0 } }),
    update: async () => {},
    instructions: { entry: { put: async () => {}, remove: async () => {} } },
  } as unknown as SessionApi
  const m: Matomezu = { bin: "/x/matomezu" }
  const say = async () => {}
  const r = newReplaced()
  onArrived(r, { tui: "T", sessionID: "ses_parts_new", from: "ses_parts_old" })
  await talked(session, m, say, { sessionID: "ses_parts_new", prompt: { text: "hi" } }, p, r)
  await talked(session, m, say, { sessionID: "ses_parts_1", prompt: { text: "hi" }, metadata: { matomezu: "wake" } }, p)
  await talked(session, m, say, { sessionID: "ses_parts_2", prompt: { text: "hi" } }, p)
  await sendModel(session, m, { sessionID: "ses_parts_2", model: { providerID: "p", id: "x" } }, p)
  onCompaction("ses_parts_2")
  const head = { id: "msg_parts_checkpoint", role: "user", metadata: { keepID: "msg_parts_kept" } }
  await compactedTurn(session, m, { sessionID: "ses_parts_2", messages: [head] }, p)
  startWatch({ bin: "/x/parts-matomezu" }, p)()
  const stopOffscreen = startOffscreen({ bin: "/x/parts-offscreen" }, p)
  const s = newSeen()
  onShown(s, "ses_parts_gone", 0)
  sendOffscreen(s, p, 60_000)
  stopOffscreen()
  await new Promise(resolve => setTimeout(resolve, 0)) // 出ていない会話を送るのは待たない
  // MCP は opencode が立て、Windows の入口に本体の場所を聞く行はシェルの 1 行に書く
  lines.push(lineOf(mcpServer(m).command.slice(1)), lineOf(mcpServer({ ...m, root: repo }).command.slice(1)))
  const source = readFileSync(join(repo, "clients", "opencode", "matomezu.ts"), "utf8")
  lines.push(...[...source.matchAll(/" (opencode executable)"/g)].map(found => found[1] ?? ""))
  expect(lines).toContain("opencode hook offscreen --host=<pid>")
  expect(lines).toContain("opencode hook compacted")
  expect(new Set(lines).size).toBeGreaterThanOrEqual(6)
  expect(lines.filter(line => !known.has(line))).toEqual([])
})
