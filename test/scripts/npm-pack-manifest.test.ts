import { expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, posix } from "node:path"
import {
  binEntry,
  labPluginSdkVersion,
  labVersion,
  mainPackageJson,
  OPENCODE_FILES,
  opencodePackageJson,
  PLUGIN_SDK_DEPENDENCIES,
  PLUGIN_SDK_ENTRIES,
  PLUGIN_SDK_NAME,
  PLUGIN_SDK_PEERS,
  platformPackageJson,
  platformPackageName,
  pluginSdkPackageJson,
  publishTags,
  REPOSITORY,
  selectTargets,
  TARGETS,
  withPluginVersion,
} from "../../scripts/npm-pack/manifest"

test("内部のレジストリで試す版は、時刻から決まり、利用者向けの版（latest）と区別できる", () => {
  expect(labVersion(new Date("2026-11-14T10:20:30Z"))).toBe("0.0.0-lab.261114102030")
  expect(labVersion(new Date("2026-11-14T10:20:31Z"))).not.toBe(labVersion(new Date("2026-11-14T10:20:30Z")))
})

test("本体は、実行ファイルのパッケージを全部、同じ版で optionalDependencies に持つ", () => {
  const main = mainPackageJson("1.2.3")
  expect(main.license).toBe("Apache-2.0")
  expect(main.files).toEqual(expect.arrayContaining(["LICENSE", "NOTICE"]))
  expect(Object.keys(main.optionalDependencies)).toEqual(TARGETS.map(platformPackageName))
  expect(new Set(Object.values(main.optionalDependencies))).toEqual(new Set(["1.2.3"]))
  expect(main.files).toContain("plugin")
  expect(main.files).toContain("codex-plugin")
  expect(main.files).toContain("antigravity-plugin")
  expect(main.files).toContain("grok-plugin")
  expect(main.files).toContain("muse-plugin")
})

test("実行ファイルのパッケージは、その OS と CPU のときだけ入る", () => {
  const t = TARGETS.find(x => x.os === "win32")
  if (!t) throw new Error("no win32")
  expect(platformPackageJson(t, "1.2.3", 7)).toMatchObject({
    name: "@matomezu/cli-win32-x64",
    os: ["win32"],
    cpu: ["x64"],
    executableSize: 7,
  })
})

test("Windows の実行ファイルのパッケージだけが、AI のプラグインも持つ（install.ps1 はこれだけを取る）", () => {
  for (const t of TARGETS) {
    expect(platformPackageJson(t, "1.2.3", 7).license).toBe("Apache-2.0")
    expect(platformPackageJson(t, "1.2.3", 7).files).toEqual([
      "bin",
      ...(t.os === "win32" ? ["plugin", "codex-plugin", "antigravity-plugin", "grok-plugin", "muse-plugin"] : []),
      "LICENSE",
      "NOTICE",
      "THIRD-PARTY.txt",
    ])
  }
})

test("プラグインの版を本体の版に書き換える", () => {
  const out = withPluginVersion('{"name":"matomezu","version":"0.1.0"}', "9.9.9")
  expect(JSON.parse(out)).toEqual({ name: "matomezu", version: "9.9.9" })
})

test("入口は、親をたどるときに飛ばす入口として、自分のプロセス id を実行ファイルに環境変数で伝える", () => {
  expect(binEntry).toContain("MATOMEZU_ENTRY_PID: String(process.pid)")
})

test("入口は、本体のパッケージのフォルダ（プラグインの置き場所）を実行ファイルに環境変数で伝える", () => {
  expect(binEntry).toContain(`MATOMEZU_PACKAGE_DIR: path.join(__dirname, "..")`)
})

test.skipIf(process.platform === "win32")(
  "入口は、Ctrl+C のあとも実行ファイルの終わりを待ち、その終わりの値（シグナルなら 128 + 番号）で終わる",
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "matomezu-entry-"))
    try {
      const cli = join(dir, `node_modules/@matomezu/cli-${process.platform}-${process.arch}`)
      const entry = join(dir, "node_modules/matomezu/bin/matomezu.js")
      mkdirSync(join(cli, "bin"), { recursive: true })
      mkdirSync(dirname(entry), { recursive: true })
      for (const p of [cli, join(dir, "node_modules/matomezu")])
        writeFileSync(join(p, "package.json"), '{"version":"0.0.1"}')
      writeFileSync(entry, binEntry)
      writeFileSync(
        join(cli, "bin/matomezu"),
        '#!/bin/sh\n[ "$1" = term ] && kill -TERM $$\ntrap "sleep 0.3; exit 5" INT\necho ready\nwhile :; do sleep 0.05; done\n',
        { mode: 0o755 },
      )
      const run = (arg: string) =>
        Bun.spawn(["node", entry, arg], { env: { ...process.env, HOME: dir }, stdout: "pipe", detached: true })
      expect(await run("term").exited).toBe(143)
      const waits = run("wait")
      await waits.stdout.getReader().read()
      process.kill(-waits.pid, "SIGINT") // 端末の Ctrl+C と同じく、組の全部に送る
      expect(await waits.exited).toBe(5)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test("opencode のプラグインは、本体と同じ版の別のパッケージで、サーバーと TUI の入口と、それらが読むファイルを持つ", () => {
  const pkg = opencodePackageJson("1.2.3")
  expect(pkg).toMatchObject({
    name: "matomezu-opencode",
    license: "Apache-2.0",
    version: "1.2.3",
    main: "index.ts",
    type: "module",
  })
  expect(pkg.files).toEqual([...OPENCODE_FILES, "LICENSE", "NOTICE"])
  const dir = join(import.meta.dir, "../../clients/opencode")
  // リポジトリから直に読むときの入口も、配るパッケージの物と同じ
  expect(JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).exports).toEqual(pkg.exports)
  for (const f of OPENCODE_FILES) expect(existsSync(join(dir, f))).toBe(true)
  // 入れたファイルが読む、同じフォルダのファイルも入っている
  for (const f of OPENCODE_FILES) {
    for (const m of readFileSync(join(dir, f), "utf8").matchAll(/from "\.\/([^"]+)"/g))
      expect(OPENCODE_FILES).toContain(posix.join(posix.dirname(f), `${m[1]}.ts`))
  }
})

test("作る先の名前を打ち間違えたら、外して進まずに止める", () => {
  expect(selectTargets([])).toEqual(TARGETS)
  expect(selectTargets(["linux-x64", "win32-x64"]).map(platformPackageName)).toEqual([
    "@matomezu/cli-linux-x64",
    "@matomezu/cli-win32-x64",
  ])
  expect(() => selectTargets(["linux-x64", "windows-x64"])).toThrow("windows-x64")
  expect(() => selectTargets([""])).toThrow("unknown --target")
})

test("全部の OS を出すときだけ latest を動かし、一部の OS だけのときは partial で出して latest を動かさない", () => {
  expect(publishTags(TARGETS, false)).toEqual({ tag: "lab", latest: true })
  expect(publishTags([...TARGETS].reverse(), false)).toEqual({ tag: "lab", latest: true })
  expect(publishTags(TARGETS, true)).toEqual({ tag: "next", latest: true })
  expect(
    publishTags(
      TARGETS.filter(t => t.os === "darwin"),
      false,
    ),
  ).toEqual({ tag: "partial", latest: false })
  expect(publishTags(TARGETS.slice(1), true)).toEqual({ tag: "partial", latest: false })
})

test("開発者プロジェクトに配るパッケージは、入口ごとに型と実物を出し、依存は入っている版に固定し、react などは peer にする", () => {
  const installed = Object.fromEntries([...PLUGIN_SDK_DEPENDENCIES, ...PLUGIN_SDK_PEERS].map(n => [n, "1.2.3"]))
  const sdk = pluginSdkPackageJson("0.1.0", installed)
  expect(sdk.name).toBe(PLUGIN_SDK_NAME)
  expect(sdk.version).toBe("0.1.0")
  expect(sdk.license).toBe("Apache-2.0")
  expect(sdk.files).toEqual(expect.arrayContaining(["LICENSE", "NOTICE", "THIRD-PARTY.txt"]))
  expect(Object.keys(sdk.exports)).toEqual(Object.keys(PLUGIN_SDK_ENTRIES))
  expect(sdk.exports["."]).toEqual({ types: "./types/plugin-entry/index.d.ts", default: "./js/plugin-entry/index.js" })
  expect(sdk.dependencies).toEqual(Object.fromEntries(PLUGIN_SDK_DEPENDENCIES.map(n => [n, "1.2.3"])))
  expect(sdk.peerDependencies).toEqual(Object.fromEntries(PLUGIN_SDK_PEERS.map(n => [n, "^1.2.3"])))
  const { zod: _, ...withoutZod } = installed
  expect(() => pluginSdkPackageJson("0.1.0", withoutZod)).toThrow("zod")
})

test("npm に出すどのパッケージも、ソースの在り処に GitHub のリポジトリを書く（Trusted Publishing が求める）", () => {
  const installed = Object.fromEntries([...PLUGIN_SDK_DEPENDENCIES, ...PLUGIN_SDK_PEERS].map(n => [n, "1.2.3"]))
  expect(REPOSITORY).toEqual({ type: "git", url: "git+https://github.com/umaxyon/matomezu.git" })
  for (const pkg of [
    mainPackageJson("1.2.3"),
    opencodePackageJson("1.2.3"),
    pluginSdkPackageJson("0.1.0", installed),
    ...TARGETS.map(t => platformPackageJson(t, "1.2.3", 7)),
  ])
    expect(pkg.repository, pkg.name).toEqual(REPOSITORY)
})

test("試しの回の開発者プロジェクトに配るパッケージの版は、API の版の小さな桁を本体と同じ時刻にし、雛形の範囲に入る", () => {
  const now = new Date("2026-11-14T10:20:30Z")
  expect(labPluginSdkVersion("0.1.0", now)).toBe("0.1.261114102030")
  expect(labVersion(now).endsWith(labPluginSdkVersion("0.1.0", now).split(".")[2] ?? "-")).toBe(true)
  expect(Bun.semver.satisfies(labPluginSdkVersion("0.1.3", now), "^0.1.0")).toBe(true)
  expect(
    Bun.semver.order(labPluginSdkVersion("0.1.0", new Date("2026-11-14T10:20:31Z")), labPluginSdkVersion("0.1.0", now)),
  ).toBe(1)
})
