import { afterEach, expect, spyOn, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { git, gitOk } from "../../scripts/git-main"
import {
  advance,
  commitTree,
  ensureIntegration,
  entriesBetween,
  INTEGRATION_REF,
  integrateMessage,
  mergeTree,
  refOf,
  revertOnto,
} from "../../scripts/integration"
import { sync } from "../../scripts/merge-request"

const dirs: string[] = []
const log = spyOn(console, "log").mockImplementation(() => {})
afterEach(() => {
  log.mockClear()
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

// b1 を checkout した一時のリポジトリ
function repo() {
  const dir = mkdtempSync(join(tmpdir(), "sync-"))
  dirs.push(dir)
  execFileSync("git", ["init", "-q", "-b", "main", dir])
  git(dir, "config", "user.name", "t")
  git(dir, "config", "user.email", "t@example.com")
  git(dir, "config", "core.autocrlf", "false")
  // 続きのコミットでエディタを開かない
  git(dir, "config", "core.editor", "true")
  const read = (file: string) => (existsSync(join(dir, file)) ? readFileSync(join(dir, file), "utf8") : undefined)
  const commit = (file: string, text: string) => {
    writeFileSync(join(dir, file), text)
    git(dir, "add", file)
    git(dir, "commit", "-q", "-m", file)
  }
  commit("a.txt", "a\n")
  ensureIntegration(dir)
  git(dir, "checkout", "-q", "-b", "b1")
  const tip = () => refOf(dir, INTEGRATION_REF) ?? ""
  // integration に name のブランチの先頭を積む
  const integrate = (name: string) => {
    const base = tip()
    const sha = git(dir, "rev-parse", name)
    const m = mergeTree(dir, base, sha)
    if (m.kind !== "clean") throw new Error("conflict")
    const message = integrateMessage({ ticket: "M-0001", workroom: "w", branch: name }, sha)
    const merge = commitTree(dir, m.tree, [base, sha], message)
    if (!advance(dir, merge, base)) throw new Error("moved")
    return merge
  }
  // integration に積んだ頼みを戻す
  const revert = (merge: string) => {
    const base = tip()
    const e = entriesBetween(dir, git(dir, "rev-parse", "main"), base).find(x => x.sha === merge)
    if (!e) throw new Error("no entry")
    const r = revertOnto(dir, base, e)
    if (r.kind !== "made") throw new Error("conflict")
    if (!advance(dir, r.sha, base)) throw new Error("moved")
    return r.sha
  }
  // ほかのブランチ name から、file を変える頼みを integration に入れる
  const other = (name: string, file: string, text: string) => {
    git(dir, "checkout", "-q", "-b", name, "integration")
    commit(file, text)
    git(dir, "checkout", "-q", "b1")
    return integrate(name)
  }
  // 衝突を text で解いてコミットする
  const resolve = (file: string, text: string, ...cont: string[]) => {
    writeFileSync(join(dir, file), text)
    git(dir, "add", file)
    git(dir, ...cont)
  }
  const said = () => log.mock.calls.flat().join("\n")
  return { dir, read, commit, integrate, revert, other, resolve, said, tip }
}

test("取り込みが衝突しても、解いて流し直せば、戻された頼みを戻し直す", () => {
  const r = repo()
  r.commit("b1.txt", "1\n")
  r.revert(r.integrate("b1"))
  r.other("b2", "a.txt", "2\n")
  r.commit("a.txt", "1\n")
  expect(sync(r.dir, "b1")).toBe(1)
  r.resolve("a.txt", "12\n", "commit", "-q", "--no-edit")
  expect(r.read("b1.txt")).toBeUndefined()
  expect(sync(r.dir, "b1")).toBe(0)
  expect(r.read("b1.txt")).toBe("1\n")
  expect(r.read("a.txt")).toBe("12\n")
})

test("戻し直しが途中で衝突しても、解いて流し直せば、残りの頼みも戻し直す", () => {
  const r = repo()
  r.commit("a.txt", "1\n")
  const first = r.integrate("b1")
  r.commit("b1.txt", "1\n")
  const second = r.integrate("b1")
  r.revert(second)
  r.revert(first)
  r.other("b2", "a.txt", "2\n")
  // integration はこのブランチを含むので、早送りになる形
  expect(sync(r.dir, "b1")).toBe(1)
  expect(r.said()).toContain("もう一度 --sync を流す")
  r.resolve("a.txt", "12\n", "revert", "--continue")
  expect(sync(r.dir, "b1")).toBe(0)
  expect(r.read("a.txt")).toBe("12\n")
  expect(r.read("b1.txt")).toBe("1\n")
})

test("戻し直しをやめても（git revert --abort）、次の --sync がまた戻し直す", () => {
  const r = repo()
  r.commit("a.txt", "1\n")
  r.revert(r.integrate("b1"))
  r.other("b2", "a.txt", "2\n")
  expect(sync(r.dir, "b1")).toBe(1)
  git(r.dir, "revert", "--abort")
  expect(sync(r.dir, "b1")).toBe(1)
  expect(gitOk(r.dir, "rev-parse", "-q", "--verify", "REVERT_HEAD")).toBe(true)
})

test("衝突を自分の変更で解いて、戻し直す物が残っていなければ、そのまま終わり、次も繰り返さない", () => {
  const r = repo()
  r.commit("a.txt", "1\n")
  r.revert(r.integrate("b1"))
  r.commit("a.txt", "1\n1\n")
  expect(sync(r.dir, "b1")).toBe(1)
  r.resolve("a.txt", "1\n", "commit", "-q", "--no-edit")
  expect(sync(r.dir, "b1")).toBe(0)
  expect(r.read("a.txt")).toBe("1\n")
  expect(gitOk(r.dir, "rev-parse", "-q", "--verify", "REVERT_HEAD")).toBe(false)
  const head = git(r.dir, "rev-parse", "HEAD")
  expect(sync(r.dir, "b1")).toBe(0)
  expect(git(r.dir, "rev-parse", "HEAD")).toBe(head)
})

test("戻し直して入れ直した頼みは、もう戻し直さない。入れ直した頼みがまた戻されれば、それを戻し直す", () => {
  const r = repo()
  r.commit("b1.txt", "1\n")
  r.revert(r.integrate("b1"))
  expect(sync(r.dir, "b1")).toBe(0)
  expect(r.read("b1.txt")).toBe("1\n")
  const again = r.integrate("b1")
  r.other("b2", "b2.txt", "2\n")
  expect(sync(r.dir, "b1")).toBe(0)
  expect(git(r.dir, "rev-parse", "HEAD")).toBe(r.tip())
  r.revert(again)
  expect(sync(r.dir, "b1")).toBe(0)
  expect(r.read("b1.txt")).toBe("1\n")
})

test("ほかのブランチが先に戻し直した頼みは、戻し直さない", () => {
  const r = repo()
  r.commit("b1.txt", "1\n")
  const reverted = r.revert(r.integrate("b1"))
  git(r.dir, "checkout", "-q", "-b", "fix", "integration")
  git(r.dir, "revert", "--no-edit", reverted)
  r.integrate("fix")
  git(r.dir, "checkout", "-q", "b1")
  expect(sync(r.dir, "b1")).toBe(0)
  expect(r.read("b1.txt")).toBe("1\n")
})

test("戻された頼みのあとに integration から作り直した同じ名前のブランチには、前の頼みを戻さない", () => {
  const r = repo()
  r.commit("b1.txt", "1\n")
  r.revert(r.integrate("b1"))
  git(r.dir, "checkout", "-q", "-B", "b1", "integration")
  r.commit("new.txt", "n\n")
  r.other("b2", "b2.txt", "2\n")
  expect(sync(r.dir, "b1")).toBe(0)
  expect(r.read("b1.txt")).toBeUndefined()
  expect(r.read("b2.txt")).toBe("2\n")
})

test("衝突した戻し直しで変わる物が残らなければ、案内のとおり空のコミットを置くと、次は繰り返さない", () => {
  const r = repo()
  r.commit("a.txt", "1\n")
  r.revert(r.integrate("b1"))
  r.other("b2", "a.txt", "2\n")
  expect(sync(r.dir, "b1")).toBe(1)
  expect(r.said()).toContain("git commit --allow-empty --no-edit")
  r.resolve("a.txt", "2\n", "commit", "-q", "--allow-empty", "--no-edit")
  expect(sync(r.dir, "b1")).toBe(0)
  expect(r.read("a.txt")).toBe("2\n")
})

test("頼みが入ったあとに早送りで取り込んだブランチでも、衝突を解いて流し直せば戻し直す", () => {
  const r = repo()
  r.commit("b1.txt", "1\n")
  const merge = r.integrate("b1")
  r.other("b2", "b2.txt", "2\n")
  expect(sync(r.dir, "b1")).toBe(0)
  expect(git(r.dir, "rev-parse", "HEAD")).toBe(r.tip())
  r.revert(merge)
  r.other("b3", "a.txt", "3\n")
  r.commit("a.txt", "1\n")
  expect(sync(r.dir, "b1")).toBe(1)
  r.resolve("a.txt", "13\n", "commit", "-q", "--no-edit")
  expect(sync(r.dir, "b1")).toBe(0)
  expect(r.read("b1.txt")).toBe("1\n")
})
