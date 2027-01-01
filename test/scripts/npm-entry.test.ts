import { expect, test } from "bun:test"
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BIN_DIR, binEntry, INSTALLED_NAME } from "../../scripts/npm-pack/manifest"

// 入れた後の形をまねる: <root>/node_modules/matomezu（入口と package.json）と、<root>/node_modules/@matomezu/cli-<os>-<cpu>/bin/matomezu（呼ばれ方を書き出す偽の実行ファイル。cli: false なら置かない）。cliJson は、実行ファイルのパッケージの package.json（大きさを受けて作る。無ければ版だけ）
const installed = (
  version: string,
  opts: { cli?: boolean; optionalDependencies?: Record<string, string>; cliJson?: (size: number) => object } = {},
) => {
  const root = mkdtempSync(join(tmpdir(), "matomezu-entry-"))
  const main = join(root, "node_modules", "matomezu")
  mkdirSync(join(main, "bin"), { recursive: true })
  writeFileSync(join(main, "bin", "matomezu.js"), binEntry)
  writeFileSync(
    join(main, "package.json"),
    JSON.stringify({ name: "matomezu", version, optionalDependencies: opts.optionalDependencies }),
  )
  if (opts.cli !== false) {
    const cli = join(root, "node_modules", "@matomezu", `cli-${process.platform}-${process.arch}`, "bin")
    mkdirSync(cli, { recursive: true })
    writeFileSync(join(cli, "matomezu"), `#!/bin/sh\necho "$0 $*"\n`)
    chmodSync(join(cli, "matomezu"), 0o755)
    const json = opts.cliJson?.(statSync(join(cli, "matomezu")).size) ?? { version }
    writeFileSync(join(cli, "..", "package.json"), JSON.stringify(json))
  }
  const home = join(root, "home")
  mkdirSync(home)
  return {
    entry: join(main, "bin", "matomezu.js"),
    home,
    modules: join(root, "node_modules"),
    inPackage: join(root, "node_modules", "@matomezu", `cli-${process.platform}-${process.arch}`, "bin", "matomezu"),
    copied: join(home, ...BIN_DIR, version, "matomezu"),
  }
}

// node の実体は、HOME を替える前に引く（asdf のような版の切り替えの shim は、HOME の下の設定を読んで実体を探すため、替えた HOME では動かない）
const nodeBin = Bun.spawnSync(["node", "-p", "process.execPath"]).stdout.toString().trim()

const run = (entry: string, home: string) =>
  Bun.spawn([nodeBin, entry, "version"], { env: { ...process.env, HOME: home }, stdout: "pipe", stderr: "pipe" })

test("入口は実行ファイルを版ごとの置き場に写してそこから動かし、今入っている版の印を書く", async () => {
  if (process.platform === "win32") return
  const { entry, home } = installed("1.2.3")
  const p = run(entry, home)
  const out = await new Response(p.stdout).text()
  expect(await p.exited).toBe(0)
  const copied = join(home, ...BIN_DIR, "1.2.3", "matomezu")
  expect(out.trim()).toBe(`${copied} version`)
  expect(JSON.parse(readFileSync(join(home, ...BIN_DIR, INSTALLED_NAME), "utf8"))).toEqual({
    version: "1.2.3",
    exe: copied,
  })
})

test("入口が同時に何本動いても、どれも写した物を最後まで動かす", async () => {
  if (process.platform === "win32") return
  const { entry, home } = installed("2.0.0")
  const ps = Array.from({ length: 8 }, () => run(entry, home))
  const outs = await Promise.all(ps.map(p => new Response(p.stdout).text()))
  expect(await Promise.all(ps.map(p => p.exited))).toEqual(ps.map(() => 0))
  const copied = join(home, ...BIN_DIR, "2.0.0", "matomezu")
  for (const o of outs) expect(o.trim()).toBe(`${copied} version`)
})

test("入口が先に作る保管庫フォルダは、本人だけの権限になる", async () => {
  if (process.platform === "win32") return
  const { entry, home } = installed("1.0.0")
  const was = process.umask(0o022)
  try {
    expect(await run(entry, home).exited).toBe(0)
  } finally {
    process.umask(was)
  }
  expect(statSync(join(home, BIN_DIR[0]!)).mode & 0o777).toBe(0o700)
})

const pkg = `@matomezu/cli-${process.platform}-${process.arch}`

test("この OS の実行ファイルが入っていない版が入ると、入口はそう言い、latest を入れ直す打ち方を添える", async () => {
  const { entry, home } = installed("0.0.0-lab.1", {
    cli: false,
    optionalDependencies: { "@matomezu/cli-other-os": "0.0.0-lab.1" },
  })
  const p = run(entry, home)
  const err = await new Response(p.stderr).text()
  expect(await p.exited).toBe(1)
  expect(err).toContain(`matomezu 0.0.0-lab.1 has no executable for ${process.platform}-${process.arch}`)
  expect(err).toContain("npm install -g matomezu@latest")
})

test("この OS の実行ファイルが版にはあるのに入っていなければ、入口は入らなかったと言い、待ち時間から外す物と、その版を入れ直す打ち方を添える", async () => {
  const { entry, home } = installed("1.0.0", { cli: false, optionalDependencies: { [pkg]: "1.0.0" } })
  const p = run(entry, home)
  const err = await new Response(p.stderr).text()
  expect(await p.exited).toBe(1)
  expect(err).toContain(`${pkg} is not installed`)
  expect(err).toEndWith(
    `If you set a waiting time for new versions, exclude ${pkg} from it as well as matomezu.\nmatomezu: install it again with: npm install -g matomezu@1.0.0\n`,
  )
})

// 入れる途中で止まると、実行ファイルが途中までのことがある。大きさは、実行ファイルのパッケージの package.json にある
const whole = { cliJson: (executableSize: number) => ({ version: "1.0.0", executableSize }) }
const incomplete = "matomezu: the installation is incomplete. To repair it, run: npm install -g matomezu@1.0.0\n"

const ended = async (entry: string, home: string) => {
  const p = run(entry, home)
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited])
  return { out: out.trim(), err, code }
}

test("写した実行ファイルが途中までなら、入口はパッケージの物を写し直す", async () => {
  if (process.platform === "win32") return
  const { entry, home, copied } = installed("1.0.0", whole)
  await ended(entry, home)
  truncateSync(copied, 5)
  expect(await ended(entry, home)).toEqual({ out: `${copied} version`, err: "", code: 0 })
})

test("パッケージの実行ファイルが途中まででも、写した物がそろっていれば、入口はそれを動かす", async () => {
  if (process.platform === "win32") return
  const { entry, home, copied, inPackage } = installed("1.0.0", whole)
  await ended(entry, home)
  truncateSync(inPackage, 5)
  expect(await ended(entry, home)).toEqual({ out: `${copied} version`, err: "", code: 0 })
})

test("そろった実行ファイルがどこにも無ければ、入口は写さず動かさず、入れ直すコマンドを見せる", async () => {
  if (process.platform === "win32") return
  const { entry, home, copied, inPackage } = installed("1.0.0", whole)
  truncateSync(inPackage, 5)
  expect(await ended(entry, home)).toEqual({ out: "", err: incomplete, code: 1 })
  expect(existsSync(copied)).toBe(false)
})

test("実行ファイルのパッケージの版が本体と違うか、package.json が無ければ、入口はその実行ファイルを写さない", async () => {
  if (process.platform === "win32") return
  const other = installed("1.0.0", { cliJson: executableSize => ({ version: "0.9.0", executableSize }) })
  expect(await ended(other.entry, other.home)).toEqual({ out: "", err: incomplete, code: 1 })
  const without = installed("1.0.0", whole)
  rmSync(join(without.inPackage, "..", "..", "package.json"))
  expect(await ended(without.entry, without.home)).toEqual({ out: "", err: incomplete, code: 1 })
})

test("写せないときも、入口は途中までの実行ファイルをパッケージから動かさない", async () => {
  if (process.platform === "win32") return
  const { entry, home, inPackage } = installed("1.0.0", whole)
  writeFileSync(join(home, BIN_DIR[0]!), "")
  expect((await ended(entry, home)).out).toBe(`${inPackage} version`)
  truncateSync(inPackage, 5)
  expect(await ended(entry, home)).toMatchObject({ out: "", code: 1 })
})

test("止まった npm の残りがあれば、入口は消すフォルダと入れ直すコマンドを見せ、自分では消さない", async () => {
  if (process.platform === "win32") return
  const { entry, home, modules, inPackage } = installed("1.0.0", whole)
  const left = join(modules, ".matomezu-AbCd1234")
  mkdirSync(left)
  expect((await ended(entry, home)).err).toBe("")
  truncateSync(inPackage, 5)
  rmSync(join(home, BIN_DIR[0]!), { recursive: true })
  const told = `matomezu: a stopped npm install left a folder that blocks the next one. To repair it:
  1. Delete this folder: ${left}
  2. Run: npm install -g matomezu@1.0.0
`
  expect(await ended(entry, home)).toEqual({ out: "", err: told, code: 1 })
  rmSync(inPackage)
  // 版にこの OS の実行ファイルが無いときは、同じ版を入れ直しても直らない
  const gone = await ended(entry, home)
  expect(gone.err).toEndWith(told.replace("matomezu@1.0.0", "matomezu@latest"))
  expect(gone.code).toBe(1)
  expect(existsSync(left)).toBe(true)
})

test("実行ファイルを起動できなければ、入口は場所と訳を見せる", async () => {
  if (process.platform === "win32") return
  const { entry, home, copied } = installed("1.0.0", whole)
  await ended(entry, home)
  chmodSync(copied, 0o644)
  const p = await ended(entry, home)
  expect(p.err).toStartWith(`matomezu: could not start ${copied}: `)
  expect(p.code).toBe(1)
})
