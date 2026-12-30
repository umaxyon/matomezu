import { afterEach, expect, test } from "bun:test"
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const SCRIPT = join(import.meta.dir, "../..", "scripts/npm-lab.sh")
const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

// 試しの環境 t を持つホームを作り、down を流す。環境の matomezu の代わりは、呼ばれ方と環境変数を書き出して exit で終わる。
// PATH には asdf を入れず、node は実体が別の所に在る link にする
function down(exit: number) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "matomezu-lab-")))
  roots.push(root)
  const lab = join(root, "matomezu-lab", "run", "t")
  const called = join(root, "called")
  for (const dir of [join(lab, "npm", "bin"), join(root, "bin"), join(root, "node")])
    mkdirSync(dir, { recursive: true })
  const bin = join(lab, "npm", "bin", "matomezu")
  writeFileSync(bin, `#!/bin/sh\n{ echo "args=$*"; echo "cwd=$(pwd)"; env; } >"${called}"\nexit ${exit}\n`)
  chmodSync(bin, 0o755)
  writeFileSync(join(root, "node", "node"), "#!/bin/sh\n")
  chmodSync(join(root, "node", "node"), 0o755)
  symlinkSync(join(root, "node", "node"), join(root, "bin", "node"))
  const p = Bun.spawnSync(["/bin/bash", SCRIPT, "down", "t"], {
    env: {
      HOME: root,
      PATH: `${join(root, "bin")}:/usr/bin:/bin`,
      MATOMEZU_HOME: join(root, "other"),
      MATOMEZU_X: "1",
    },
    stdout: "pipe",
    stderr: "pipe",
  })
  return { root, lab, code: p.exitCode, stderr: p.stderr.toString(), called: readFileSync(called, "utf8").split("\n") }
}

test.skipIf(process.platform === "win32")(
  "down は、端末の MATOMEZU_HOME でなく環境の常駐を止め、フォルダを消す",
  () => {
    const r = down(0)
    expect(r.code).toBe(0)
    expect(r.called).toContain("args=stop")
    expect(r.called).toContain(`HOME=${join(r.lab, "home")}`)
    expect(r.called).toContain(`cwd=${r.lab}`)
    expect(r.called.filter(l => l.startsWith("MATOMEZU_"))).toEqual([])
    expect(r.called).toContain(`PATH=${join(r.root, "node")}:/usr/bin:/bin`)
    expect(existsSync(r.lab)).toBe(false)
  },
)

test.skipIf(process.platform === "win32")("down は、常駐を止められなければ、フォルダを残して失敗で終わる", () => {
  const r = down(1)
  expect(r.code).toBe(1)
  expect(r.stderr).toContain("could not stop")
  expect(existsSync(r.lab)).toBe(true)
})
