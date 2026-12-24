import { expect, test } from "bun:test"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BIN_DIR, binEntry, INSTALLED_NAME } from "../../scripts/npm-pack/manifest"

// 入れた後の形をまねる: <root>/node_modules/matomezu（入口と package.json）と、<root>/node_modules/@matomezu/cli-<os>-<cpu>/bin/matomezu（呼ばれ方を書き出す偽の実行ファイル。cli: false なら置かない）
const installed = (version: string, opts: { cli?: boolean; optionalDependencies?: Record<string, string> } = {}) => {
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
  }
  const home = join(root, "home")
  mkdirSync(home)
  return { entry: join(main, "bin", "matomezu.js"), home }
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

test("この OS の実行ファイルが版にはあるのに入っていなければ、入口は入らなかったと言い、同じ打ち方を添える", async () => {
  const { entry, home } = installed("1.0.0", { cli: false, optionalDependencies: { [pkg]: "1.0.0" } })
  const p = run(entry, home)
  const err = await new Response(p.stderr).text()
  expect(await p.exited).toBe(1)
  expect(err).toContain(`${pkg} is not installed`)
  expect(err).toContain("npm install -g matomezu@latest")
})
