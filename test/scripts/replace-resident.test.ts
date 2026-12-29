import { afterEach, expect, test } from "bun:test"
import { spawn } from "node:child_process"
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { replaceResident } from "../../scripts/main-rebuild"
import { runs } from "../../scripts/proc"

// 常駐の代わり: 鍵（lock）を取ってからポートを待ち受け、鍵を取られていれば終わる（本物と同じ）。SIGTERM で待ち受けをやめて鍵を放し、INTRUDER（bin か old）の本体で
// もう 1 つを起動してから終わる（AI の会話の matomezu が、常駐がいないと見て起動するのを写す）。起動した物の pid を started に書き足す
const RESIDENT = `
const { appendFileSync, readFileSync, rmSync, writeFileSync } = require("node:fs")
const { spawn } = require("node:child_process")
const { join } = require("node:path")
const home = process.env.MATOMEZU_HOME
appendFileSync(join(home, "started"), process.pid + "\\n")
try {
  writeFileSync(join(home, "lock"), "", { flag: "wx" })
} catch {
  process.exit(1)
}
process.stderr.write(readFileSync(join(home, "warning"), "utf8"))
const server = require("node:net").createServer()
server.on("error", () => process.exit(1))
// 入れ替えのあとの常駐は、late の中身の時間だけ遅れて待ち受ける（never なら待ち受けずに終わる）
const late = readFileSync(join(home, "late"), "utf8")
const first = readFileSync(join(home, "started"), "utf8").trim().split("\\n").length === 1
if (!first && late === "never") process.exit(1)
setTimeout(() => server.listen(Number(process.argv[2]), "127.0.0.1"), first ? 0 : Number(late))
process.on("SIGTERM", () => server.close(() => {
  rmSync(join(home, "lock"))
  const exe = readFileSync(join(home, "intruder"), "utf8")
  if (exe) spawn(exe, process.argv.slice(1), { argv0: process.argv0, detached: true, stdio: "ignore" }).unref()
  setTimeout(() => process.exit(0), 500)
}))
`

const freePort = () =>
  new Promise<number>(done => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const a = s.address()
      s.close(() => done(typeof a === "object" && a ? a.port : 0))
    })
  })

const homes: string[] = []

const pidsIn = (home: string) =>
  existsSync(join(home, "started")) ? readFileSync(join(home, "started"), "utf8").trim().split("\n").map(Number) : []

afterEach(() => {
  for (const home of homes.splice(0)) {
    for (const pid of pidsIn(home))
      try {
        process.kill(pid, "SIGKILL")
      } catch {}
    rmSync(home, { recursive: true, force: true })
  }
})

// 前の版の常駐を立てる。intruder は、止まるときに起動させる本体（none は起動しない・placed は置き場の本体・old は前の版の写し）。
// late は、入れ替えのあとの常駐が待ち受けるまでの時間（never は起動に失敗する）。
// logged は、入れ替えの前から server.log に在る中身。warning は、常駐が起動のときに標準エラーへ出す文
async function resident(
  intruder: "none" | "placed" | "old",
  late: number | "never" = 0,
  waits = { goneMs: 20_000, startMs: 30_000 },
  { logged = "", warning = "" } = {},
) {
  const home = mkdtempSync(join(tmpdir(), "matomezu-replace-"))
  homes.push(home)
  const bin = join(home, "matomezu")
  const script = join(home, "resident.cjs")
  const port = await freePort()
  copyFileSync(process.execPath, bin)
  copyFileSync(bin, join(home, "old"))
  writeFileSync(script, RESIDENT)
  writeFileSync(join(home, "intruder"), { none: "", placed: bin, old: join(home, "old") }[intruder])
  writeFileSync(join(home, "late"), String(late))
  writeFileSync(join(home, "server.log"), logged)
  writeFileSync(join(home, "warning"), warning)
  const first = spawn(bin, [script, String(port)], {
    cwd: home,
    env: { ...process.env, MATOMEZU_HOME: home },
    stdio: "ignore",
  })
  for (let i = 0; i < 100 && !(await answers(port)); i++) await Bun.sleep(50)
  const replaced = await replaceResident(home, `127.0.0.1:${port}`, {
    build: async out => {
      copyFileSync(process.execPath, out)
      return 0
    },
    wrap: cmd => cmd,
    ...waits,
  })
  return { ...replaced, bin, first: first.pid ?? 0 }
}

const answers = (port: number) =>
  Bun.connect({ hostname: "127.0.0.1", port, socket: { data() {} } }).then(
    s => {
      s.end()
      return true
    },
    () => false,
  )

const pidIn = (said: string) => Number(/pid (\d+)/.exec(said)?.[1])

// ss と /proc で常駐を見るので Linux だけ
const linux = process.platform === "linux" && Bun.which("ss") !== null

test.skipIf(!linux)(
  "常駐を、置いた新しい本体で入れ替える",
  async () => {
    const r = await resident("none")
    expect(r.said).toStartWith("常駐を入れ替えた")
    expect(r.placed).toBe(true)
    expect(pidIn(r.said)).not.toBe(r.first)
    expect(runs(pidIn(r.said), r.bin)).toBe(true)
  },
  60_000,
)

test.skipIf(!linux)(
  "止めた隙にほかのプロセスが置き場の本体で起動しても、新しい版が立つ",
  async () => {
    const r = await resident("placed")
    expect(r.said).toStartWith("常駐を入れ替えた")
    expect(runs(pidIn(r.said), r.bin)).toBe(true)
  },
  60_000,
)

test.skipIf(!linux)(
  "立った常駐がいつも古い版なら、入れ替えたことにしない",
  async () => {
    const r = await resident("old")
    expect(r.said).toContain("新しい版で起動しなかった")
  },
  60_000,
)

test.skipIf(!linux)(
  "起動が遅れても、プロセスが動いている間は待ち、入れ替えたと言う",
  async () => {
    const r = await resident("none", 4_000, { goneMs: 2_500, startMs: 30_000 })
    expect(r.said).toStartWith("常駐を入れ替えた")
  },
  60_000,
)

test.skipIf(!linux)(
  "常駐が起動に失敗したら、起動しないと言う",
  async () => {
    const r = await resident("none", "never", { goneMs: 2_500, startMs: 30_000 })
    expect(r.said).toStartWith("常駐が起動しない")
  },
  60_000,
)

test.skipIf(!linux)(
  "待つ時間を過ぎても動いている常駐は、起動しないと言わない",
  async () => {
    const r = await resident("none", 10_000, { goneMs: 20_000, startMs: 3_000 })
    expect(r.said).toStartWith("常駐の起動がまだ終わらない")
  },
  60_000,
)

test.skipIf(!linux)(
  "止めた隙に起動した古い版の常駐が遅れても、起動しないと言わない",
  async () => {
    const r = await resident("old", 4_000, { goneMs: 2_500, startMs: 30_000 })
    expect(r.said).toContain("新しい版で起動しなかった")
  },
  60_000,
)

const NOT_ADDED = "plugin /p is not added: broken\n"

test.skipIf(!linux)(
  "前からのログに日本語があっても、起動で出た「is not added」を知らせる",
  async () => {
    const r = await resident("none", 0, undefined, { logged: "常駐を起動した\n".repeat(50), warning: NOT_ADDED })
    expect(r.said).toContain("「is not added」がある")
  },
  60_000,
)

test.skipIf(!linux)(
  "入れ替えの前に出た「is not added」は知らせない",
  async () => {
    const r = await resident("none", 0, undefined, { logged: `常駐を起動した\n${NOT_ADDED}` })
    expect(r.said).toStartWith("常駐を入れ替えた")
  },
  60_000,
)
