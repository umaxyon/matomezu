import { expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  clearSteps,
  continuePrompt,
  launchArgs,
  launchCommand,
  launchedEnv,
  launchedThroughRelay,
  launchedWith,
  manualSteps,
  NG_MARK,
  needsRelaunch,
  parseEnv,
  parseTarget,
  preparePrompt,
  READY_MARK,
  readiness,
  rejoinPrompt,
  resultLine,
} from "../../scripts/restart-subs"
import {
  CARRIED,
  carriedWorkroomSince,
  joinedSince,
  lastAssistantText,
  lastModel,
  projectDir,
  toldJoinedSince,
  turnEndedSince,
  workroomOf,
} from "../../scripts/sessions"

test("サブの名前とモデルを読む", () => {
  expect(parseTarget("sub4")).toEqual({ workroom: "sub4_work" })
  expect(parseTarget("sub4_work")).toEqual({ workroom: "sub4_work" })
  expect(parseTarget("sub6:claude-fable-5-2")).toEqual({ workroom: "sub6_work", model: "claude-fable-5-2" })
  expect(parseTarget("main_manager")).toEqual({ workroom: "main_manager" })
})

test("会話の記録のフォルダは英数字以外を - にする", () => {
  // 区切りは動く OS のもの（Windows の Claude Code も Windows の区切りで置く）
  expect(projectDir("/home/u/matomezu/平行作業用", "/h")).toBe(join("/h/.claude/projects/-home-u-matomezu------"))
})

const line = (o: unknown) => JSON.stringify(o)
const assistant = (at: string, text: string, model = "claude-opus-5-5") =>
  line({ type: "assistant", timestamp: at, message: { model, content: [{ type: "text", text }] } })

test("最後のモデルと、時点より後の最後の返事", () => {
  const jsonl = [
    assistant("2026-11-19T00:00:00Z", "前", "claude-fable-5-2"),
    line({ type: "user", timestamp: "2026-11-19T00:01:00Z", message: { content: "準備して" } }),
    assistant("2026-11-19T00:02:00Z", `書いた\n${READY_MARK}`),
    line({
      type: "assistant",
      timestamp: "2026-11-19T00:03:00Z",
      message: { model: "<synthetic>", content: [{ type: "tool_use" }] },
    }),
    "壊れた行",
  ].join("\n")
  expect(lastModel(jsonl)).toBe("claude-opus-5-5")
  expect(lastAssistantText(jsonl, Date.parse("2026-11-19T00:01:00Z"))).toBe(`書いた\n${READY_MARK}`)
  expect(lastAssistantText(jsonl, Date.parse("2026-11-19T00:02:00Z"))).toBeUndefined()
})

test.each([
  [`済み\n${READY_MARK}`, "ready"],
  [`${NG_MARK}: 作業の途中`, "not-ready"],
  [`${READY_MARK}\nほかの事`, "not-ready"],
  [undefined, "no-answer"],
] as const)("準備の返事 %p は %p", (text, want) => {
  expect(readiness(text)).toBe(want)
})

test("join の頼みは、前もって承認した合言葉をそのまま使わせる", () => {
  expect(rejoinPrompt("sub4_work", "1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed")).toBe(
    "join してノートから続けて（ワークルーム sub4_work、link は 1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed をそのまま使う）",
  )
})

test("join が参加者 id を返したかは、時点より後の join の答えで見る", () => {
  const call = (at: string, id: string) =>
    JSON.stringify({
      type: "assistant",
      timestamp: at,
      message: { content: [{ type: "tool_use", id, name: "mcp__plugin_matomezu_matomezu__join", input: {} }] },
    })
  const result = (at: string, id: string, text: string) =>
    JSON.stringify({
      type: "user",
      timestamp: at,
      message: { content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text }] }] },
    })
  const since = Date.parse("2026-11-21T10:00:00Z")
  const old = [call("2026-11-21T09:00:00Z", "a"), result("2026-11-21T09:00:01Z", "a", '{"participant":"p1"}')]
  expect(joinedSince(old.join("\n"), since)).toBe(false)
  const requested = [call("2026-11-21T10:00:05Z", "b"), result("2026-11-21T10:00:06Z", "b", '{"requested":"r1"}')]
  expect(joinedSince([...old, ...requested].join("\n"), since)).toBe(false)
  const joined = [call("2026-11-21T10:00:05Z", "c"), result("2026-11-21T10:00:06Z", "c", '{"participant":"p2"}')]
  expect(joinedSince([...old, ...joined].join("\n"), since)).toBe(true)
})

test("参加しているワークルームは、フックが足した知らせの最後の物、無ければ参加者 id を返した最後の join で読む。ツールの答えの中の同じ文は読まない", () => {
  const told = (text: string) =>
    JSON.stringify({
      type: "attachment",
      attachment: { type: "hook_additional_context", content: [`${text}\nThe user lets you exchange messages`] },
    })
  const call = (id: string, workroom: string) =>
    JSON.stringify({
      type: "assistant",
      message: {
        content: [{ type: "tool_use", id, name: "mcp__plugin_matomezu_matomezu__join", input: { workroom } }],
      },
    })
  const result = (id: string, text: string) =>
    JSON.stringify({
      type: "user",
      message: { content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text }] }] },
    })
  expect(workroomOf([call("a", "sub1_work"), result("a", '{"requested":"r1"}')].join("\n"))).toBeUndefined()
  expect(workroomOf([call("a", "sub1_work"), result("a", '{"participant":"p1"}')].join("\n"))).toBe("sub1_work")
  expect(
    workroomOf(
      [
        told("You joined matomezu. Workroom name: sub2_work"),
        call("a", "sub1_work"),
        result("a", '{"participant":"p1"}'),
      ].join("\n"),
    ),
  ).toBe("sub2_work")
  expect(
    workroomOf(
      [
        told("You joined matomezu. Workroom name: sub2_work"),
        told("matomezu に参加しました。ワークルーム名: sub3_work"),
      ].join("\n"),
    ),
  ).toBe("sub3_work")
  expect(
    workroomOf(
      [
        told("You joined matomezu. Workroom name: sub2_work"),
        result("x", "Joined matomezu. Workroom name: sub9_work"),
      ].join("\n"),
    ),
  ).toBe("sub2_work")
})

test("起動した claude の cmdline が、送った引数だけを受けたかを見る", () => {
  const args = launchArgs("claude-opus-5-5")
  expect(args).toEqual(["--model", "claude-opus-5-5"])
  expect(launchedWith("claude\0--model\0claude-opus-5-5\0", args)).toBe(true)
  expect(launchedWith("claude\0--model\0claude-opus-5-535\0", args)).toBe(false)
  expect(launchedWith("claude\0--model\0claude-opus-5-5\x0035\0", args)).toBe(false)
})

test("フックが参加を伝えたかは、since より後に足した知らせだけで見る", () => {
  const told = (at: string, text: string) =>
    JSON.stringify({
      type: "attachment",
      timestamp: at,
      attachment: { type: "hook_additional_context", content: [`${text}\nThe user lets you exchange messages`] },
    })
  const since = Date.parse("2026-11-25T14:00:00Z")
  const old = told("2026-11-25T13:00:00Z", "You joined matomezu. Workroom name: sub4_work")
  expect(toldJoinedSince(old, since)).toBe(false)
  const other = told("2026-11-25T14:00:05Z", "matomezu: some other notice")
  expect(toldJoinedSince([old, other].join("\n"), since)).toBe(false)
  const now = told("2026-11-25T14:00:06Z", "You joined matomezu. Workroom name: sub4_work")
  expect(toldJoinedSince([old, other, now].join("\n"), since)).toBe(true)
})

test("結果はサブごとに 1 行にまとめ、止めたサブは理由のはじめの行だけ", () => {
  const results: PromiseSettledResult<unknown>[] = [
    { status: "fulfilled", value: undefined },
    { status: "rejected", reason: new Error("起動した claude の引数が違う\n端末の末尾") },
  ]
  expect(resultLine(["sub5_work", "sub3_work"], results, "参加した")).toBe(
    "結果: sub5_work 参加した / sub3_work 止めた: 起動した claude の引数が違う",
  )
})

test("--env は起動の文の前に付け、起動した claude の環境変数にそのとおりあるかを確かめる", () => {
  const env = [parseEnv("CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1")]
  expect(launchCommand(["--model", "claude-opus-5-5"], env)).toBe(
    "CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1 scripts/claude-relay.sh --model claude-opus-5-5",
  )
  expect(launchCommand(["--model", "m"], [])).toBe("scripts/claude-relay.sh --model m")
  expect(launchedEnv("PATH=/bin\0CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1\0", env)).toBe(true)
  expect(launchedEnv("PATH=/bin\0CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=10\0", env)).toBe(false)
  expect(() => parseEnv("x=1")).toThrow()
  expect(() => parseEnv("A=a b")).toThrow()
  expect(() => parseEnv("A=$(rm)")).toThrow()
})

test("--no-relay は claude を直に起動し、起動した claude に中継の ANTHROPIC_BASE_URL が無いかを確かめる", () => {
  expect(launchCommand(["--model", "m"], [parseEnv("CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1")], false)).toBe(
    "CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1 claude --model m",
  )
  expect(launchedThroughRelay("PATH=/bin\0ANTHROPIC_BASE_URL=http://127.0.0.1:18951/x\0")).toBe(true)
  expect(launchedThroughRelay("PATH=/bin\0")).toBe(false)
})

test("clear で出直すのが既定で、プロセスの中身を替える物があるときだけ起動し直す", () => {
  const base = { env: [] as [string, string][], relay: true, relaunchFlag: false }
  expect(needsRelaunch({ workroom: "sub4_work" }, base)).toBe(false)
  expect(needsRelaunch({ workroom: "sub4_work" }, { ...base, relaunchFlag: true })).toBe(true)
  expect(needsRelaunch({ workroom: "sub4_work" }, { ...base, env: [["A", "1"]] })).toBe(true)
  expect(needsRelaunch({ workroom: "sub4_work" }, { ...base, relay: false })).toBe(true)
  expect(needsRelaunch({ workroom: "sub4_work", model: "claude-fable-5-2" }, base)).toBe(true)
})

test("出直しの準備の頼みは型で言い分け、clear のあとの頼みは join させない", () => {
  expect(preparePrompt("sub4_work", false)).not.toBe(preparePrompt("sub4_work", true))
  for (const relaunch of [false, true])
    expect(preparePrompt("sub4_work", relaunch).split("\n").at(-1)).toContain(READY_MARK)
  expect(continuePrompt()).toContain("join しない")
  expect(continuePrompt()).not.toContain("link")
})

test("clear のあとにフックが伝えたワークルームは、since より後の、前の会話から移した知らせだけで読む", () => {
  const told = (at: string, text: string) =>
    JSON.stringify({
      type: "attachment",
      timestamp: at,
      attachment: { type: "hook_additional_context", content: [text] },
    })
  const since = Date.parse("2026-11-25T14:00:00Z")
  const old = told("2026-11-25T13:00:00Z", "You joined matomezu. Workroom name: sub4_work")
  expect(carriedWorkroomSince(old, since)).toBeUndefined()
  // 新しく join した知らせは読まない
  const joined = told("2026-11-25T14:00:03Z", "You joined matomezu. Workroom name: sub4_work")
  expect(carriedWorkroomSince([old, joined].join("\n"), since)).toBeUndefined()
  const carried = told(
    "2026-11-25T14:00:06Z",
    `${CARRIED}, and matomezu kept you as its participant (nothing to join again):\nYou joined matomezu. Workroom name: sub4_work`,
  )
  expect(carriedWorkroomSince([old, joined, carried].join("\n"), since)).toBe("sub4_work")
})

test("頼んだ後のターンが終わったかは、会話の記録の最後がターンの終わりの記録かで見る（バックグラウンドの作業の知らせで始まったターンは、終わるまで待つ）", () => {
  const ended = (at: string) => line({ type: "system", subtype: "turn_duration", timestamp: at })
  const asked = Date.parse("2026-12-13T00:00:00Z")
  const answered = [
    line({ type: "user", timestamp: "2026-12-13T00:00:01Z", message: { content: "準備して" } }),
    assistant("2026-12-13T00:00:02Z", READY_MARK),
    line({ type: "system", subtype: "stop_hook_summary", timestamp: "2026-12-13T00:00:03Z" }),
  ]
  // 返事は出たが、stop のフックのあとの終わりの記録がまだ
  expect(turnEndedSince(answered.join("\n"), asked)).toBe(false)
  const done = [
    ...answered,
    ended("2026-12-13T00:00:04Z"),
    line({ type: "attachment", timestamp: "2026-12-13T00:00:05Z" }),
  ]
  expect(turnEndedSince(done.join("\n"), asked)).toBe(true)
  // 頼む前に終わったターンは数えない
  expect(turnEndedSince(ended("2026-12-12T23:59:59Z"), asked)).toBe(false)
  // 終わったあとに、バックグラウンドの shell の知らせで次のターンが始まった
  const woken = [...done, line({ type: "user", timestamp: "2026-12-13T00:00:06Z", message: { content: "知らせ" } })]
  expect(turnEndedSince(woken.join("\n"), asked)).toBe(false)
  expect(turnEndedSince([...woken, ended("2026-12-13T00:00:07Z")].join("\n"), asked)).toBe(true)
})

// 画面のテスト用の DOM が fetch を差し替えるので、開発スクリプトと同じ環境で動かす
test("再参加の承認は server.json の URL の末尾の / があっても /api/dev/rejoin-pass へ送り、常駐が無ければ断る", async () => {
  const home = mkdtempSync(join(tmpdir(), "restart-rejoin-"))
  try {
    const check = Bun.spawn(
      [
        process.execPath,
        "-e",
        `
      import { passRejoin } from "./scripts/restart-subs"
      import { writeFileSync } from "node:fs"
      import assert from "node:assert/strict"
      const home = process.env.MATOMEZU_HOME
      await assert.rejects(() => passRejoin(process.cwd(), "sub4_work", "link-1"), /開発の常駐が立っていない/)
      let got
      const server = Bun.serve({
        hostname: "127.0.0.1", port: 0,
        async fetch(req) {
          got = {
            path: new URL(req.url).pathname,
            method: req.method,
            auth: req.headers.get("Authorization"),
            body: await req.json(),
          }
          return new Response(null, { status: 204 })
        },
      })
      try {
        writeFileSync(home + "/server.json", JSON.stringify({
          pid: process.pid,
          token: "tok",
          url: server.url.href,
        }))
        await passRejoin(process.cwd(), "sub4_work", "link-1")
        assert.deepEqual(got, {
          path: "/api/dev/rejoin-pass",
          method: "POST",
          auth: "Bearer tok",
          body: { workroom: "sub4_work", link: "link-1" },
        })
      } finally {
        server.stop(true)
      }
    `,
      ],
      { env: { ...process.env, MATOMEZU_HOME: home }, stderr: "inherit" },
    )
    expect(await check.exited).toBe(0)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test("clear で出直す型で止めたときは、残りを端末へ手で送るコマンドを、送る物と同じ並びで出す（引用符は閉じて開き直す）", () => {
  expect(clearSteps()).toEqual([
    "/clear",
    "/reload-plugins",
    "/mcp reconnect plugin:matomezu:matomezu",
    continuePrompt(),
  ])
  const text = manualSteps("term_1", ["/reload-plugins", "it's"], "orca-ide")
  expect(text.split("\n").slice(1)).toEqual([
    "  orca-ide terminal send --terminal term_1 --text '/reload-plugins' --enter",
    "  orca-ide terminal send --terminal term_1 --text 'it'\\''s' --enter",
  ])
})
