// main が進んだら、入った差分で要る物（bun install・web/dist のビルド・Go の常駐の入れ替え・Claude Code・Codex のプラグインのキャッシュの入れ直し）を決めて、main の worktree で作り直す。テスターが使う
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join, relative, resolve } from "node:path"
import { git, short } from "./git-main"
import { goBuild } from "./go-build"
import { residentInSlice } from "./mem-cap"
import { type Options, run } from "./merge-queue"
import { notGoPackage } from "./plugin-copy"
import { stampPlugin } from "./plugin-stamp"
import { argvOf, cwdOf, envOf, procPids, runs } from "./proc"
import { BUNDLED_DIR, installs, rebuildsWeb } from "./rebuild-files"

const MAX_STARTS = 3

export type Rebuilds = { install: boolean; web: boolean; go: boolean; claudePlugin: boolean; codexPlugin: boolean }

// 変わったファイル（リポジトリからの相対）と、Go の実行ファイルに埋め込まれるファイルから、作り直す物を決める
export function rebuildsFor(paths: string[], embeds: ReadonlySet<string>): Rebuilds {
  return {
    install: paths.some(installs),
    web: paths.some(rebuildsWeb),
    go: paths.some(
      p => p.endsWith(".go") || p === "go.mod" || p === "go.sum" || embeds.has(p) || p.startsWith(BUNDLED_DIR),
    ),
    codexPlugin: paths.some(p => p.startsWith("clients/codex/")),
    claudePlugin: paths.some(p => p.startsWith("clients/claude-code/")),
  }
}

// ./cmd/matomezu が埋め込むファイル（main の worktree の中の物だけ、相対）
function embedFiles(main: string): Set<string> {
  const out = execFileSync(
    "go",
    ["list", "-deps", "-f", '{{$d := .Dir}}{{range .EmbedFiles}}{{$d}}/{{.}}{{"\\n"}}{{end}}', "./cmd/matomezu"],
    { cwd: main, encoding: "utf8" },
  )
  return new Set(
    out
      .split("\n")
      .filter(p => p.startsWith(`${main}/`))
      .map(p => relative(main, p)),
  )
}

const portOf = (addr: string) => addr.slice(addr.lastIndexOf(":") + 1)

// main の開発の常駐（.dev-home）が待つポート（server.json の URL から。立っていなければ空で、入れ替えは常駐が無いと言う）
export function devPort(main: string): string {
  try {
    const { url } = JSON.parse(readFileSync(join(main, ".dev-home", "server.json"), "utf8")) as { url: string }
    return new URL(url).port
  } catch {
    return ""
  }
}

// 待ち受けている常駐の pid（無ければ undefined）
function listener(addr: string): number | undefined {
  const out = spawnSync("ss", ["-ltnpH", `sport = :${portOf(addr)}`], { encoding: "utf8" }).stdout ?? ""
  const m = /pid=(\d+)/.exec(out)
  return m ? Number(m[1]) : undefined
}

const alive = (pid: number) => existsSync(`/proc/${pid}`)

type Resident = { pid: number; argv: string[]; cwd: string; home: string }

function residentOf(pid: number): Resident | undefined {
  const argv = argvOf(pid)
  const cwd = cwdOf(pid)
  const home = envOf(pid, "MATOMEZU_HOME")
  return argv && cwd && home ? { pid, argv, cwd, home: resolve(cwd, home) } : undefined
}

// pid を止める。見つけてから止めるまでに終わっていれば何もしない
function terminate(pid: number): void {
  try {
    process.kill(pid, "SIGTERM")
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ESRCH") throw e
  }
}

async function waitFor(check: () => boolean, ms: number): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(300)) if (check()) return true
  return check()
}

const sameArgs = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])

// 常駐の組み立て方と起こし方と、起動を待つ時間（テストが差し替える）。
// goneMs は、常駐のプロセスが無いまま待つ時間（過ぎたら、起動に失敗したと見る）。startMs は、起動の途中のプロセスがあるときに待つ時間
type How = {
  build: (out: string) => Promise<number>
  wrap: (cmd: string[]) => string[]
  goneMs: number
  startMs: number
}

type Started = "up" | "gone" | "slow"

// 常駐が addr で待ち受けるのを待つ。起動の途中のプロセス（starting）がある間は、遅れているだけと見て待ち続ける
async function waitForStart(addr: string, starting: () => boolean, how: How): Promise<Started> {
  const begun = Date.now()
  let seen = begun
  while (listener(addr) === undefined) {
    const now = Date.now()
    if (starting()) seen = now
    else if (now - seen >= how.goneMs) return "gone"
    if (now - begun >= how.startMs) return "slow"
    await Bun.sleep(300)
  }
  return "up"
}

// 常駐を同じ引数・作業フォルダ・MATOMEZU_HOME で入れ替え、したことの 1 行 said と、新しい本体を置けたか placed を返す。止めるのは pid で、起動は別のプロセス。
// 常駐が止まると、開いている AI の会話の matomezu も常駐を起動する（cmd/matomezu/serve.go の ensure）。それが古い版にならないように、新しい本体を置いてから止める
export async function replaceResident(
  main: string,
  addr: string,
  how: How = {
    build: out => goBuild({ out, cwd: main, stdio: "ignore" }),
    // 開発の常駐はセッションの枠の中で起こす（scripts/mem-cap.ts。呼んだ側の枠を継がないように）
    wrap: cmd => residentInSlice(cmd),
    goneMs: 30_000,
    startMs: 5 * 60_000,
  },
): Promise<{ said: string; placed: boolean }> {
  if (portOf(addr) === "")
    return { said: "常駐の入れ替えが要る（main の .dev-home に立っている常駐が無い）", placed: false }
  const pid = listener(addr)
  const old = pid === undefined ? undefined : residentOf(pid)
  if (!old) return { said: `常駐の入れ替えが要る（${addr} に MATOMEZU_HOME の分かる常駐が無い）`, placed: false }
  const bin = resolve(old.cwd, old.argv[0] ?? "")
  if ((await how.build(`${bin}.new`)) !== 0) throw new Error("常駐の go build に失敗した")
  renameSync(`${bin}.new`, bin)
  // この保管庫の常駐が起動の途中か（起こした子でなく保管庫で見る。ほかのプロセスが起動した常駐が先に鍵を取ると、起こした子は終わる）
  const starting = () => procPids().some(p => argvOf(p)?.[1] === old.argv[1] && residentOf(p)?.home === old.home)
  const log = join(old.home, "server.log")
  for (let start = 0; start < MAX_STARTS; start++) {
    const current = listener(addr)
    if (current !== undefined) {
      terminate(current)
      // ポートが空くのは待たない（止まるとすぐ、ほかのプロセスが起動した常駐が待ち受けることがある）
      if (!(await waitFor(() => !alive(current), 30_000)))
        return { said: `常駐 ${current} が止まらない（新しい本体は置いたが、動いているのは前の常駐）`, placed: true }
    }
    const from = existsSync(log) ? statSync(log).size : 0
    const fd = openSync(log, "a")
    const [bin0 = "", ...rest] = how.wrap(["setsid", "nohup", ...old.argv])
    spawn(bin0, rest, {
      cwd: old.cwd,
      env: { ...process.env, MATOMEZU_HOME: old.home },
      detached: true,
      stdio: ["ignore", fd, fd],
    }).unref()
    closeSync(fd)
    const started = await waitForStart(addr, starting, how)
    if (started === "gone") return { said: "常駐が起動しない（server.log を見る）", placed: true }
    if (started === "slow")
      return { said: "常駐の起動がまだ終わらない（プロセスは動いている。server.log を見る）", placed: true }
    const up = listener(addr)
    const now = up === undefined ? undefined : residentOf(up)
    // 止めた隙にほかのプロセスが起動した、別の引数か、置いた本体でない（古い版の）常駐なら、止めて立て直す
    if (!now || !sameArgs(now.argv, old.argv) || now.home !== old.home || !runs(now.pid, bin)) continue
    // from はバイト数なので、文字にする前に切る
    const added = readFileSync(log).subarray(from).toString("utf8")
    if (/is not added/.test(added))
      return { said: `常駐 ${now.pid} を起動した。server.log に「is not added」がある`, placed: true }
    return { said: `常駐を入れ替えた（pid ${now.pid}）`, placed: true }
  }
  return { said: `常駐を ${MAX_STARTS} 回立て直しても、同じ引数の新しい版で起動しなかった`, placed: true }
}

function pluginCache(manifest: string, home: string): string | undefined {
  const { name, version } = JSON.parse(readFileSync(manifest, "utf8")) as { name: string; version: string }
  const dir = join(home, "plugins/cache", name, name, version)
  return existsSync(dir) ? dir : undefined
}

// main の worktree で、from..to の差分に要る物を作り直し、したことを 1 行ずつ返す
export async function rebuild(o: Options, from: string, to: string): Promise<string[]> {
  const paths = git(o.main, "diff", "--name-only", from, to).split("\n").filter(Boolean)
  const done: string[] = []
  // 1 つが投げても、ほかと結果のまとめは続ける
  const guard = async (name: string, f: () => Promise<boolean>) => {
    try {
      return await f()
    } catch (e) {
      done.push(`${name} に失敗（${e instanceof Error ? e.message.split("\n")[0] : String(e)}）`)
      return false
    }
  }
  let r: Rebuilds | undefined
  await guard("作り直す物の見分け", async () => {
    r = rebuildsFor(paths, embedFiles(o.main))
    return true
  })
  if (!r) return done
  const need = r
  const logs = join(o.logs, `rebuild-${short(to)}`)
  mkdirSync(logs, { recursive: true })
  // file はログのファイルの名前（name は出力に出す名前で、/ などを含む）
  const step = (name: string, file: string, cmd: string[]) =>
    guard(name, async () => {
      const log = join(logs, `${file}.log`)
      const ok = (await run(cmd, o.main, log)) === 0
      done.push(ok ? name : `${name} に失敗（${log}）`)
      return ok
    })
  if (need.install && !(await step("bun install", "install", ["bun", "install", "--frozen-lockfile"]))) return done
  if (need.web) await step("web/dist のビルド", "web", ["bun", "run", "build"])
  const built = need.go
    ? await guard("常駐の入れ替え", async () => {
        const { said, placed } = await replaceResident(o.main, o.addr)
        done.push(said)
        return placed
      })
    : true
  // 本体が変わってもプラグインの印（本体の印を含む）が変わるので、写しを入れ直す。本体を作り直せなければ、新しい引数を古い本体が読まないように入れ直さない
  if (!built) {
    done.push("プラグインの入れ直しをしない（新しい本体を置けなかった）")
    return done
  }
  if (need.claudePlugin || need.go)
    await guard("プラグインの入れ直し", async () => {
      const source = join(o.main, "clients/claude-code")
      const cache = pluginCache(join(source, ".claude-plugin/plugin.json"), join(homedir(), ".claude"))
      if (!cache) {
        done.push("プラグインの入れ直しが要る（キャッシュが無い）")
        return false
      }
      // 印を書いた写しを外で作ってから移す（使われているキャッシュに印の無い hooks.json が見える隙を作らない）
      const copy = mkdtempSync(join(tmpdir(), "matomezu-plugin-"))
      try {
        cpSync(source, copy, { recursive: true })
        // 本体の印が読めなければ印を書かない（比べる側は分からないとして何も知らせない）
        const build = devBuild(o.main)
        if (build) stampPlugin(copy, build)
        return await step("プラグインのキャッシュの入れ直し", "plugin", [
          "rsync",
          "-a",
          "--delete",
          `${copy}/`,
          `${cache}/`,
        ])
      } finally {
        rmSync(copy, { recursive: true, force: true })
      }
    })
  if (need.codexPlugin)
    await guard("Codex のプラグインの入れ直し", async () => {
      const source = join(o.main, "clients/codex")
      const home = process.env.CODEX_HOME || join(homedir(), ".codex")
      const cache = pluginCache(join(source, ".codex-plugin/plugin.json"), home)
      if (!cache) {
        done.push("Codex のプラグインの入れ直しが要る（キャッシュが無い）")
        return false
      }
      // 包みと同じ物だけを写す（Go のパッケージが変わるたびに、利用者が承認し直すまで Codex が matomezu のフックを止めないように）
      const copy = mkdtempSync(join(tmpdir(), "matomezu-codex-plugin-"))
      try {
        cpSync(source, copy, { recursive: true, filter: notGoPackage })
        const copied = await step("Codex のプラグインのキャッシュの入れ直し", "codex-plugin", [
          "rsync",
          "-ac",
          "--delete",
          `${copy}/`,
          `${cache}/`,
        ])
        // 中身が変わると、利用者が承認し直すまで Codex が matomezu のフックを止めるので、写した物と同じときだけ承認し直す（開いている会話にも読み直させる）
        const dev = join(o.main, ".dev-home", "matomezu")
        if (!copied || !existsSync(dev)) return copied
        return await step("Codex のフックの承認し直し", "codex-trust-hooks", [
          dev,
          "codex",
          "trust-hooks",
          "--yes",
          copy,
        ])
      } finally {
        rmSync(copy, { recursive: true, force: true })
      }
    })
  return done
}

// devBuild は、開発の本体（main の .dev-home の実行ファイル。無ければ PATH の matomezu）の中身の印（読めなければ空。プラグインの印に入れる）
function devBuild(main: string): string {
  try {
    const dev = join(main, ".dev-home", "matomezu")
    const found = existsSync(dev) ? dev : execFileSync("sh", ["-c", "command -v matomezu"], { encoding: "utf8" }).trim()
    return createHash("sha256")
      .update(readFileSync(realpathSync(found)))
      .digest("hex")
      .slice(0, 16)
  } catch {
    return ""
  }
}
