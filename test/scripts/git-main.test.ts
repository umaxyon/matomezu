import { afterEach, expect, setDefaultTimeout, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { commonDir, fastForward, git, pushMain, pushRef, withMainLock } from "../../scripts/git-main"

// 一時のリポジトリで git を何度も呼ぶ。機械全体が詰まると git の立ち上がりが遅れ、5 秒の既定で落ちるので延ばす
setDefaultTimeout(30_000)

// main を進めるロックは flock で取る。flock の無い所ではロックを使うテストを飛ばす
const noFlock = !Bun.which("flock")

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

// push は timeout コマンドで流す
const noTimeout = !Bun.which("timeout")

// main を checkout した一時のリポジトリ
function repo() {
  const root = mkdtempSync(join(tmpdir(), "git-main-"))
  dirs.push(root)
  const main = join(root, "main")
  execFileSync("git", ["init", "-q", "-b", "main", main])
  for (const [k, v] of [
    ["user.name", "t"],
    ["user.email", "t@example.com"],
  ] as const)
    git(main, "config", k, v)
  const commit = (file: string, text: string, message: string) => {
    mkdirSync(dirname(join(main, file)), { recursive: true })
    writeFileSync(join(main, file), text)
    git(main, "add", file)
    git(main, "commit", "-q", "-m", message)
    return git(main, "rev-parse", "HEAD")
  }
  commit("a.txt", "a\n", "a")
  const branch = (name: string, file: string, text: string) => {
    git(main, "checkout", "-q", "-b", name, "main")
    const sha = commit(file, text, name)
    git(main, "checkout", "-q", "main")
    return { name, sha }
  }
  return { main, commit, branch }
}

test("commonDir は main とその下のフォルダと別の worktree で同じ", () => {
  const r = repo()
  const nested = join(r.main, "sub")
  mkdirSync(nested)
  const other = join(dirname(r.main), "other")
  git(r.main, "worktree", "add", "-q", other)
  dirs.push(other)
  const want = commonDir(r.main)
  expect(commonDir(nested)).toBe(want)
  expect(commonDir(other)).toBe(want)
  const viaLink = join(dirname(r.main), "via-link")
  symlinkSync(r.main, viaLink)
  expect(commonDir(viaLink)).toBe(want)
})

test("main が base から進んでいれば ff せず moved、追跡するファイルに未コミットがあれば dirty", () => {
  const r = repo()
  const base = git(r.main, "rev-parse", "HEAD")
  const tip = r.branch("b1", "b1.txt", "1\n").sha
  r.commit("m.txt", "m\n", "main moves")
  expect(fastForward(r.main, base, tip)).toBe("moved")

  const now = git(r.main, "rev-parse", "HEAD")
  git(r.main, "checkout", "-q", "-b", "b2", tip)
  git(r.main, "merge", "-q", "--no-edit", now)
  const again = git(r.main, "rev-parse", "HEAD")
  git(r.main, "checkout", "-q", "main")
  writeFileSync(join(r.main, "a.txt"), "edited\n")
  expect(fastForward(r.main, now, again)).toBe("dirty")
  git(r.main, "checkout", "-q", "--", "a.txt")
  expect(fastForward(r.main, now, again)).toBe("done")
  expect(git(r.main, "rev-parse", "HEAD")).toBe(again)
})

test.skipIf(noTimeout)("main を origin へ push し、origin の main が進む", () => {
  const { main, commit } = repo()
  const origin = join(dirname(main), "origin.git")
  execFileSync("git", ["init", "-q", "--bare", origin])
  git(main, "remote", "add", "origin", origin)
  const sha = commit("b.txt", "b\n", "b")
  expect(pushMain(main)).toEqual({ ok: true })
  // bare のリポジトリは --git-dir で読む（safe.bareRepository=explicit の git は、cwd で見つけた bare を読まない）
  expect(git(main, "--git-dir", origin, "rev-parse", "refs/heads/main")).toBe(sha)
})

test.skipIf(noTimeout)("push できなければ理由の 1 行を返す", () => {
  const { main } = repo()
  git(main, "remote", "add", "origin", join(dirname(main), "missing.git"))
  const r = pushMain(main)
  expect(r.ok).toBe(false)
  if (!r.ok) expect(r.why).not.toBe("")
})

test.skipIf(noFlock || noTimeout)(
  "返事をしない相手への push は上限で打ち切り、起動した子を残さず、ロックを待つ次の push が進む",
  async () => {
    const { main, commit } = repo()
    const root = dirname(main)
    const pids = join(root, "pids")
    const ssh = join(root, "ssh.sh")
    // ssh の代わり。自分と子の pid を書き、返事をしないまま待つ
    writeFileSync(ssh, `sleep 60 &\necho "$$ $!" > '${pids}'\nwait\n`)
    git(main, "config", "core.sshCommand", `sh '${ssh}'`)
    git(main, "config", "ssh.variant", "simple")
    git(main, "remote", "add", "origin", "nobody:repo.git")
    const common = join(main, ".git")
    const origin = join(root, "origin.git")
    execFileSync("git", ["init", "-q", "--bare", origin])
    const sha = commit("c.txt", "c\n", "c")

    // pushRef はこのプロセスを止めるので、次の push のロック待ちは打ち切りの前に始めておく
    let next: Promise<unknown> = Promise.resolve()
    const stuck = withMainLock(common, () => {
      next = withMainLock(common, () => {
        git(main, "remote", "set-url", "origin", origin)
        return pushMain(main)
      })
      return pushRef(main, "main", 2)
    })
    expect(await stuck).toEqual({ ok: false, why: "2 秒待っても終わらず、打ち切った" })
    const started = readFileSync(pids, "utf8").trim().split(" ").map(Number)
    expect(started).toHaveLength(2)
    // 止めた子を OS が片付けるまで、わずかに間がある
    const alive = () => started.filter(pid => Bun.spawnSync(["kill", "-0", String(pid)]).exitCode === 0)
    for (let i = 0; i < 50 && alive().length > 0; i++) await Bun.sleep(100)
    expect(alive()).toEqual([])

    expect(await next).toEqual({ ok: true })
    expect(git(main, "--git-dir", origin, "rev-parse", "refs/heads/main")).toBe(sha)
  },
)

test.skipIf(noFlock)("main を進めるロックは 1 本ずつで、先に持った物が放すまで次は待つ", async () => {
  const { main } = repo()
  const common = join(main, ".git")
  const order: string[] = []
  let release = () => {}
  const held = new Promise<void>(res => {
    release = res
  })
  let took = () => {}
  const taken = new Promise<void>(res => {
    took = res
  })
  const first = withMainLock(common, async () => {
    order.push("first")
    took()
    await held
    order.push("first done")
  })
  await taken
  const second = withMainLock(common, () => order.push("second"))
  await Bun.sleep(200)
  expect(order).toEqual(["first"])
  release()
  await Promise.all([first, second])
  expect(order).toEqual(["first", "first done", "second"])
})
