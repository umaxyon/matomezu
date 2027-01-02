// 利用者に配る npm のパッケージを作り、あれば内部の npm レジストリ（Verdaccio）に出す。
// bun scripts/npm-pack.ts --out <作る先のフォルダ> [--version <版>] [--publish <publish 用の .npmrc>] [--built] [--target linux-x64]...
// 版は、無ければ時刻から決める（内部のレジストリで試す版）。--publish を付けると、全部を dist-tag lab（版を決めた回は next）で publish してから latest をその版にする。
// 同じ版がもうあるパッケージは出さずに進むので、途中で落ちた回は同じ版で流し直せる。
// ただし --target で一部の OS だけを出すときは、dist-tag partial で出して latest を動かさない（入れるときは版を書く: npm install -g matomezu@<版>）。
// 実行ファイルは、画面（web/dist）を埋め込む（ビルドタグ embed）。
// 作る物: <out>/matomezu（本体。bin/matomezu.js と README.md（npm-pack/readme.ts）と、Claude Code のプラグイン plugin/ と Codex のプラグイン codex-plugin/ と Antigravity のプラグイン antigravity-plugin/ と Grok Build のプラグイン grok-plugin/ と Muse Code のプラグイン muse-plugin/）と <out>/cli-<os>-<cpu>（OS ごとの実行ファイル）と <out>/opencode（opencode のプラグイン matomezu-opencode）と
// <out>/plugin-sdk（開発者プロジェクトに配る @matomezu/plugin-sdk。scripts/plugin-sdk.ts）。
import { chmodSync, cpSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { goBuild } from "./go-build"
import { bundledPackages, writeLicenses } from "./npm-pack/licenses"
import {
  binEntry,
  exeName,
  labPluginSdkVersion,
  labVersion,
  mainPackageJson,
  OPENCODE_FILES,
  opencodePackageJson,
  PLUGIN_DIRS,
  PLUGIN_SDK_NAME,
  platformPackageJson,
  platformPackageName,
  publishTags,
  selectTargets,
  withPluginVersion,
} from "./npm-pack/manifest"
import { buildNpmReadme, readmeRef } from "./npm-pack/readme"
import { isPublished, npmAt, publishedSdk } from "./npm-pack/registry"
import { notGoPackage } from "./plugin-copy"
import { buildPluginSdk, pluginApiVersion, sdkDifferences } from "./plugin-sdk"
import { stampPlugin, withContentVersion } from "./plugin-stamp"

const arg = (name: string) => {
  const at = process.argv.indexOf(name)
  return at < 0 ? undefined : process.argv[at + 1]
}
const args = (name: string) => process.argv.flatMap((a, i) => (a === name ? [process.argv[i + 1] ?? ""] : []))

const outArg = arg("--out")
if (!outArg) {
  console.error("--out <folder> is needed")
  process.exit(2)
}
// 絶対のパスにする: npm publish は、a/b の形の相対のパスを GitHub のリポジトリと読む
const out = resolve(outArg)
if (process.argv.includes("--built") && !arg("--version")) {
  console.error("--built needs --version (the version the packages in --out were made with)")
  process.exit(2)
}
const now = new Date()
const version = arg("--version") ?? labVersion(now)
// 開発者プロジェクトに配るパッケージの版: 版を決めて出す回は API の版、試しの回は時刻入り
const sdkVersion = arg("--version") ? pluginApiVersion() : labPluginSdkVersion(pluginApiVersion(), now)
const npmrc = arg("--publish")
const targets = selectTargets(args("--target"))

// stdin も渡す: npm は、stdin が端末でないと二段階認証を聞かずに失敗する
const run = async (cmd: string[], env: Record<string, string> = {}) => {
  const code = await Bun.spawn(cmd, { stdio: ["inherit", "inherit", "inherit"], env: { ...process.env, ...env } })
    .exited
  if (code !== 0) process.exit(code)
}
const writeJson = (path: string, value: unknown) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`)

const main = join(out, "matomezu")
const opencode = join(out, "opencode")
const sdk = join(out, "plugin-sdk")
// --built: out に同じ版で作ってある物を作り直さずに出す（GitHub Actions で、作って確かめた物をそのまま出す）
if (!process.argv.includes("--built")) {
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  const web = resolve(out, "web.json")
  await run(["bun", "run", "build"], { MATOMEZU_WEB_METAFILE: web })
  // リポジトリに入っているエンジンと同じ出力のビルド記録を取る。
  const engine = resolve(out, "engine.js")
  const meta = resolve(out, "engine.json")
  const cmd = JSON.parse(readFileSync("package.json", "utf8")).scripts["build:engine"].split(" ")
  cmd[cmd.indexOf("--outfile") + 1] = engine
  await run([...cmd, `--metafile=${meta}`], { NODE_ENV: "production" })
  if (!readFileSync(engine).equals(readFileSync("internal/engine/engine.js")))
    throw new Error("Run bun run build:engine")
  const packages = bundledPackages([web, meta])
  for (const path of [web, meta, engine]) rmSync(path)
  for (const t of targets) {
    const dir = join(out, `cli-${t.os}-${t.cpu}`)
    mkdirSync(join(dir, "bin"), { recursive: true })
    const built = await goBuild({
      out: join(dir, "bin", exeName(t)),
      trimpath: true,
      tags: ["embed"],
      ldflags: `-s -w -X main.version=${version}`,
      goos: t.goos,
      goarch: t.goarch,
    })
    if (built !== 0) process.exit(built)
    writeLicenses(dir, packages, t)
    writeJson(join(dir, "package.json"), platformPackageJson(t, version, statSync(join(dir, "bin", exeName(t))).size))
  }
  mkdirSync(join(main, "bin"), { recursive: true })
  writeFileSync(join(main, "bin", "matomezu.js"), binEntry)
  chmodSync(join(main, "bin", "matomezu.js"), 0o755)
  // プラグイン。中の Go のパッケージ（.go のあるフォルダ）は本体の実行ファイルに組み込むので入れない
  cpSync("clients/claude-code", join(main, "plugin"), { recursive: true, filter: notGoPackage })
  // 会話が読み込んだプラグインの古さを見る印（本体の印は版）
  stampPlugin(join(main, "plugin"), version)
  cpSync("clients/codex", join(main, "codex-plugin"), { recursive: true, filter: notGoPackage })
  cpSync("clients/antigravity", join(main, "antigravity-plugin"), { recursive: true, filter: notGoPackage })
  cpSync("clients/grok", join(main, "grok-plugin"), { recursive: true, filter: notGoPackage })
  cpSync("clients/muse", join(main, "muse-plugin"), { recursive: true, filter: notGoPackage })
  for (const pluginJson of [
    join(main, "plugin", ".claude-plugin", "plugin.json"),
    join(main, "antigravity-plugin", "plugin.json"),
    join(main, "grok-plugin", "plugin.json"),
    join(main, "muse-plugin", ".claude-plugin", "plugin.json"),
  ])
    writeFileSync(pluginJson, withPluginVersion(readFileSync(pluginJson, "utf8"), version))
  const codexPlugin = join(main, "codex-plugin")
  const codexManifest = ".codex-plugin/plugin.json"
  writeFileSync(join(codexPlugin, codexManifest), withContentVersion(codexPlugin, codexManifest))
  writeLicenses(main)
  writeFileSync(join(main, "README.md"), buildNpmReadme(readmeRef(arg("--version"))))
  writeJson(join(main, "package.json"), mainPackageJson(version, targets))
  for (const t of targets.filter(t => t.os === "win32"))
    for (const d of PLUGIN_DIRS) cpSync(join(main, d), join(out, `cli-${t.os}-${t.cpu}`, d), { recursive: true })
  mkdirSync(opencode, { recursive: true })
  for (const f of OPENCODE_FILES) cpSync(join("clients/opencode", f), join(opencode, f))
  writeLicenses(opencode)
  writeJson(join(opencode, "package.json"), opencodePackageJson(version))
  await buildPluginSdk(sdk, sdkVersion)
  console.log(`built ${version} in ${out} (${PLUGIN_SDK_NAME} ${sdkVersion})`)
}

if (npmrc) {
  const registry = readFileSync(npmrc, "utf8").match(/^registry=(.+)$/m)?.[1]
  if (!registry) throw new Error(`${npmrc} has no registry=`)
  const { tag, latest } = publishTags(targets, arg("--version") !== undefined)
  const npm = npmAt(registry, npmrc)
  // 同じ版がもうある物は出さずに進む（npm は同じ版を出し直せない。途中で落ちた回を、同じ版で流し直せる）
  const publish = async (dir: string, name: string, v: string) => {
    if (isPublished(npm, `${name}@${v}`)) {
      console.log(`${name}@${v} is already published, so it is not published again`)
      return
    }
    await run([
      "npm",
      "publish",
      dir,
      "--userconfig",
      npmrc,
      "--registry",
      registry,
      "--tag",
      tag,
      "--access",
      "public",
    ])
  }
  // プラグインSDK を先に出す。同じ版がもうあれば、型が同じなら出さずに進み、違えば何も出さずに止める
  const published = publishedSdk(npm, sdkVersion)
  if (!published) await publish(sdk, PLUGIN_SDK_NAME, sdkVersion)
  else {
    const differ = sdkDifferences(published, sdk)
    if (differ.length > 0) {
      console.error(
        `${PLUGIN_SDK_NAME} ${sdkVersion} is already published with other types or ids: raise the plugin API version (internal/plugin/api-version.txt). Differ:\n  ${differ.join("\n  ")}`,
      )
      process.exit(1)
    }
    console.log(
      `${PLUGIN_SDK_NAME} ${sdkVersion} is already published with the same types, so it is not published again`,
    )
  }
  for (const t of targets) await publish(join(out, `cli-${t.os}-${t.cpu}`), platformPackageName(t), version)
  await publish(main, "matomezu", version)
  await publish(opencode, "matomezu-opencode", version)
  if (latest) {
    for (const [name, v] of [
      ["matomezu", version],
      ["matomezu-opencode", version],
      [PLUGIN_SDK_NAME, sdkVersion],
      ...targets.map(t => [platformPackageName(t), version]),
    ])
      await run(["npm", "dist-tag", "add", `${name}@${v}`, "latest", "--userconfig", npmrc, "--registry", registry])
    console.log(`published ${version} to ${registry} as latest`)
  } else {
    const names = targets.map(t => `${t.os}-${t.cpu}`).join(", ")
    console.log(`published ${version} to ${registry} as ${tag} (only ${names}; latest is not moved)`)
    console.log(`install it with: npm install -g matomezu@${version}`)
  }
}
