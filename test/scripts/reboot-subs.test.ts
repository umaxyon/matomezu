import { expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  codexRoom,
  desktopRooms,
  lastSub,
  latestCliSessions,
  type RebootSub,
  resumeCommand,
  terminalRoom,
  waitForCodex,
} from "../../scripts/reboot-subs"
import { rebootResults } from "../../scripts/restart-subs"

const id = "12345678-1111-2222-3333-123456789abc"
const notice = JSON.stringify({
  type: "response_item",
  payload: { role: "developer", content: [{ text: "You joined matomezu. Workroom name: sub6_work\n" }] },
})

test("端末のサブと qa だけを選び、会話に引用された参加の知らせを無視する", () => {
  expect(["sub1_work", "qa1_haiku", "qa2_sonnet", "main_manager", ...desktopRooms].filter(terminalRoom)).toEqual([
    "sub1_work",
    "qa1_haiku",
    "qa2_sonnet",
  ])
  expect(codexRoom(notice.replace("developer", "user"))).toBeUndefined()
  expect(resumeCommand(id)).toBe(`matomezu run codex resume ${id}`)
  expect(() => resumeCommand("id;exit")).toThrow()
})

test("同じ作業フォルダの最新 CLI を選び、古い Claude の記録で起動しない", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "reboot-"))
  try {
    const file = join(cwd, "cli.jsonl")
    const meta = (source: unknown, path: string) =>
      JSON.stringify({ type: "session_meta", payload: { id, source, cwd: path } })
    writeFileSync(file, `${meta("cli", cwd)}\n${notice}`)
    writeFileSync(join(cwd, "agent.jsonl"), meta({ subagent: {} }, cwd))
    writeFileSync(join(cwd, "other.jsonl"), meta("cli", "other"))
    writeFileSync(join(cwd, "partial.jsonl"), "{")
    const sessions = await latestCliSessions(cwd, new Set([cwd]), [])
    expect(sessions.size).toBe(1)
    expect(sessions.get(cwd)?.file).toBe(file)
    expect(lastSub(cwd, { file: "old", time: 1 }, sessions.get(cwd))).toEqual({
      cwd,
      room: "sub6_work",
      program: "codex",
      id,
    })
  } finally {
    rmSync(cwd, { recursive: true })
  }
})

const locked = "This conversation is open in\nanother app\nPress r to retry"
const skipWait = async () => {}
test("Codex の拒否が続いた時だけ r を送り、入力待ちを確認したら終える", async () => {
  const frames = [locked, locked, locked, "› ready", "› ready"]
  let retries = 0
  await waitForCodex(
    async () => frames.shift() ?? "",
    async () => {
      retries++
    },
    skipWait,
  )
  expect(retries).toBe(1)
})
test("Codex の拒否が続けば理由を出して止める", async () => {
  let retries = 0
  await expect(
    waitForCodex(
      async () => locked,
      async () => {
        retries++
      },
      skipWait,
    ),
  ).rejects.toThrow("別のアプリ")
  expect(retries).toBe(4)
})
test("一部の失敗を残して他を続け、名前の重複・候補が複数・該当なしで二重起動しない", async () => {
  const a: RebootSub = { cwd: "a", room: "sub1_work", program: "claude", model: "model" }
  const b: RebootSub = { cwd: "b", room: "sub6_work", program: "codex", id }
  const all = await rebootResults([a, b], [], async sub => {
    if (sub === a) throw new Error("失敗\n理由")
    return "再開"
  })
  expect(all.map(r => r.ok)).toEqual([false, true])
  expect(all[0]?.line).not.toContain("\n")
  const calls: string[] = []
  const selected = await rebootResults([a, a, b], ["sub6_work", "sub6_work", "sub1_work", "sub2_work"], async sub => {
    calls.push(sub.room)
    return "再開"
  })
  expect(calls).toEqual(["sub6_work"])
  expect(selected.map(r => r.ok)).toEqual([false, false, true])
})
