// AI のプログラムの新しい版を見に行き、配布物の中に、matomezu が頼っている名前が残っているかを探す（起動はしない）。
//   bun eval/environments/updates/check.ts [--before <前の結果.json>] [--out <結果.json>] [--only <id の頭>] [--jobs <並べる数>]
// 前の結果と版も名前の一覧も同じ物は、落とさずに前の結果を引き継ぐ。
// 名前が消えていても終わりのコードは 0（結果に書く）。道具そのものが動かなかったときだけ 1
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { Unreadable } from "./open"
import { Search } from "./search"
import { type Release, type Target, TARGETS } from "./targets"

// ok: 名前が全部在る / missing: 名前が消えた / unreadable: 版か配布物を取れない・目当てのファイルが無い / version: 版だけを見る
export type State = "ok" | "missing" | "unreadable" | "version"
export interface Found {
  id: string
  ai: string
  ui: Target["ui"]
  os: Target["os"]
  ahead?: true
  version?: string // 版が読めなければ無い
  state: State
  missing?: string[]
  why?: string
  known?: string // 確かめた版だけで働く所があり、今の版がそれと違うとき、その版
  namesMark: string // 探した名前の一覧の印
  since: string // 今の state・版になった時刻（unreadable は、取れなくなった時刻）
}
export interface Report {
  at: string
  commit: string
  found: Found[]
}

const REPO = resolve(import.meta.dir, "../../..")

const namesOf = (t: Target) => [...new Set(t.depends.flatMap(d => d.names))]
// 探し方を変えたら SEARCHED を変える（前の回の結果を引き継がず、取り直す）
const SEARCHED = "utf8"
const markOf = (t: Target) => Bun.hash(JSON.stringify([SEARCHED, ...namesOf(t)])).toString(16)

export async function download(url: string, to: string): Promise<void> {
  // 途中で止まった取り込みを待ち続けない
  const curl = ["curl", "-sSfL", "--retry", "2", "--speed-limit", "10000", "--speed-time", "60", "-o", to, url]
  const r = Bun.spawn(curl, { stdout: "ignore", stderr: "pipe" })
  const said = await new Response(r.stderr).text()
  if ((await r.exited) !== 0) throw new Unreadable(`配布物を取れない: ${said.trim()}`)
}

type Get = (url: string, to: string) => Promise<void>

export async function look(t: Target, before: Found | undefined, now: string, repo = REPO, get: Get = download): Promise<Found> {
  const base = {
    id: t.id,
    ai: t.ai,
    ui: t.ui,
    os: t.os,
    ...(t.ahead ? { ahead: t.ahead } : {}),
    namesMark: markOf(t),
  }
  const settle = (f: Pick<Found, "state"> & Partial<Found>): Found => {
    // 取れないのは、版が替わりながら続くことがある
    const same = before?.state === f.state && (f.state === "unreadable" || before.version === f.version)
    return { ...base, ...f, since: same ? before.since : now }
  }
  let release: Release
  try {
    release = await t.release()
  } catch (e) {
    return settle({ state: "unreadable", why: `版を読めない: ${messageOf(e)}` })
  }
  const { version, url } = release
  const known = t.known?.(repo)
  const about = { version, ...(known && known !== version ? { known } : {}) }
  if (!t.open || !url) return settle({ ...about, state: "version", why: t.why ?? "配布物を取る口が無い" })
  if (before && before.version === version && before.namesMark === base.namesMark && before.state !== "unreadable") {
    return settle({ ...about, state: before.state, ...(before.missing ? { missing: before.missing } : {}) })
  }
  const dir = mkdtempSync(join(tmpdir(), "ai-updates-"))
  try {
    const file = join(dir, "package")
    await get(url, file)
    const search = new Search(namesOf(t))
    await t.open(file, search)
    const missing = [...search.missing]
    return settle({ ...about, state: missing.length ? "missing" : "ok", ...(missing.length ? { missing } : {}) })
  } catch (e) {
    return settle({ ...about, state: "unreadable", why: messageOf(e) })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

export async function patrol(targets: Target[], before: Report | undefined, jobs: number, commit: string): Promise<Report> {
  const at = new Date().toISOString()
  const found: Found[] = []
  const queue = targets.map((t, i) => ({ t, i }))
  const work = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { t, i } = next
      const f = await look(t, before?.found.find(b => b.id === t.id), at)
      found[i] = f
      console.error(`${f.state.padEnd(10)} ${f.id} ${f.version ?? "?"} ${f.missing?.join(", ") ?? f.why ?? ""}`)
    }
  }
  await Promise.all(Array.from({ length: jobs }, work))
  return { at, commit, found }
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      before: { type: "string" },
      out: { type: "string" },
      only: { type: "string", default: "" },
      jobs: { type: "string", default: "4" },
    },
  })
  const targets = TARGETS.filter(t => t.id.startsWith(values.only))
  const before =
    values.before && existsSync(values.before) ? (JSON.parse(readFileSync(values.before, "utf8")) as Report) : undefined
  const commit = Bun.spawnSync(["git", "rev-parse", "--short=8", "HEAD"], { cwd: REPO }).stdout.toString().trim()
  const report = await patrol(targets, before, Math.max(1, Number(values.jobs) || 1), commit)
  const text = `${JSON.stringify(report, null, 2)}\n`
  if (values.out) writeFileSync(values.out, text)
  else console.log(text)
}
