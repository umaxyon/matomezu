// 利用者に配る npm のパッケージを作り、あれば内部の npm レジストリ（Verdaccio）に出す。
// bun scripts/npm-pack.ts --out <作る先のフォルダ> [--version <版>] [--publish <publish 用の .npmrc>] [--target linux-x64]...
// 版は、無ければ時刻から決める（内部のレジストリで試す版）。--publish を付けると、publish してから latest をその版にする。
// ただし --target で一部の OS だけを出すときは、dist-tag partial で出して latest を動かさない（入れるときは版を書く: npm install -g matomezu@<版>）。
// 実行ファイルは、画面（web/dist）を埋め込む（ビルドタグ embed）。
// 作る物: <out>/matomezu（本体。bin/matomezu.js と、Claude Code のプラグイン plugin/ と Codex のプラグイン codex-plugin/）と <out>/cli-<os>-<cpu>（OS ごとの実行ファイル）と <out>/opencode（opencode のプラグイン matomezu-opencode）。
import { chmodSync, cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import {
  binEntry,
  exeName,
  labVersion,
  mainPackageJson,
  OPENCODE_FILES,
  opencodePackageJson,
  platformPackageJson,
  platformPackageName,
  publishTags,
  TARGETS,
  withPluginVersion,
} from "./npm-pack/manifest"
import { stampPlugin } from "./plugin-stamp"

const arg = (name: string) => {
  const at = process.argv.indexOf(name)
  return at < 0 ? undefined : process.argv[at + 1]
}
const args = (name: string) => process.argv.flatMap((a, i) => (a === name ? [process.argv[i + 1]] : []))

const out = arg("--out")
if (!out) {
  console.error("--out <folder> is needed")
  process.exit(2)
}
const version = arg("--version") ?? labVersion(new Date())
const npmrc = arg("--publish")
const only = args("--target")
const targets = only.length === 0 ? TARGETS : TARGETS.filter(t => only.includes(`${t.os}-${t.cpu}`))

const run = async (cmd: string[], env: Record<string, string> = {}) => {
  const code = await Bun.spawn(cmd, { stdout: "inherit", stderr: "inherit", env: { ...process.env, ...env } }).exited
  if (code !== 0) process.exit(code)
}
const writeJson = (path: string, value: unknown) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`)

rmSync(out, { recursive: true, force: true })
await run(["bun", "run", "build"])
for (const t of targets) {
  const dir = join(out, `cli-${t.os}-${t.cpu}`)
  mkdirSync(join(dir, "bin"), { recursive: true })
  await run(
    [
      "go",
      "build",
      "-trimpath",
      "-tags",
      "embed",
      "-ldflags",
      `-s -w -X main.version=${version}`,
      "-o",
      join(dir, "bin", exeName(t)),
      "./cmd/matomezu",
    ],
    { CGO_ENABLED: "0", GOOS: t.goos, GOARCH: t.goarch },
  )
  writeJson(join(dir, "package.json"), platformPackageJson(t, version))
}
/** cpSync の filter: Go のパッケージのフォルダ（.go のファイルを持つ）とその中を写さない */
const notGoPackage = (src: string) =>
  !statSync(src).isDirectory() || !readdirSync(src).some(name => name.endsWith(".go"))
const main = join(out, "matomezu")
mkdirSync(join(main, "bin"), { recursive: true })
writeFileSync(join(main, "bin", "matomezu.js"), binEntry)
chmodSync(join(main, "bin", "matomezu.js"), 0o755)
// プラグイン。中の Go のパッケージ（.go のあるフォルダ）は本体の実行ファイルに組み込むので入れない
cpSync("clients/claude-code", join(main, "plugin"), { recursive: true, filter: notGoPackage })
// 会話が読み込んだプラグインの古さを見る印（本体の印は版）
stampPlugin(join(main, "plugin"), version)
cpSync("clients/codex", join(main, "codex-plugin"), { recursive: true, filter: notGoPackage })
for (const pluginJson of [
  join(main, "plugin", ".claude-plugin", "plugin.json"),
  join(main, "codex-plugin", ".codex-plugin", "plugin.json"),
])
  writeFileSync(pluginJson, withPluginVersion(readFileSync(pluginJson, "utf8"), version))
writeJson(join(main, "package.json"), mainPackageJson(version, targets))
const opencode = join(out, "opencode")
mkdirSync(opencode, { recursive: true })
for (const f of OPENCODE_FILES) cpSync(join("clients/opencode", f), join(opencode, f))
writeJson(join(opencode, "package.json"), opencodePackageJson(version))
console.log(`built ${version} in ${out}`)

if (npmrc) {
  const registry = readFileSync(npmrc, "utf8").match(/^registry=(.+)$/m)?.[1]
  if (!registry) throw new Error(`${npmrc} has no registry=`)
  const { tag, latest } = publishTags(targets)
  const publish = (dir: string) =>
    run(["npm", "publish", dir, "--userconfig", npmrc, "--registry", registry, "--tag", tag, "--access", "public"])
  for (const t of targets) await publish(join(out, `cli-${t.os}-${t.cpu}`))
  await publish(main)
  await publish(opencode)
  if (latest) {
    for (const name of ["matomezu", "matomezu-opencode", ...targets.map(platformPackageName)])
      await run([
        "npm",
        "dist-tag",
        "add",
        `${name}@${version}`,
        "latest",
        "--userconfig",
        npmrc,
        "--registry",
        registry,
      ])
    console.log(`published ${version} to ${registry} as latest`)
  } else {
    const names = targets.map(t => `${t.os}-${t.cpu}`).join(", ")
    console.log(`published ${version} to ${registry} as ${tag} (only ${names}; latest is not moved)`)
    console.log(`install it with: npm install -g matomezu@${version}`)
  }
}
