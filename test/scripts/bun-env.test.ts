import { afterAll, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { envPerFolder } from "../../scripts/bun-env"
import { runFull } from "../../scripts/merge-queue"

const root = mkdtempSync(join(tmpdir(), "matomezu-bun-env-"))
afterAll(() => rmSync(root, { recursive: true, force: true }))

// asdf の作り物: 版ごとの bun は自分の版を、shims の bun は動かしたフォルダの .tool-versions の版を答える
const asdf = join(root, "asdf")
const exe = (dir: string, body: string) => {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "bun"), `#!/bin/sh\n${body}\n`)
  chmodSync(join(dir, "bun"), 0o755)
  return dir
}
const old = exe(join(asdf, "installs", "bun", "1.0.0", "bin"), "echo 1.0.0")
const shims = exe(join(asdf, "shims"), "cut -d' ' -f2 .tool-versions")
const folder = join(root, "folder")
mkdirSync(folder)
writeFileSync(join(folder, ".tool-versions"), "bun 2.0.0\n")
const rest = ["/usr/bin", "/bin"]
const pathOf = (...dirs: string[]) => ({ PATH: dirs.join(delimiter) })

test("asdf の bun から呼ぶ子の PATH は、起動した版の置き場だけを除く", () => {
  const env = { ...pathOf(old, shims, ...rest), HOME: "/h" }
  expect(envPerFolder(env, join(old, "bun"))).toEqual({ ...pathOf(shims, ...rest), HOME: "/h" })
})

test("asdf の bun でないか、PATH に shims の bun が無ければ、何も変えない", () => {
  const own = exe(join(root, "home", ".bun", "bin"), "echo 1.0.0")
  const plain = pathOf(own, shims, ...rest)
  expect(envPerFolder(plain, join(own, "bun"))).toBe(plain)
  const noShims = pathOf(old, ...rest)
  expect(envPerFolder(noShims, join(old, "bun"))).toBe(noShims)
  const other = join(root, "other")
  const bin = exe(join(other, "installs", "bun", "1.0.0", "bin"), "echo 1.0.0")
  const emptyShims = pathOf(bin, join(other, "shims"), ...rest)
  expect(envPerFolder(emptyShims, join(bin, "bun"))).toBe(emptyShims)
})

// 作り物は sh の実行ファイル
test.skipIf(process.platform === "win32")("子の bun は、動かしたフォルダの .tool-versions の版になる", () => {
  const env = pathOf(old, shims, ...rest)
  const version = (e: NodeJS.ProcessEnv) =>
    spawnSync("sh", ["-c", "bun --version"], { cwd: folder, env: e, encoding: "utf8" }).stdout.trim()
  expect(version(env)).toBe("1.0.0")
  expect(version(envPerFolder(env, join(old, "bun")))).toBe("2.0.0")
})

test.skipIf(process.platform === "win32")(
  "runFull の子は、envPerFolder の PATH と、足した環境変数を受ける",
  async () => {
    const log = join(root, "run.log")
    await runFull(["sh", "-c", 'echo "$PATH|$ADDED"'], folder, log, { ADDED: "yes" })
    expect(readFileSync(log, "utf8").trim()).toBe(`${envPerFolder().PATH}|yes`)
  },
)
