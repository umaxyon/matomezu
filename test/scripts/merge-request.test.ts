import { afterEach, expect, test } from "bun:test"
import { execFileSync, spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { git, HISTORY, queueDir, queuedRequests, type Request, requestsDir, resultOf } from "../../scripts/merge-queue"
import {
  CASES,
  casesStep,
  enterDirect,
  nextStep,
  refusal,
  type Situation,
  spawnDetached,
} from "../../scripts/merge-request"

// main を進めるロックは flock で取る。flock の無い所ではロックを使うテストを飛ばす
const noFlock = !Bun.which("flock")

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const sha = "a".repeat(40)
const ready: Situation = { branch: "feat/x", changes: "", hasMain: true, inMain: false, sha, queued: [] }
const req = (over: Partial<Request> = {}): Request => ({
  branch: "feat/y",
  sha: "b".repeat(40),
  worktree: "/w/y",
  pid: 1,
  at: "2026-01-01T00:00:00Z",
  ...over,
})

test("未コミット・main の未取り込み・main 自身・main に入った sha・同じ sha が並んでいるときは並べない", () => {
  expect(refusal(ready)).toBeUndefined()
  expect(refusal({ ...ready, branch: undefined })).toBe("ブランチを checkout していない")
  expect(refusal({ ...ready, branch: "main" })).toBe("main 自身は並べない")
  expect(refusal({ ...ready, changes: " M a.ts" })).toBe("未コミットの変更がある:\n M a.ts")
  expect(refusal({ ...ready, inMain: true })).toBe("この sha は main に入っている")
  expect(refusal({ ...ready, hasMain: false })).toBe("main の最新を取り込んでいない")
  expect(refusal({ ...ready, queued: [req({ sha, worktree: "/w/z" })] })).toBe("同じ sha が並んでいる（/w/z）")
  expect(refusal({ ...ready, queued: [req()] })).toBeUndefined()
})

test("並んでいる印を読み、プロセスの無い印（その結果とログも）と読めない印は消す", () => {
  const common = mkdtempSync(join(tmpdir(), "merge-request-"))
  dirs.push(common)
  const dir = requestsDir(common)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "1.json"), JSON.stringify(req({ pid: 1 })))
  writeFileSync(join(dir, "2.json"), JSON.stringify(req({ pid: 2 })))
  writeFileSync(join(dir, "3.json"), "{")
  writeFileSync(join(dir, "1.log"), "")
  writeFileSync(join(dir, "1.result"), "{}")
  writeFileSync(join(dir, "2.result"), "{}")
  writeFileSync(join(dir, "2.log"), "")
  expect(queuedRequests(common, r => r.pid === 1).map(r => r.pid)).toEqual([1])
  expect(existsSync(join(dir, "2.json"))).toBe(false)
  expect(existsSync(join(dir, "3.json"))).toBe(false)
  expect(existsSync(join(dir, "1.log"))).toBe(true)
  expect(existsSync(join(dir, "1.result"))).toBe(true)
  expect(existsSync(join(dir, "2.result"))).toBe(false)
  expect(existsSync(join(dir, "2.log"))).toBe(false)
})

test("既定の生死の確かめは、コマンドに merge-request.ts を含む生きたプロセスの印を残す（/proc の無い macOS でも）", async () => {
  const common = mkdtempSync(join(tmpdir(), "merge-request-"))
  dirs.push(common)
  const dir = requestsDir(common)
  mkdirSync(dir, { recursive: true })
  const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 10000)", "merge-request.ts"], { stdio: "ignore" })
  try {
    await new Promise(res => child.once("spawn", res))
    const pid = child.pid ?? 0
    writeFileSync(join(dir, `${pid}.json`), JSON.stringify(req({ pid })))
    writeFileSync(join(dir, `${pid}.log`), "")
    expect(queuedRequests(common).map(r => r.pid)).toEqual([pid])
    expect(existsSync(join(dir, `${pid}.log`))).toBe(true)
  } finally {
    child.kill()
  }
})

test("既定の生死の確かめは、merge-request.ts が止められても、起こしたキューがその頼みの結果のファイルで流れている間は印を残し、両方無ければ消す", async () => {
  const common = mkdtempSync(join(tmpdir(), "merge-request-"))
  dirs.push(common)
  const dir = requestsDir(common)
  mkdirSync(dir, { recursive: true })
  // 頼み 1 の結果のファイルで流れるキュー
  const queue = spawn(process.execPath, ["-e", "setTimeout(() => {}, 10000)", "--result", resultOf(common, 1)], {
    stdio: "ignore",
  })
  try {
    await new Promise(res => queue.once("spawn", res))
    const queuePid = queue.pid ?? 0
    // 頼み 2 の印が同じプロセスを指しても（pid の使い回し）、頼み 2 の結果のファイルでないので並んでいると見ない
    writeFileSync(join(dir, "1.json"), JSON.stringify(req({ pid: 1, queuePid })))
    writeFileSync(join(dir, "2.json"), JSON.stringify(req({ pid: 2, queuePid })))
    writeFileSync(join(dir, "1.log"), "")
    expect(queuedRequests(common).map(r => r.pid)).toEqual([1])
    expect(existsSync(join(dir, "1.log"))).toBe(true)
    expect(existsSync(join(dir, "2.json"))).toBe(false)
  } finally {
    queue.kill()
  }
  await new Promise(res => queue.once("exit", res))
  expect(queuedRequests(common)).toEqual([])
  expect(existsSync(join(dir, "1.json"))).toBe(false)
  expect(existsSync(join(dir, "1.log"))).toBe(false)
})

test("spawnDetached は、すぐ終わる sh の起こした孫として流し、孫の pid を返して出力をログに書く", async () => {
  const d = mkdtempSync(join(tmpdir(), "merge-request-"))
  dirs.push(d)
  const log = join(d, "out.log")
  const pid = await spawnDetached(process.execPath, ["-e", "console.log('queue', process.ppid)"], d, log)
  expect(pid).toBeGreaterThan(0)
  expect(pid).not.toBe(process.pid)
  // 孫が書き終えるのを待つ（/proc の無い macOS でも）
  for (let i = 0; i < 100 && !readFileSync(log, "utf8").includes("queue"); i++) await Bun.sleep(20)
  const [said, ppid] = readFileSync(log, "utf8").trim().split(" ")
  expect(said).toBe("queue")
  // このテストのプロセスの子でない
  expect(Number(ppid)).not.toBe(process.pid)
})

test("外された物には、重ねた main を添えて次にする事を返し、入った物には返さない", () => {
  expect(nextStep({ name: "x", sha, kind: "failed", base: "c".repeat(40), logs: "/l", why: [] })).toStartWith(
    "次: main cccccccc を取り込み、落ちたテストを流して原因を調べ、直して並び直す",
  )
  expect(nextStep({ name: "x", sha, kind: "conflict", files: ["a"] })).toBe("次: main を取り込んで衝突を解き、並び直す")
  expect(nextStep({ name: "x", sha, kind: "main-side", why: "dirty" })).toBe(
    "次: main の側の都合なので、main_manager に知らせる",
  )
  expect(nextStep({ name: "x", sha, kind: "merged" })).toBeUndefined()
})

// main と origin を持つ一時のリポジトリと、main から分けて docs/a.md を直したブランチ
function directRepo() {
  const root = mkdtempSync(join(tmpdir(), "merge-request-"))
  dirs.push(root)
  const main = join(root, "main")
  const origin = join(root, "origin.git")
  execFileSync("git", ["init", "-q", "-b", "main", main])
  execFileSync("git", ["init", "-q", "--bare", origin])
  git(main, "config", "user.name", "t")
  git(main, "config", "user.email", "t@example.com")
  git(main, "remote", "add", "origin", origin)
  const commit = (file: string, text: string) => {
    mkdirSync(dirname(join(main, file)), { recursive: true })
    writeFileSync(join(main, file), text)
    git(main, "add", file)
    git(main, "commit", "-q", "-m", file)
    return git(main, "rev-parse", "HEAD")
  }
  const base = commit("docs/a.md", "a\n")
  git(main, "checkout", "-q", "-b", "b1")
  const sha = commit("docs/a.md", "b\n")
  git(main, "checkout", "-q", "main")
  return { main, origin, commit, base, c: { name: "b1", sha } }
}

test.skipIf(noFlock)("並ばずに入れる物は main を ff して push し、HISTORY に direct の 1 行を足す", async () => {
  const r = directRepo()
  expect(await enterDirect(r.main, r.c, r.base)).toEqual({ kind: "direct", pushed: { ok: true } })
  expect(git(r.main, "rev-parse", "refs/heads/main")).toBe(r.c.sha)
  expect(git(r.origin, "rev-parse", "refs/heads/main")).toBe(r.c.sha)
  const history = readFileSync(join(queueDir(join(r.main, ".git")), HISTORY), "utf8")
  expect(history.split("\t").slice(1, 4)).toEqual(["b1", r.c.sha.slice(0, 8), "direct"])
})

test.skipIf(noFlock)("確かめた後に main が進んだか、main の worktree に未コミットがあれば、入れない", async () => {
  const r = directRepo()
  writeFileSync(join(r.main, "docs/a.md"), "edited\n")
  expect(await enterDirect(r.main, r.c, r.base)).toEqual({ kind: "dirty" })
  git(r.main, "checkout", "-q", "--", "docs/a.md")
  r.commit("docs/m.md", "m\n")
  expect(await enterDirect(r.main, r.c, r.base)).toEqual({ kind: "moved" })
  expect(existsSync(join(queueDir(join(r.main, ".git")), HISTORY))).toBe(false)
})

test.skipIf(noFlock)("キューに並んでいる候補と衝突するなら入れずに yield を返し、衝突しなければ入れる", async () => {
  const r = directRepo()
  const queuedOn = (name: string, file: string, text: string) => {
    git(r.main, "checkout", "-q", "-b", name, r.base)
    const sha = r.commit(file, text)
    git(r.main, "checkout", "-q", "main")
    return [{ branch: name, sha, worktree: "/w", pid: 1, at: "" }]
  }
  const same = queuedOn("q1", "docs/a.md", "q\n")
  expect(await enterDirect(r.main, r.c, r.base, () => same)).toEqual({ kind: "yield", to: same[0]! })
  expect(git(r.main, "rev-parse", "refs/heads/main")).toBe(r.base)

  const other = queuedOn("q2", "src.ts", "x\n")
  expect((await enterDirect(r.main, r.c, r.base, () => other)).kind).toBe("direct")
  expect(git(r.main, "rev-parse", "refs/heads/main")).toBe(r.c.sha)
})

test("入った物が指摘改善事例を変えていたときだけ、main_manager に知らせるよう添える", () => {
  expect(casesStep(["docs/concept.md", CASES])).toContain("main_manager")
  expect(casesStep(["docs/concept.md", ".claude/judgment-principles.md"])).toBeUndefined()
})
