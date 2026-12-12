import { afterEach, expect, test } from "bun:test"
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { queuedRequests, type Request, requestsDir } from "../../scripts/merge-queue"
import { addresseeFor, goPackages, parseArgs, refusal, type Situation, withoutKnown } from "../../scripts/merge-request"

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const sha = "a".repeat(40)
const ready: Situation = {
  branch: "feat/x",
  changes: "",
  inIntegration: false,
  mainOnIntegration: true,
  sha,
  queued: [],
}
const req = (over: Partial<Request> = {}): Request => ({
  branch: "feat/y",
  sha: "b".repeat(40),
  worktree: "/w/y",
  pid: 1,
  at: "2026-01-01T00:00:00Z",
  ...over,
})

test("未コミット・main と integration 自身・integration に入った sha・main が integration の外・同じ sha の確かめ中は頼めない", () => {
  expect(refusal(ready)).toBeUndefined()
  expect(refusal({ ...ready, branch: undefined })).toBe("ブランチを checkout していない")
  expect(refusal({ ...ready, branch: "main" })).toBe("main 自身は頼めない")
  expect(refusal({ ...ready, branch: "integration" })).toBe("integration 自身は頼めない")
  expect(refusal({ ...ready, changes: " M a.ts" })).toBe("未コミットの変更がある:\n M a.ts")
  expect(refusal({ ...ready, inIntegration: true })).toBe("この sha は integration に入っている")
  expect(refusal({ ...ready, mainOnIntegration: false })).toStartWith("main が integration の祖先でない")
  expect(refusal({ ...ready, queued: [req({ sha, worktree: "/w/z" })] })).toBe("同じ sha を確かめている（/w/z）")
  expect(refusal({ ...ready, queued: [req()] })).toBeUndefined()
})

test("引数は --ticket・--workroom・--host か --sync だけで、--host には --workroom が要る", () => {
  expect(parseArgs(["--ticket", "M-0464"])).toEqual({ sync: false, ticket: "M-0464" })
  expect(parseArgs(["--sync"])).toEqual({ sync: true })
  expect(parseArgs(["--sync", "--ticket", "M-0464"])).toBe("--sync はほかの引数と一緒に使えない")
  expect(parseArgs(["--ticket", "M-0464", "--host", "mac"])).toBe("--host には --workroom も渡す")
  expect(parseArgs(["--push"])).toBe("知らない引数 --push")
  expect(parseArgs(["--ticket", "M-0464", "--done"])).toEqual({ sync: false, ticket: "M-0464", done: true })
  expect(parseArgs(["--sync", "--done"])).toBe("--sync はほかの引数と一緒に使えない")
})

test("宛先は、渡したワークルームか会話から割り出したワークルームで、食い違えば断る。ほかのホストは渡した物だけ", () => {
  const a = { sync: false, ticket: "M-0464" }
  expect(addresseeFor(a, "feat/x", "sub1_work")).toEqual({ ticket: "M-0464", workroom: "sub1_work", branch: "feat/x" })
  expect(addresseeFor({ ...a, workroom: "sub1_work" }, "feat/x", "sub1_work")).toEqual({
    ticket: "M-0464",
    workroom: "sub1_work",
    branch: "feat/x",
  })
  expect(addresseeFor({ ...a, workroom: "sub2_work" }, "feat/x", "sub1_work")).toBe(
    "--workroom sub2_work が、この会話のワークルーム sub1_work と違う",
  )
  expect(addresseeFor({ ...a, workroom: "mac_work", host: "mac" }, "feat/x", undefined)).toEqual({
    ticket: "M-0464",
    workroom: "mac_work",
    host: "mac",
    branch: "feat/x",
  })
  expect(addresseeFor(a, "feat/x", undefined)).toBe("ワークルームが分からない（--workroom で渡す）")
  expect(addresseeFor({ sync: false }, "feat/x", "sub1_work")).toStartWith("--ticket が無い")
  expect(addresseeFor({ sync: false, ticket: "464" }, "feat/x", "sub1_work")).toBe(
    "--ticket 464 は M-xxxx の形でも none でもない",
  )
  expect(addresseeFor({ ...a, done: true }, "feat/x", "sub1_work")).toEqual({
    ticket: "M-0464",
    workroom: "sub1_work",
    branch: "feat/x",
    done: true,
  })
  expect(addresseeFor({ sync: false, ticket: "none", done: true }, "feat/x", "sub1_work")).toBe(
    "--done は --ticket none と一緒に使えない",
  )
  expect(addresseeFor({ sync: false, ticket: "none" }, "feat/x", "sub1_work")).toEqual({
    ticket: "none",
    workroom: "sub1_work",
    branch: "feat/x",
  })
})

test("確かめでは、テスターが落としたと決めたテストの落ちを数えず、分けて返す", () => {
  const known = { step: "unit", where: "test/a.test.ts", title: "a" }
  const mine = { step: "unit", where: "test/b.test.ts", title: "b" }
  expect(withoutKnown([known, mine], [known])).toEqual({ counted: [mine], skipped: [known] })
  expect(withoutKnown([mine], [])).toEqual({ counted: [mine], skipped: [] })
})

test("Go は変わったファイルのうち今あるパッケージを流し、go.mod か go.sum が変われば全部", () => {
  const root = mkdtempSync(join(tmpdir(), "merge-request-"))
  dirs.push(root)
  for (const f of ["internal/server/a.go", "cmd/matomezu/main.go", "internal/gone/readme.md"]) {
    mkdirSync(join(root, dirname(f)), { recursive: true })
    writeFileSync(join(root, f), "")
  }
  const changed = ["internal/server/a.go", "internal/server/b_test.go", "cmd/matomezu/main.go", "web/x.ts"]
  expect(goPackages(root, changed)).toEqual(["./cmd/matomezu", "./internal/server"])
  // 消したパッケージ（Go のファイルが残っていない・フォルダごと無い）は流さない
  expect(goPackages(root, ["internal/gone/a.go", "internal/deleted/b.go"])).toEqual([])
  expect(goPackages(root, ["go.sum", "internal/a/a.go"])).toEqual(["./..."])
  expect(goPackages(root, ["docs/a.md"])).toEqual([])
})

test("確かめている印を読み、プロセスの無い印と読めない印は消す", () => {
  const common = mkdtempSync(join(tmpdir(), "merge-request-"))
  dirs.push(common)
  const dir = requestsDir(common)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "1.json"), JSON.stringify(req({ pid: 1 })))
  writeFileSync(join(dir, "2.json"), JSON.stringify(req({ pid: 2 })))
  writeFileSync(join(dir, "3.json"), "{")
  expect(queuedRequests(common, r => r.pid === 1).map(r => r.pid)).toEqual([1])
  expect(existsSync(join(dir, "2.json"))).toBe(false)
  expect(existsSync(join(dir, "3.json"))).toBe(false)
})

// ps -p … -o command= で確かめる。Windows（Git の ps）にはこの形が無い
test.skipIf(process.platform === "win32")(
  "既定の生死の確かめは、コマンドに merge-request.ts を含む生きたプロセスの印を残す（/proc の無い macOS でも）",
  async () => {
    const common = mkdtempSync(join(tmpdir(), "merge-request-"))
    dirs.push(common)
    const dir = requestsDir(common)
    mkdirSync(dir, { recursive: true })
    const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 10000)", "merge-request.ts"], {
      stdio: "ignore",
    })
    try {
      await new Promise(res => child.once("spawn", res))
      const pid = child.pid ?? 0
      writeFileSync(join(dir, `${pid}.json`), JSON.stringify(req({ pid })))
      expect(queuedRequests(common).map(r => r.pid)).toEqual([pid])
    } finally {
      child.kill()
    }
    await new Promise(res => child.once("exit", res))
    expect(queuedRequests(common)).toEqual([])
  },
)
