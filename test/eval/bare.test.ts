// まっさらな環境で見る道具の、会話の記録の読み方
import { expect, test } from "bun:test"
import { leaks, roomOf, testRuns, tokensOf } from "../../eval/follow/bare/records"

const row = (o: object) => JSON.stringify(o)

test("回のフォルダの外の指示とコネクタを漏れとして拾う", () => {
  const files = [{ path: "/home/someone/.claude/CLAUDE.md" }, { path: "/var/tmp/trial/a/work/CLAUDE.md" }]
  const jsonl = [
    row({ attachment: { type: "instructions", files } }),
    row({
      attachment: { type: "mcp_instructions_delta", addedNames: ["claude.ai Notion", "plugin:matomezu:matomezu"] },
    }),
  ].join("\n")
  expect(leaks(jsonl, "/var/tmp/trial/a")).toEqual([
    "指示 /home/someone/.claude/CLAUDE.md",
    "コネクタ claude.ai Notion",
  ])
})

test("ワークルーム名は、参加の知らせから読む", () => {
  expect(roomOf(row({ content: "You joined matomezu. Workroom name: dev_a\nThe user lets you" }))).toBe("dev_a")
  expect(roomOf(row({ content: "matomezu に join して" }))).toBeUndefined()
})

test("同じ返事が何行に分かれても、使用量は 1 回だけ数える", () => {
  const usage = { input_tokens: 2, cache_creation_input_tokens: 10, cache_read_input_tokens: 100, output_tokens: 5 }
  const said = row({ type: "assistant", message: { id: "m1", usage } })
  expect(tokensOf([`${said}\n${said}`])).toEqual({ input: 2, cacheWrite: 10, cacheRead: 100, output: 5 })
})

test("Codex の使用量は、最後の合計からキャッシュの分を分ける", () => {
  const count = (input: number) =>
    row({
      type: "event_msg",
      payload: {
        type: "token_count",
        info: { total_token_usage: { input_tokens: input, cached_input_tokens: 60, output_tokens: 7 } },
      },
    })
  expect(tokensOf([`${count(80)}\n${count(100)}`])).toEqual({ input: 40, cacheWrite: 0, cacheRead: 60, output: 7 })
})

test("テストを流したコマンドだけを拾う", () => {
  const calls = [
    { at: 1, tool: "Bash", input: '{"command":"python3 -m unittest"}' },
    { at: 2, tool: "perform", input: "unittest を流した" },
    { at: 3, tool: "Bash", input: '{"command":"git status"}' },
  ]
  expect(testRuns(calls).map(t => t.at)).toEqual([1])
})
