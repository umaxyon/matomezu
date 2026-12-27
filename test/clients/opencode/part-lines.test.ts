import { expect, jest, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  compactedTurn,
  type Matomezu,
  mcpServer,
  onCompaction,
  type Processes,
  RESTART_MAX,
  sendModel,
  sendOffscreen,
  startOffscreen,
  startWatch,
  talked,
} from "../../../clients/opencode/matomezu"
import { newSeen, onShown } from "../../../clients/opencode/offscreen"
import { newReplaced, onArrived } from "../../../clients/opencode/replaced"
import { fakeSession, recordingProcesses } from "./fakes"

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
    .replace(/--watch-failed=exit status \d+/, "--watch-failed=<why>")
    .replace(/--web \S+/, "--web .")

// 今の部品が呼ぶ行は、どれも表に載っている（表は消さずに足すので、載っていれば後の版の matomezu でも読めると Go のテストが見張る）
test("the lines the opencode plugin runs are in part-lines.txt", async () => {
  const lines: string[] = []
  const record = (args: string[]) => lines.push(lineOf(args))
  const p = recordingProcesses(record, record)
  const session = fakeSession(0)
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
  // 続かない watch の訳を添える行
  jest.useFakeTimers()
  try {
    const failing: Matomezu = { bin: "/x/parts-matomezu" }
    let end = () => {}
    const spawn: Processes["spawn"] = (m, args, ended) => {
      end = () => ended(() => "exit status 5")
      return p.spawn(m, args, ended)
    }
    const stop = startWatch(failing, { ...p, spawn })
    // 起きてすぐ終わるのを、間が上限に延びるまで繰り返す
    for (let wait = 1_000; wait < RESTART_MAX * 2; wait *= 2) {
      end()
      jest.advanceTimersByTime(Math.min(wait, RESTART_MAX))
    }
    onArrived(r, { tui: "T", sessionID: "ses_parts_failing", from: "ses_parts_2" })
    for (const id of ["ses_parts_failing", "ses_parts_3"])
      await talked(session, failing, say, { sessionID: id, prompt: { text: "hi" } }, p, r)
    stop()
  } finally {
    jest.useRealTimers()
  }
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
  expect(lines).toContain("opencode hook prompt --watch-failed=<why> --joined=split")
  expect(new Set(lines).size).toBeGreaterThanOrEqual(6)
  expect(lines.filter(line => !known.has(line))).toEqual([])
})
