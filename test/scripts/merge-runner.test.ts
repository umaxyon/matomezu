import { afterEach, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { commonDir, git } from "../../scripts/git-main"
import type { Addressee } from "../../scripts/integration"
import { placedText } from "../../scripts/merge-request"
import { beatWatch, parseAck, watchStopped } from "../../scripts/merge-results"
import { drain, runOne } from "../../scripts/merge-runner"
import {
  ackResults,
  markStarted,
  place,
  type Queued,
  queued,
  type Result,
  requestsDir,
  results,
  writeResult,
} from "../../scripts/request-store"

// 片付け役のロックは flock で取る（macOS と Windows には無い）
const noFlock = !Bun.which("flock")

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "merge-runner-"))
  dirs.push(d)
  return d
}

const addressee: Addressee = { ticket: "M-0001", workroom: "sub1_work", branch: "feat/x" }
let n = 0
const req = (over: Partial<Queued> = {}): Queued => {
  n++
  return {
    id: `${1000 + n}-${String(n).padStart(8, "0")}`,
    branch: "feat/x",
    sha: String(n).repeat(40).slice(0, 40),
    worktree: "/w/x",
    at: new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString(),
    addressee,
    ...over,
  }
}

// a が b の祖先と見る組
const ancestors =
  (...pairs: [string, string][]) =>
  (a: string, b: string) =>
    pairs.some(([x, y]) => x === a && y === b)

test("頼みは時刻の順に並び、前に並ぶ数を返す。q- で始まらないファイルは頼みと読まない", () => {
  const common = tmp()
  const a = req({ branch: "feat/a", addressee: { ...addressee, branch: "feat/a" } })
  const b = req({ branch: "feat/b", addressee: { ...addressee, branch: "feat/b" } })
  expect(place(common, a, ancestors())).toEqual({ kind: "queued", ahead: 0 })
  expect(place(common, b, ancestors())).toEqual({ kind: "queued", ahead: 1 })
  writeFileSync(join(requestsDir(common), "123.json"), "{}")
  expect(queued(common).map(r => r.id)).toEqual([a.id, b.id])
})

test("同じ sha は 1 つにまとめ、まだ入れ始めていない同じ頼みの古い sha は子孫の sha に置き換える", () => {
  const common = tmp()
  const first = req({ branch: "feat/z", addressee: { ...addressee, branch: "feat/z" } })
  const old = req()
  place(common, first, ancestors())
  place(common, old, ancestors())
  expect(place(common, req({ sha: old.sha }), ancestors())).toEqual({ kind: "same", ahead: 1 })
  const next = req()
  expect(place(common, next, ancestors([old.sha, next.sha]))).toEqual({ kind: "replaced", ahead: 1, old: old.sha })
  expect(queued(common).map(r => [r.id, r.sha])).toEqual([
    [first.id, first.sha],
    [old.id, next.sha],
  ])
})

test("落ちたテストの直しは、入れ始めた頼みの次に並び、前に並ぶ数もその並びで数える", () => {
  const common = tmp()
  const of = (ticket: string) => req({ branch: ticket, addressee: { ...addressee, ticket, branch: ticket } })
  const isFix = (r: Queued) => r.addressee.ticket === "M-0009"
  const [started, b, c, fix1, fix2] = [of("M-0001"), of("M-0002"), of("M-0003"), of("M-0009"), of("M-0009")]
  place(common, started, ancestors(), isFix)
  markStarted(common, started)
  place(common, b, ancestors(), isFix)
  place(common, c, ancestors(), isFix)
  expect(place(common, fix1, ancestors(), isFix)).toEqual({ kind: "queued", ahead: 1 })
  expect(place(common, fix2, ancestors(), isFix)).toEqual({ kind: "queued", ahead: 2 })
  expect(queued(common, isFix).map(r => r.id)).toEqual([started, fix1, fix2, b, c].map(r => r.id))
})

test("置き換えないのは、入れ始めた・子孫でない・チケットか done か宛先が違う頼み", () => {
  const cases: [string, (old: Queued) => Queued, boolean][] = [
    ["入れ始めた", old => old, true],
    ["子孫でない", old => old, false],
    ["チケットが違う", old => req({ addressee: { ...old.addressee, ticket: "M-0002" } }), false],
    ["done が違う", old => req({ addressee: { ...old.addressee, done: true } }), false],
    ["宛先が違う", old => req({ addressee: { ...old.addressee, workroom: "sub2_work" } }), false],
  ]
  for (const [why, make, started] of cases) {
    const common = tmp()
    const old = req()
    place(common, old, ancestors())
    if (started) markStarted(common, old)
    const made = make(old)
    const next = why === "入れ始めた" || why === "子孫でない" ? req() : made
    const isAnc = why === "子孫でない" ? ancestors() : ancestors([old.sha, next.sha])
    expect(place(common, next, isAnc).kind, why).toBe("queued")
    expect(queued(common).length, why).toBe(2)
  }
})

test.skipIf(noFlock)(
  "片付け役は古い順に 1 件ずつ入れ、結果に宛先と送る文を書き、頼みを消す。git は渡した worktree の物で、頼んだ worktree は使わない",
  async () => {
    const main = tmp()
    execFileSync("git", ["init", "-q", "-b", "main", main])
    const common = commonDir(main)
    const a = req({ worktree: "/gone/a", addressee: { ...addressee, host: "mac", done: true } })
    const b = req({ branch: "feat/b", addressee: { ...addressee, branch: "feat/b", ticket: "none" } })
    place(common, a, ancestors())
    place(common, b, ancestors())
    const seen: [string, string][] = []
    await drain(main, main, async (dir, _main, _branch, sha) => {
      seen.push([dir, sha])
      return sha === a.sha
        ? { kind: "integrated", lines: ["入った"] }
        : { kind: "failed", lines: ["落ちた", "次: 直す"] }
    })
    expect(seen).toEqual([
      [main, a.sha],
      [main, b.sha],
    ])
    expect(queued(common)).toEqual([])
    const got = results(common) as Result[]
    expect(got.map(r => [r.id, r.kind, r.to, r.host, r.done])).toEqual([
      [a.id, "integrated", "sub1_work", "mac", true],
      [b.id, "failed", "sub1_work", undefined, undefined],
    ])
    expect(got[0]?.text).toBe(`取り込みの頼み（M-0001 done、feat/x ${a.sha.slice(0, 8)}）の結果:\n入った`)
  },
)

test("入れる途中で止まった頼みは入れ直さず、integration に入っていれば integrated、無ければ interrupted。例外は error の結果にして頼みを消す", async () => {
  const main = tmp()
  execFileSync("git", ["init", "-q", "-b", "main", main])
  git(main, "config", "user.name", "t")
  git(main, "config", "user.email", "t@example.com")
  git(main, "commit", "-q", "--allow-empty", "-m", "a")
  const inSha = git(main, "rev-parse", "HEAD")
  git(main, "branch", "integration")
  const common = commonDir(main)
  const never = async () => {
    throw new Error("入れ直した")
  }
  const landed = markStarted(common, req({ sha: inSha }))
  expect((await runOne(main, main, landed, never)).kind).toBe("integrated")
  const cut = markStarted(common, req())
  expect((await runOne(main, main, cut, never)).kind).toBe("interrupted")
  const broken = req()
  place(common, broken, ancestors())
  const r = await runOne(main, main, broken, never)
  expect(r.kind).toBe("error")
  expect(r.text).toContain("入れ直した")
  expect(queued(common)).toEqual([])
  expect(readdirSync(join(common, "merge-queue", "results")).length).toBe(3)
})

test("結果は送り終えたと知らされた物だけ消え、見張りの印が古ければ止まっていると見る", () => {
  const common = tmp()
  const r = { id: "1-a", at: "2026-01-01T00:00:00Z", branch: "b", sha: "s", to: "w", ticket: "none" }
  writeResult(common, { ...r, kind: "integrated", text: "t" })
  writeResult(common, { ...r, id: "2-b", kind: "failed", text: "t" })
  ackResults(common, ["1-a"])
  expect(results(common).map(x => x.id)).toEqual(["2-b"])
  expect(watchStopped(common, new Date())).toBe("無い")
  const at = new Date("2026-01-01T00:00:00Z")
  beatWatch(common, at)
  expect(watchStopped(common, new Date(at.getTime() + 60_000))).toBeUndefined()
  expect(watchStopped(common, new Date(at.getTime() + 3 * 60_000))).toBe(at.toISOString())
  expect(existsSync(join(common, "merge-queue", "results-watch"))).toBe(true)
})

test("見張りの引数は無しか --ack と id", () => {
  expect(parseAck([])).toEqual([])
  expect(parseAck(["--ack", "1-a", "2-b"])).toEqual(["1-a", "2-b"])
  expect(typeof parseAck(["--ack"])).toBe("string")
  expect(typeof parseAck(["x"])).toBe("string")
})

test("並べたときの文は、並べた・まとめた・置き換えたと前の数を言い、待たずに進んでよいと添える", () => {
  expect(placedText({ kind: "queued", ahead: 0 }, "abcdef12")).toStartWith("並べた: abcdef12（すぐ入れる）\n")
  expect(placedText({ kind: "same", ahead: 2 }, "abcdef12")).toStartWith("abcdef12 はもう並んでいる（前に 2 件）")
  expect(placedText({ kind: "replaced", ahead: 1, old: "f".repeat(40) }, "abcdef12")).toStartWith(
    "並んでいた ffffffff を abcdef12 に置き換えた（前に 1 件）",
  )
  expect(placedText({ kind: "queued", ahead: 0 }, "x")).toContain("待たずに次の作業へ進んでよい")
})
