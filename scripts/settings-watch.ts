// 本物の pnpm・npm・bun で matomezu を入れる・更新する・取り外すを流し、利用者のホームのファイルが前後で変わらないかを比べる。変わっていれば中身の差を出して 10、調べられなければ（場合のとおりに進まないときも）ほかの 0 でない番号で終わる。Volta と install.ps1 で入れる形、macOS と Windows は調べない。
//   bun scripts/settings-watch.ts
// 場合（道具と、利用者が先に書いておく設定）は settings-watch/cases.ts。更新する先は、出て 1 日経たない版（pnpm の待ち時間に掛かる）。
// 道具は公開の npm から作業フォルダに取る（道具の導入スクリプトは、下の閉じた中で流す）。場合は 1 つずつ、外に出られないネットワークと、作業フォルダのほかは読むだけのファイルの中で流す（unshare。Linux だけ）ので、この機械の道具とグローバルに入れた物には触れない。
import { execFileSync } from "node:child_process"
import { chmodSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { goBuild } from "./go-build"
import { binEntry, mainPackageJson, platformPackageJson, TARGETS } from "./npm-pack/manifest"
import { CASES, NEW, OLD, OLDER } from "./settings-watch/cases"
import { CHANGED_EXIT } from "./settings-watch/files"
import type { Published } from "./settings-watch/registry"

if (process.platform !== "linux") {
  console.error("settings-watch.ts runs only on Linux (it needs unshare). On Windows, run it in WSL")
  process.exit(2)
}

// 場合の中では /tmp を差し替える（pnpm 12 は、TMPDIR と関わりなく /tmp に鍵のファイルを置く）ので、作業フォルダは /tmp の外に作る
const work = mkdtempSync("/var/tmp/settings-watch-")
const LIMIT_MS = 120_000
// 公開の npm からの取り寄せは、返事が来ないまま固まることがあるので、短く切ってやり直す
const GET_LIMIT_MS = 40_000
const GET_TRIES = 3
const packages = join(work, "packages")
mkdirSync(packages)

const published: Published[] = []
function publish(manifest: { name: string; version: string }, dir: string, ageMinutes: number) {
  const tgz = `${manifest.name.replace("/", "-")}-${manifest.version}.tgz`
  writeFileSync(join(dir, "package.json"), JSON.stringify(manifest))
  execFileSync("tar", ["czf", join(packages, tgz), "--transform", "s,^\\.,package,", "-C", dir, "."])
  published.push({ name: manifest.name, version: manifest.version, manifest, tgz, ageMinutes })
}
const folder = (name: string) => {
  const dir = join(work, "src", name)
  mkdirSync(join(dir, "bin"), { recursive: true })
  return dir
}

async function buildPackages() {
  const target = TARGETS.find(t => t.os === "linux" && t.cpu === process.arch)
  if (!target) throw new Error(`no matomezu for ${process.arch}`)
  const other = { name: "other", version: "1.0.0" }
  publish(other, folder("other"), 3 * 24 * 60)
  for (const [version, age] of [
    [OLDER, 10 * 24 * 60],
    [OLD, 3 * 24 * 60],
    [NEW, 60],
  ] as const) {
    const cli = folder(`cli-${version}`)
    const exe = join(cli, "bin", "matomezu")
    const code = await goBuild({ out: exe, vcs: false, ldflags: `-s -w -X main.version=${version}`, stdio: "ignore" })
    if (code !== 0) throw new Error("go build failed")
    publish(platformPackageJson(target, version, statSync(exe).size), cli, age)
    const main = folder(`main-${version}`)
    writeFileSync(join(main, "bin", "matomezu.js"), binEntry)
    chmodSync(join(main, "bin", "matomezu.js"), 0o755)
    publish(mainPackageJson(version, [target]), main, age)
  }
  writeFileSync(join(packages, "published.json"), JSON.stringify(published))
}

const spawn = async (cmd: string[], env: Record<string, string> = {}, limitMs = LIMIT_MS) => {
  const p = Bun.spawn(cmd, {
    env: { ...process.env, ...env },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    timeout: limitMs,
    killSignal: "SIGKILL",
  })
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited])
  const stopped = p.signalCode === null ? "" : `\n(stopped after ${limitMs / 1000} seconds)`
  return { code, out: `${out}${err}${stopped}`.trim() }
}

// 作業フォルダだけを書けるようにしてから流す。書けないようにできなければ流さない
const CLOSED = `set -e
ip link set lo up
mount --bind "$1" "$1"
mount -o remount,bind,ro /
for m in $(findmnt -rno TARGET -t ext4,xfs,btrfs,tmpfs,9p,drvfs | grep -vxF -e / -e "$1"); do mount -o remount,bind,ro "$m" 2>/dev/null || true; done
mount --bind "$3" /tmp
if touch "$2" 2>/dev/null; then rm -f "$2"; echo "the home folder can still be written"; exit 2; fi
shift 3
exec "$@"`
const probe = join(process.env.HOME as string, `.settings-watch-${process.pid}`)

/** cmd を閉じた中で流す。tmp は中の /tmp。時間切れで止めると、中で動いている物も全部止まる */
const spawnClosed = (tmp: string, cmd: string[], env: Record<string, string>) => {
  mkdirSync(tmp, { recursive: true })
  const unshare = ["unshare", "-rnmpf", "--mount-proc", "--kill-child"]
  return spawn([...unshare, "sh", "-c", CLOSED, "sh", work, probe, tmp, ...cmd], env)
}

async function getTool(spec: string) {
  const dir = join(work, "tools", spec)
  const home = join(work, "tool-homes", spec)
  mkdirSync(dir, { recursive: true })
  mkdirSync(home, { recursive: true })
  const env = { HOME: home, npm_config_cache: join(home, ".npm") }
  const npm = join(dirname(node), "npm")
  const install = [npm, "install", "--ignore-scripts", "--prefix", dir, "--no-audit", "--no-fund", spec]
  let got = await spawn(install, env, GET_LIMIT_MS)
  for (let tries = 1; got.code !== 0 && tries < GET_TRIES; tries++) got = await spawn(install, env, GET_LIMIT_MS)
  if (got.code !== 0) throw new Error(`could not get ${spec}:\n${got.out}`)
  const built = await spawnClosed(join(home, "tmp"), [npm, "rebuild", "--prefix", dir], env)
  if (built.code !== 0) throw new Error(`could not set up ${spec}:\n${built.out}`)
}

const node = execFileSync("node", ["-p", "process.execPath"], { encoding: "utf8" }).trim()
const inside = resolve("scripts/settings-watch/inside.ts")
const runCase = (i: number) =>
  spawnClosed(join(work, "cases", String(i), "tmp"), [process.execPath, inside, work, String(i)], {
    SETTINGS_WATCH_NODE: node,
  })

const AT_ONCE = 7
let changed = 0
let unchecked = 0
try {
  await Promise.all([buildPackages(), ...[...new Set(CASES.map(c => c.tool.spec))].map(getTool)])
  const waiting = CASES.map((c, i) => ({ c, i }))
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let next = waiting.shift(); next; next = waiting.shift()) {
        const r = await runCase(next.i)
        const title = `${next.c.tool.name}, ${next.c.name}`
        if (r.code === 0) console.log(`ok: ${title} (${r.out})`)
        else {
          if (r.code === CHANGED_EXIT) changed++
          else unchecked++
          console.log(
            `${r.code === CHANGED_EXIT ? "FAILED" : "COULD NOT CHECK"}: ${title}\n${r.out.replace(/^/gm, "  ")}`,
          )
        }
      }
    }),
  )
} catch (e) {
  unchecked = CASES.length
  console.log(e instanceof Error ? e.message : String(e))
} finally {
  if (process.argv.includes("--keep")) console.log(`kept: ${work}`)
  else rmSync(work, { recursive: true, force: true })
}
if (changed > 0) console.log(`${changed} of ${CASES.length} cases failed`)
if (unchecked > 0) console.log(`${unchecked} of ${CASES.length} cases could not be checked`)
if (changed + unchecked > 0) process.exit(changed > 0 ? CHANGED_EXIT : 2)
console.log(`the settings stay the same in all ${CASES.length} cases`)
