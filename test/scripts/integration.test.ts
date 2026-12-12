import { afterEach, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { git } from "../../scripts/git-main"
import {
  type Addressee,
  addresseeOf,
  advance,
  commitTree,
  ensureIntegration,
  entriesBetween,
  INTEGRATION_REF,
  integrateMessage,
  isRequest,
  mergeTree,
  refOf,
  revertOnto,
  revertsToRestore,
} from "../../scripts/integration"

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

// main を checkout した一時のリポジトリ。branch はブランチにファイルを 1 つ書いたコミットを作り、main に戻る
function repo() {
  const dir = mkdtempSync(join(tmpdir(), "integration-"))
  dirs.push(dir)
  execFileSync("git", ["init", "-q", "-b", "main", dir])
  git(dir, "config", "user.name", "t")
  git(dir, "config", "user.email", "t@example.com")
  // このマシンの core.autocrlf（Windows の Git の既定は true）で、取り出したファイルを CRLF にしない
  git(dir, "config", "core.autocrlf", "false")
  const commit = (file: string, text: string, message = file) => {
    writeFileSync(join(dir, file), text)
    git(dir, "add", file)
    git(dir, "commit", "-q", "-m", message)
    return git(dir, "rev-parse", "HEAD")
  }
  commit("a.txt", "a\n")
  const branch = (name: string, file: string, text: string, from = "main") => {
    git(dir, "checkout", "-q", "-b", name, from)
    const sha = commit(file, text)
    git(dir, "checkout", "-q", "main")
    return sha
  }
  // integration に、worktree なしで name のブランチ sha を積む（merge-request.ts の積み方と同じ親の順）
  const integrate = (name: string, sha: string, ticket = "M-0001") => {
    const tip = refOf(dir, INTEGRATION_REF) ?? ""
    const m = mergeTree(dir, tip, sha)
    if (m.kind !== "clean") throw new Error("conflict")
    const a: Addressee = { ticket, workroom: `${name}_work`, branch: name }
    const merge = commitTree(dir, m.tree, [tip, sha], integrateMessage(a, sha))
    if (!advance(dir, merge, tip)) throw new Error("moved")
    return merge
  }
  return { dir, commit, branch, integrate }
}

test("宛先は trailer に書いて読み戻せ、ほかのホストの名前も持てる", () => {
  const a: Addressee = { ticket: "M-0464", workroom: "mac_work", host: "mac", branch: "feat/x" }
  const message = integrateMessage(a, "f".repeat(40))
  expect(message.split("\n")[0]).toBe("Integrate feat/x (ffffffff)")
  expect(addresseeOf(message)).toEqual(a)
  expect(addresseeOf("Merge something")).toBeUndefined()
  const done: Addressee = { ticket: "M-0464", workroom: "sub1_work", branch: "feat/x", done: true }
  expect(integrateMessage(done, "f".repeat(40))).toContain("\nDone: true")
  expect(addresseeOf(integrateMessage(done, "f".repeat(40)))).toEqual(done)
})

test("integration は無いときだけ main から作り、頼みは第 1 の親が integration のマージで積む", () => {
  const r = repo()
  expect(ensureIntegration(r.dir)).toBe(true)
  const main = git(r.dir, "rev-parse", "main")
  expect(refOf(r.dir, INTEGRATION_REF)).toBe(main)
  r.commit("m.txt", "m\n")
  expect(ensureIntegration(r.dir)).toBe(false)
  expect(refOf(r.dir, INTEGRATION_REF)).toBe(main)

  const b1 = r.branch("b1", "b1.txt", "1\n", main)
  const m1 = r.integrate("b1", b1)
  expect(git(r.dir, "log", "-1", "--format=%P", m1).split(" ")).toEqual([main, b1])
  const b2 = r.branch("b2", "b2.txt", "2\n", main)
  const m2 = r.integrate("b2", b2)
  const entries = entriesBetween(r.dir, main, m2)
  expect(entries.map(e => e.sha)).toEqual([m1, m2])
  expect(entries.every(isRequest)).toBe(true)
  expect(entries[1]?.addressee).toEqual({ ticket: "M-0001", workroom: "b2_work", branch: "b2" })
})

test("integration が動いていれば、古い値で進めようとしても進めない", () => {
  const r = repo()
  ensureIntegration(r.dir)
  const main = git(r.dir, "rev-parse", "main")
  const b1 = r.branch("b1", "b1.txt", "1\n")
  const m1 = r.integrate("b1", b1)
  expect(advance(r.dir, b1, main)).toBe(false)
  expect(refOf(r.dir, INTEGRATION_REF)).toBe(m1)
})

test("衝突すれば、衝突したファイルを返す", () => {
  const r = repo()
  const b1 = r.branch("b1", "a.txt", "1\n")
  const b2 = r.branch("b2", "a.txt", "2\n")
  expect(mergeTree(r.dir, b1, b2)).toEqual({ kind: "conflict", files: ["a.txt"] })
})

test("落としたマージを、上に積まれた物を残して戻し、戻したマージと宛先を書く", () => {
  const r = repo()
  ensureIntegration(r.dir)
  const main = git(r.dir, "rev-parse", "main")
  const m1 = r.integrate("b1", r.branch("b1", "b1.txt", "1\n"))
  const m2 = r.integrate("b2", r.branch("b2", "b2.txt", "2\n"))
  const e1 = entriesBetween(r.dir, main, m2)[0]
  if (!e1) throw new Error("no entry")
  const reverted = revertOnto(r.dir, m2, e1)
  if (reverted.kind !== "made") throw new Error("conflict")
  expect(advance(r.dir, reverted.sha, m2)).toBe(true)
  const files = git(r.dir, "ls-tree", "--name-only", reverted.sha).split("\n")
  expect(files).toContain("b2.txt")
  expect(files).not.toContain("b1.txt")
  const last = entriesBetween(r.dir, m2, reverted.sha)[0]
  expect(last?.reverts).toBe(m1)
  expect(last?.addressee?.branch).toBe("b1")
  expect(last && isRequest(last)).toBe(false)
})

test("--sync で戻し直すのは、取り込む revert のうち、同じ名前のブランチの頼みを戻した物だけ", () => {
  const r = repo()
  ensureIntegration(r.dir)
  const main = git(r.dir, "rev-parse", "main")
  const b1 = r.branch("b1", "b1.txt", "1\n")
  r.integrate("b1", b1)
  // b2 は b1 の入った integration から切った
  const m2 = r.integrate("b2", r.branch("b2", "b2.txt", "2\n", INTEGRATION_REF))
  const e1 = entriesBetween(r.dir, main, m2)[0]
  if (!e1) throw new Error("no entry")
  const reverted = revertOnto(r.dir, m2, e1)
  if (reverted.kind !== "made") throw new Error("conflict")
  advance(r.dir, reverted.sha, m2)
  expect(revertsToRestore(r.dir, b1, reverted.sha, "b1").map(e => e.sha)).toEqual([reverted.sha])
  const b2 = git(r.dir, "rev-parse", "b2")
  expect(revertsToRestore(r.dir, b2, reverted.sha, "b2")).toEqual([])

  // 取り込んで戻し直すと、b1 の直しが残る
  git(r.dir, "checkout", "-q", "b1")
  git(r.dir, "merge", "-q", "--no-edit", "integration")
  expect(() => readFileSync(join(r.dir, "b1.txt"), "utf8")).toThrow()
  git(r.dir, "revert", "--no-edit", reverted.sha)
  expect(readFileSync(join(r.dir, "b1.txt"), "utf8")).toBe("1\n")
  const head = git(r.dir, "rev-parse", "HEAD")
  expect(revertsToRestore(r.dir, head, reverted.sha, "b1")).toEqual([])
})
