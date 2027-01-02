// GitHub Actions（.github/workflows/ai-runs.yml）が、通しを流すのに使う。
//   plan <見回りの結果.json> <前の結果.json> [--all]   流す環境と、その版と配布物の URL と、つながりに関わる所の印を GITHUB_OUTPUT に書く
//   run <環境の id> <置く所>                            配布物（EVAL_URL）を取って 1 つ流し、結果と、落ちたときの画面を置く
//   gather <集めた所> <書く所>                          集めた所の中の結果（前の回と、この回）を、環境ごとに新しい方を採って 1 つにする
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { basename, join, resolve } from "node:path"
import type { Step } from "../tool/steps"
import { needHosted } from "../tool/hosted"
import { download, type Report } from "./check"
import { cleanRuns, isVersion, LINKED, mergeRuns, ON_GITHUB, type OnGithub, plan, RUNS, type Run, type Runs } from "./runs"
import { TARGETS } from "./targets"

const REPO = resolve(import.meta.dir, "../../..")
const MINE = "run.json"

const git = (...args: string[]): string => {
  const r = Bun.spawnSync(["git", ...args], { cwd: REPO })
  if (r.exitCode !== 0) throw new Error(`git ${args[0]}: ${r.stderr}`)
  return r.stdout.toString()
}
const markNow = () =>
  Bun.hash(
    git("ls-tree", "-r", "HEAD", "--", ...LINKED)
      .split("\n")
      .filter(l => !/_test\.go$|\.test\.ts$|\.md$/.test(l))
      .join("\n"),
  ).toString(16)
const readBefore = (file: string): Runs => (existsSync(file) ? cleanRuns(JSON.parse(readFileSync(file, "utf8"))) : {})

async function planned(updates: string, before: string, all: boolean): Promise<void> {
  const mark = markNow()
  const chosen = plan(JSON.parse(readFileSync(updates, "utf8")) as Report, readBefore(before), mark, all)
  const found = await Promise.all(
    chosen.map(async t => {
      try {
        const got = await TARGETS.find(x => x.id === t.id)?.release()
        if (!isVersion(got?.version) || !got?.url?.startsWith("https://")) throw new Error("版か URL が読めない")
        return [{ id: t.id, os: t.os, version: got.version, url: got.url }]
      } catch (e) {
        console.log(`::warning::${t.id} は流さない: ${String(e).replaceAll(/\s+/g, " ")}`) // 次の回にまた選ばれる
        return []
      }
    }),
  )
  const list = found.flat()
  console.log(list.length > 0 ? list.map(p => `${p.id} ${p.version}`).join("\n") : "流す物は無い")
  appendFileSync(process.env.GITHUB_OUTPUT as string, `list=${JSON.stringify(list)}\nmark=${mark}\n`)
}

// 公式の配布物を dir に取って広げ、実行ファイルを答える。入れるときのスクリプトは動かさない
async function take(t: OnGithub, url: string, dir: string): Promise<string> {
  mkdirSync(dir, { recursive: true })
  const exe = join(dir, t.exe)
  const packed = /\.(tgz|tar\.gz|zip|zst)$/.exec(new URL(url).pathname)?.[1]
  if (packed && packed !== "zst") {
    const file = join(dir, `dist.${packed}`)
    await download(url, file)
    // Windows と Mac の tar は zip も広げる。Git Bash の tar は広げない
    const tar = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar"
    const r = Bun.spawnSync([tar, "-xf", file, "-C", dir])
    if (r.exitCode !== 0) throw new Error(`配布物を広げられない: ${r.stderr}`)
  } else {
    await download(url, exe)
    if (packed === "zst") writeFileSync(exe, await Bun.zstdDecompress(readFileSync(exe)))
  }
  chmodSync(exe, 0o755)
  return exe
}

// インストーラ（exe）に、画面を出さずに dir へ入れさせる引数。効く引数はアプリごとに違う
const SILENT: Record<string, (dir: string) => string[]> = {
  opencode: dir => ["--silent", "--dir", dir],
  antigravity: dir => ["/S", `/D=${dir.replaceAll("/", "\\")}`], // NSIS。/D は最後に、囲まずに渡す
}

// デスクトップ版の公式の配布物を dir に取って広げる。インストーラだけの物は、画面を出さずに入れ、その断りを答える
async function takeApp(ai: string, url: string, dir: string): Promise<string | undefined> {
  const kind = /\.(\w+)$/.exec(new URL(url).pathname)?.[1] ?? ""
  const silent = SILENT[ai]
  if (kind === "exe" && !silent) throw new Error(`${ai} のインストーラを、画面を出さずに動かす引数が分からない`)
  if (!["exe", "nupkg", "zip", "dmg"].includes(kind)) throw new Error(`広げ方の分からない配布物: ${url}`)
  mkdirSync(dir, { recursive: true })
  const file = `${dir}.${kind}`
  await download(url, file)
  const run = (...cmd: string[]) => {
    const r = Bun.spawnSync(cmd, { stdout: "pipe", stderr: "pipe" })
    if (r.exitCode !== 0) throw new Error(`配布物を広げられない: ${r.stderr}${r.stdout}`)
  }
  if (kind === "exe" && silent) {
    run(file, ...silent(dir))
    return "公式のインストーラを、画面を出さずに GitHub の機械で動かした"
  }
  if (kind === "dmg") {
    // 窓を出さずにつなぎ、中のアプリを写す
    const disk = `${dir}-disk`
    run("/usr/bin/hdiutil", "attach", file, "-nobrowse", "-readonly", "-mountpoint", disk)
    for (const app of readdirSync(disk).filter(n => n.endsWith(".app"))) run("/usr/bin/ditto", join(disk, app), join(dir, app))
    run("/usr/bin/hdiutil", "detach", disk, "-force")
  } else if (process.platform === "win32") run(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"), "-xf", file, "-C", dir)
  // Mac は、署名とリンクを壊さない OS の道具で広げる
  else run("/usr/bin/ditto", "-x", "-k", file, dir)
  return undefined
}

// 合否は結果に書き、終わりのコードは 0。結果を出せなかったときと、合格したのに起動した物を止めきれなかったときは投げる
async function runOne(id: string, out: string): Promise<void> {
  const t = ON_GITHUB.find(x => x.id === id)
  if (!t) throw new Error(`${id} は ON_GITHUB に無い`)
  mkdirSync(out, { recursive: true })
  needHosted()
  const url = process.env.EVAL_URL as string
  const base = process.env.EVAL_ENVIRONMENTS_STATE as string
  const AI = t.ai.toUpperCase()
  const env: Record<string, string | undefined> = { ...process.env }
  if (t.ui === "desktop") {
    env[`EVAL_${AI}_DESKTOP`] = join(base, "app")
    env.EVAL_UNPACKED = await takeApp(t.ai, url, join(base, "app"))
  }
  if (t.exe) {
    const cli = t.ui === "terminal" ? url : (await TARGETS.find(x => x.id === id.replace("-desktop-", "-terminal-"))?.release())?.url
    if (!cli) throw new Error("端末版の URL が読めない")
    env[`EVAL_${AI}`] = await take(t, cli, join(base, "ai"))
  }
  const runs = join(process.env.EVAL_ENVIRONMENTS_STATE as string, "runs")
  let run: Run | undefined
  // 機械の一時の不調と分けるため、不合格なら 1 度だけ流し直す
  const tries = Number(process.env.EVAL_TRIES ?? 2)
  for (let i = 1; i <= tries && run?.failed.length !== 0; i++) {
    const had = existsSync(runs) ? readdirSync(runs) : []
    const code = await Bun.spawn([process.execPath, "eval/environments/run.ts", `${t.ai}-${t.ui}`, "--auto"], { cwd: REPO, env, stdout: "inherit", stderr: "inherit" }).exited
    const made = readdirSync(runs).find(d => !had.includes(d))
    const from = made && join(runs, made)
    if (!from || !existsSync(join(from, "result.json"))) throw new Error("結果が無い")
    const got = JSON.parse(readFileSync(join(from, "result.json"), "utf8")) as { pass: boolean; failed: Step[]; missing: Step[]; unsupported: Step[]; works: Step[]; at: string; commit: string }
    // 合否と画面の字と、不合格なら常駐の記録（知らせをどこへ渡したか）だけを残す
    for (const f of readdirSync(from)) if (/^(result\.md|window\.png|screen-\w+\.txt|app-\d+\.log)$/.test(f) || (/^(resident\.log|window-\d+\.png)$/.test(f) && got.failed.length + got.missing.length > 0)) copyFileSync(join(from, f), join(out, `${i}-${f}`))
    if (got.pass && code !== 0) throw new Error("合格したが、通しが途中で終わった")
    const version = process.env.EVAL_VERSION as string
    run = { version, failed: got.failed.length > 0 ? got.failed : got.missing, unsupported: got.unsupported, works: got.works, at: got.at, commit: got.commit, mark: process.env.EVAL_MARK }
  }
  writeFileSync(join(out, MINE), JSON.stringify({ [id]: run }))
}

function gather(from: string, to: string): void {
  const files = existsSync(from) ? readdirSync(from, { recursive: true, encoding: "utf8" }) : []
  const runs = files.filter(f => [MINE, RUNS].includes(basename(f))).reduce<Runs>((all, f) => mergeRuns(all, readBefore(join(from, f))), {})
  writeFileSync(to, `${JSON.stringify(runs, null, 2)}\n`)
  console.log(JSON.stringify(runs, null, 2))
}

const [what, a = "", b = "", c = ""] = process.argv.slice(2)
if (what === "plan") await planned(a, b, c === "--all")
else if (what === "run") await runOne(a, b)
else if (what === "gather") gather(a, b)
else throw new Error("使い方はこのファイルの頭")
