// 描き方の指針を比べる道具の、差し込みのつなぎ方と、AI のプログラムの出力の読み方
import { expect, test } from "bun:test"
import { PROGRAMS } from "../../scripts/eval-drawing/programs"
import { applyInjections, DRAWING, productOnly } from "../../scripts/eval-drawing/strategy"

test("同じ所への差し込みはつなぎ、ページのタイプの既定は図面", () => {
  const got = applyInjections([
    { point: "page-type-guide", text: "a" },
    { point: "page-type-guide", text: "b" },
    { point: "page-type-index", text: "i1" },
    { point: "page-type-index", text: "i2" },
    { point: "page-type-guide", pageType: "@x:other", text: "c" },
    { point: "prompt-before", text: "p1" },
    { point: "prompt-before", text: "p2" },
    { point: "prompt-after", text: "q" },
  ])
  expect(got.guides).toEqual({ [DRAWING]: { guide: "a\n\nb", index: "i1 i2" }, "@x:other": { guide: "c" } })
  expect(got.before).toBe("p1\n\np2")
  expect(got.after).toBe("q")
})

test("製品から届く所だけの差し込みか", () => {
  expect(productOnly([{ point: "page-type-guide", text: "a" }])).toBe(true)
  expect(
    productOnly([
      { point: "page-type-index", text: "a" },
      { point: "prompt-after", text: "b" },
    ]),
  ).toBe(false)
  expect(productOnly([])).toBe(true)
})

const lines = (...xs: object[]) => xs.map(x => JSON.stringify(x)).join("\n")

test("Claude の stream-json から、呼んだツール・actions の ids・使用量を読む", () => {
  const usage = (PROGRAMS.claude as NonNullable<(typeof PROGRAMS)["claude"]>).read(
    lines(
      { type: "system", subtype: "init" },
      {
        type: "assistant",
        message: {
          content: [
            { type: "tool_use", name: "mcp__matomezu__actions", input: { ids: [DRAWING] } },
            { type: "text", text: "x" },
          ],
        },
      },
      { type: "assistant", message: { content: [{ type: "tool_use", name: "mcp__matomezu__perform", input: {} }] } },
      {
        type: "result",
        num_turns: 4,
        total_cost_usd: 0.01,
        result: "描きました",
        usage: { input_tokens: 10, cache_read_input_tokens: 5, cache_creation_input_tokens: 1, output_tokens: 7 },
      },
    ),
  )
  expect(usage.toolCalls).toEqual({ actions: 1, perform: 1 })
  expect(usage.actionsIds).toEqual([DRAWING])
  expect(usage).toMatchObject({ turns: 4, costUSD: 0.01, inputTokens: 16, outputTokens: 7 })
})

test("Codex の --json から読む。actions の arguments は物でも JSON の文字列でも", () => {
  const call = (args: unknown) => ({
    type: "item.completed",
    item: { type: "mcp_tool_call", server: "matomezu", tool: "actions", arguments: args },
  })
  const usage = (PROGRAMS.codex as NonNullable<(typeof PROGRAMS)["codex"]>).read(
    lines(
      { type: "item.started", item: { type: "mcp_tool_call", tool: "actions", arguments: { ids: ["no"] } } },
      call({ ids: [DRAWING] }),
      call(JSON.stringify({ ids: ["@x:y"] })),
      call(undefined),
      { type: "item.completed", item: { type: "agent_message", text: "描きました" } },
      { type: "turn.completed", usage: { input_tokens: 10, output_tokens: 3, reasoning_output_tokens: 2 } },
    ),
  )
  expect(usage.toolCalls).toEqual({ actions: 3 })
  expect(usage.actionsIds).toEqual([DRAWING, "@x:y"])
  expect(usage).toMatchObject({ turns: 1, inputTokens: 10, outputTokens: 5 })
})
