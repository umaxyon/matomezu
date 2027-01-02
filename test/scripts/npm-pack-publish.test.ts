import { afterEach, expect, test } from "bun:test"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join, relative } from "node:path"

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
