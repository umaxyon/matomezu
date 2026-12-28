import { expect, test } from "bun:test"
import { join } from "node:path"
import { uncertain } from "../../eval/follow/bare/clock"
import { matchesFlow } from "../../eval/follow/bare/handoff"
import { localConfig, localEvents } from "../../eval/follow/bare/opencode"
import { score } from "../../eval/follow/bare/score"

test("初稿と修正後を区別し、逆向きの線、文字切れ、重なりを通さない", () => {
  const shapes = ["受付", "検査", "発送"].map((text, i) => ({ id: String(i), props: { text } }))
  const arrows = [0, 1].map(i => ({ id: `line${i}`, from: String(i), to: String(i + 1), props: { endHead: "arrow" } }))
  const read = { page: { type: "@matomezu/drawing:drawing", items: [...shapes, ...arrows] } }
  expect(matchesFlow(read, "検査")).toBe(true)
  expect(matchesFlow(read, "検品")).toBe(false)
  shapes[1]!.props.text = "検品"
  expect(matchesFlow(read, "検品")).toBe(true)
  expect(matchesFlow({ ...read, truncated: [{}] }, "検品")).toBe(false)
  expect(matchesFlow({ ...read, overlaps: [{}] }, "検品")).toBe(false)
  arrows[1]!.from = "2"
  arrows[1]!.to = "1"
  expect(matchesFlow(read, "検品")).toBe(false)
})

test("opencode は専用常駐と手元のモデルだけを使い、作業机の再指定を実際の応答で判定", () => {
  const config = localConfig("/trial/bin")
  expect(config.enabled_providers).toEqual(["ollama"])
  expect(config.mcp.matomezu.command[0]).toBe(join("/trial/bin", "matomezu"))
  expect(config.permission["*"]).toBe("deny")
  const row = (id: string, folder: string, output: string, start: number) => ({
    type: "tool_use",
    part: {
      id,
      tool: "matomezu_read_folder",
      state: {
        input: { folder },
        status: "completed",
        output,
        time: { start, end: start + 1 },
      },
    },
  })
  const bad = row("a", "my-desk", "no such folder", 1)
  const good = row("b", "my-workdesk", '{"kind":"workdesk","id":"my-workdesk","lineup":[]}', 3)
  expect(score("probe", localEvents([bad, good])).outcome).toBe("recovered")
  expect(score("probe", localEvents([good])).outcome).toBe("failed")
  expect(uncertain([{ from: 2, to: 3, correction: 1 }], localEvents([bad, good]), [])).toBe(true)
})
