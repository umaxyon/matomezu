import { afterEach, expect, test } from "bun:test"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join, relative } from "node:path"
import { type Package, publishAll } from "../../scripts/npm-pack/publish"
import { isAlreadyPublishedError } from "../../scripts/npm-pack/registry"

const REPO = join(import.meta.dir, "../..")
const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

// npm の代わりは、まだ何も出ていないレジストリのように答え（view は E404）、publish に渡されたフォルダを書き出す
function publishBuilt(out: (root: string) => string) {
  const root = mkdtempSync(join(tmpdir(), "matomezu-publish-"))
  roots.push(root)
  const published = join(root, "published")
  const bin = join(root, "bin")
  mkdirSync(bin)
  writeFileSync(
    join(bin, "npm"),
    `#!/bin/sh\ncase "$1" in\nview) echo "npm error code E404" >&2; exit 1 ;;\npublish) echo "$2" >>"${published}" ;;\nesac\n`,
  )
  chmodSync(join(bin, "npm"), 0o755)
  const npmrc = join(root, "publish.npmrc")
  writeFileSync(npmrc, "registry=http://127.0.0.1:1/\n")
  const p = Bun.spawnSync(
    [
      process.execPath,
      "scripts/npm-pack.ts",
      ...["--out", out(root), "--version", "0.9.1", "--built", "--target", "linux-x64", "--publish", npmrc],
    ],
    {
      cwd: REPO,
      env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` },
      stdout: "pipe",
      stderr: "pipe",
    },
  )
  return { root, code: p.exitCode, published: readFileSync(published, "utf8").trim().split("\n") }
}

test.skipIf(process.platform === "win32")(
  "--out が相対でも、publish には絶対のパスを渡す（npm は a/b の形を GitHub のリポジトリと読む）",
  () => {
    const r = publishBuilt(root => relative(REPO, join(root, "out")))
    expect(r.code).toBe(0)
    expect(r.published).toEqual(
      ["plugin-sdk", "cli-linux-x64", "matomezu", "opencode"].map(name => join(r.root, "out", name)),
    )
  },
)

const MINUTE = 60_000
const pkg = (name: string): Package => ({ dir: `/out/${name}`, name, version: "0.9.1" })
const SDK = pkg("@matomezu/plugin-sdk")
const CLI = pkg("@matomezu/cli-linux-x64")
const MAIN = pkg("matomezu")
const OPENCODE = pkg("matomezu-opencode")
const spec = (p: Package) => `${p.name}@${p.version}`

// 出してから届くまで時間のかかるレジストリ。時計は sleep でだけ進む。
// seenAt は版の情報が、servedAt は tgz が取れるようになる時刻（無ければ 0）。refuse は publish を断るときの文
function registry(o: {
  seenAt?: Record<string, number>
  servedAt?: Record<string, number>
  refuse?: Record<string, string>
  differ?: string[]
  latest?: boolean
}) {
  let now = 0
  const done: string[] = []
  const published = new Set<string>()
  const there = (s: string) => published.has(s) || isAlreadyPublishedError(o.refuse?.[s] ?? "")
  const run = publishAll({
    npm: cmd => {
      const s = cmd[1] as string
      const at = Math.max(o.seenAt?.[s] ?? 0, cmd[0] === "pack" ? (o.servedAt?.[s] ?? 0) : 0)
      if (!there(s) || now < at) return { ok: false, out: "", err: "npm error code E404" }
      if (cmd[0] === "pack") {
        // publishedSdk は、取った tgz を開く
        const to = cmd[cmd.indexOf("--pack-destination") + 1] as string
        mkdirSync(join(to, "package"))
        writeFileSync(join(to, "package", "package.json"), "{}")
        Bun.spawnSync(["tar", "czf", "p.tgz", "package"], { cwd: to })
      }
      return { ok: true, out: "0.9.1", err: "" }
    },
    publish: async dir => {
      const s = `${dir.slice("/out/".length)}@0.9.1`
      const err = o.refuse?.[s]
      if (err !== undefined) return { ok: false, err }
      published.add(s)
      done.push(`publish ${s}`)
      return { ok: true, err: "" }
    },
    moveLatest: async s => {
      done.push(`latest ${s} at ${now / MINUTE}`)
      return true
    },
    sdk: SDK,
    packages: [CLI, MAIN, OPENCODE],
    sdkDifferences: () => o.differ ?? [],
    latest: o.latest ?? true,
    wait: {
      intervalMs: MINUTE,
      limitMs: 60 * MINUTE,
      now: () => now,
      sleep: async ms => {
        now += ms
      },
    },
    log: () => {},
  })
  return { run, done, latest: () => done.filter(d => d.startsWith("latest")) }
}

const OVER = "npm error You cannot publish over the previously published versions: 0.9.1."

test("全部の tgz が取れてから latest を動かし、本体を最後に動かす", async () => {
  const r = registry({ seenAt: { [spec(OPENCODE)]: 3 * MINUTE }, servedAt: { [spec(CLI)]: 25 * MINUTE } })
  await r.run
  expect(r.latest()).toEqual([SDK, CLI, OPENCODE, MAIN].map(p => `latest ${spec(p)} at 25`))
})

test("上限まで待っても届かなければ、latest を 1 つも動かさずに、届いていない物を書いて止まる", async () => {
  const r = registry({ servedAt: { [spec(CLI)]: 61 * MINUTE } })
  const message = await r.run.then(
    () => "",
    (e: Error) => e.message,
  )
  expect(message).toContain(`${spec(CLI)}\nnpm error code E404`)
  expect(message).not.toContain(spec(MAIN))
  expect(r.latest()).toEqual([])
})

test("一部の OS だけを出すときは、待たず、latest を動かさない", async () => {
  const r = registry({ latest: false, servedAt: { [spec(CLI)]: 61 * MINUTE } })
  await r.run
  expect(r.done).toEqual([SDK, CLI, MAIN, OPENCODE].map(p => `publish ${spec(p)}`))
})

test("まだ見えない版を出し直して、もうあると断られたら、出し済みとして進む", async () => {
  const r = registry({ refuse: { [spec(CLI)]: OVER }, seenAt: { [spec(CLI)]: 5 * MINUTE } })
  await r.run
  expect(r.done).not.toContain(`publish ${spec(CLI)}`)
  expect(r.latest()).toContain(`latest ${spec(CLI)} at 5`)
})

test("ほかの理由で断られたら、そこで止まる", async () => {
  const r = registry({ refuse: { [spec(CLI)]: "npm error code E403\nnpm error 403 You do not have permission" } })
  await expect(r.run).rejects.toThrow(spec(CLI))
  expect(r.done).toEqual([`publish ${spec(SDK)}`])
})

test("もうあるプラグインSDK は、届くのを待って型を比べ、違えばほかを出さずに止まる", async () => {
  const o = { refuse: { [spec(SDK)]: OVER }, seenAt: { [spec(SDK)]: 5 * MINUTE } }
  const r = registry({ ...o, differ: ["index.d.ts"] })
  await expect(r.run).rejects.toThrow("index.d.ts")
  expect(r.done).toEqual([])
  const same = registry(o)
  await same.run
  expect(same.done).toContain(`publish ${spec(MAIN)}`)
})

test("同じ版がもうあると断られた文だけを、出し済みと見分ける", () => {
  expect(isAlreadyPublishedError(OVER)).toBe(true)
  expect(isAlreadyPublishedError("npm error 409 Conflict - this package is already present")).toBe(true)
  expect(isAlreadyPublishedError("npm error code E409\nnpm error Failed to save packument.")).toBe(false)
  expect(isAlreadyPublishedError("npm error code E403\nnpm error Forbidden")).toBe(false)
})
