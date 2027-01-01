import { afterEach, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { commonDir, git, short } from "../../scripts/git-main"
import {
  addresseeFor,
  goPackages,
  otherMailCommits,
  parseArgs,
  refusal,
  type Situation,
  tipErrors,
  withoutKnown,
} from "../../scripts/merge-request"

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
  otherMail: [],
  sha,
}

test("未コミット・main と integration 自身・integration に入った sha・main が integration の外は頼めない", () => {
  expect(refusal(ready)).toBeUndefined()
  expect(refusal({ ...ready, branch: undefined })).toBe("ブランチを checkout していない")
  expect(refusal({ ...ready, branch: "main" })).toBe("main 自身は頼めない")
  expect(refusal({ ...ready, branch: "integration" })).toBe("integration 自身は頼めない")
  expect(refusal({ ...ready, changes: " M a.ts" })).toBe("未コミットの変更がある:\n M a.ts")
  expect(refusal({ ...ready, inIntegration: true })).toBe("この sha は integration に入っている")
  expect(refusal({ ...ready, mainOnIntegration: false })).toStartWith("main が integration の祖先でない")
  expect(refusal({ ...ready, otherMail: [sha] })).toStartWith("git の user.email と違うメールのコミットが 1 個ある")
})

test("integration に無いコミットのうち、作者かコミットした人のメールが user.email と違う物を拾う", () => {
  const dir = mkdtempSync(join(tmpdir(), "other-mail-"))
  const run = (args: string[], env: Record<string, string> = {}) =>
    execFileSync("git", args, { cwd: dir, encoding: "utf8", env: { ...process.env, ...env } }).trim()
  const commit = (env: Record<string, string> = {}) => {
    run(["commit", "-q", "--allow-empty", "-m", "x"], env)
    return run(["rev-parse", "HEAD"])
  }
  try {
    run(["init", "-q"])
    run(["config", "user.name", "own"])
    run(["config", "user.email", "own@example.com"])
    commit({ GIT_AUTHOR_EMAIL: "before@example.com" })
    const tip = commit()
    const author = commit({ GIT_AUTHOR_EMAIL: "other@example.com" })
    const committer = commit({ GIT_COMMITTER_EMAIL: "other@example.com" })
    const head = commit()
    expect(otherMailCommits(dir, head, tip).sort()).toEqual([author, committer].sort())
    expect(otherMailCommits(dir, tip, tip)).toEqual([])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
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

test("integration の先頭の確かめが止められたら覚えず、流しきれたら覚えて使い回す", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tip-errors-"))
  dirs.push(dir)
  git(dir, "init", "-q")
  git(dir, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "a")
  const base = git(dir, "rev-parse", "HEAD")
  let ran = 0
  const typecheck = (code: number, out: string) => async (_cmd: string[], _cwd: string, log: string) => {
    ran++
    const last = log.endsWith("typecheck.log")
    writeFileSync(log, last ? out : "")
    return { code: last ? code : 0, signal: null }
  }
  const common = commonDir(dir)
  const error = "a.ts(1,1): error TS2322: no\n"
  expect(await tipErrors(common, dir, base, base, typecheck(137, error))).toEqual({
    unrun: "integration の先頭の typecheck: シグナル 9 で止められた",
    log: expect.stringContaining(join("tip", short(base), "typecheck.log")),
  })
  const found = [{ step: "typecheck", where: "a.ts", title: "TS2322: no" }]
  expect(await tipErrors(common, dir, base, base, typecheck(1, error))).toEqual(found)
  expect(ran).toBe(4)
  expect(await tipErrors(common, dir, base, base, typecheck(0, ""))).toEqual(found)
  expect(ran).toBe(4)
})
