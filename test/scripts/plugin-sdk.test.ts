import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { PLUGIN_SDK_DEPENDENCIES, PLUGIN_SDK_ENTRIES, PLUGIN_SDK_PEERS } from "../../scripts/npm-pack/manifest"
import { buildPluginSdk, catalogAugmenters, sdkDifferences } from "../../scripts/plugin-sdk"

const ROOT = join(import.meta.dir, "..", "..")

test("core/catalog への書き足しは、指定子の書き方によらず、そのファイルからのパスで拾う（ほかのモジュールへの書き足しは拾わない）", () => {
  const root = "/t"
  const file = (path: string, spec: string) => ({ path: `${root}/${path}`, text: `declare module "${spec}" {\n}` })
  expect(
    catalogAugmenters(
      [
        file("plugins/items/box/index.d.ts", "../../../core/catalog"),
        file("plugins/network/index.d.ts", "../../core/catalog"),
        file("core/i18n/messages.d.ts", "../catalog"),
        file("plugins/index.d.ts", "../core/catalog"),
        file("core/core-catalog.d.ts", "./catalog"),
        file("plugins/base/other.d.ts", "../../core/other"),
        file("css.d.ts", "*.module.css"),
        { path: `${root}/plugins/base/plain.d.ts`, text: "export {}" },
      ],
      root,
    ),
  ).toEqual([
    "core/core-catalog",
    "core/i18n/messages",
    "plugins/index",
    "plugins/items/box/index",
    "plugins/network/index",
  ])
})

test("パッケージが出す名前は、見本（test/added-plugins）が読む名前と同じ", () => {
  const tsconfig = JSON.parse(readFileSync(join(ROOT, "test", "added-plugins", "tsconfig.json"), "utf8")) as {
    compilerOptions: { paths: Record<string, string[]> }
  }
  const sample = Object.keys(tsconfig.compilerOptions.paths).filter(n => n === "matomezu" || n.startsWith("matomezu/"))
  const sdk = Object.keys(PLUGIN_SDK_ENTRIES).map(n => (n === "." ? "matomezu" : `matomezu/${n.slice(2)}`))
  expect(sample.sort()).toEqual(sdk.sort())
})

test("2 つのパッケージの違いは、型のファイル（増えた・消えた・中身・コメント）と、版を除いた package.json（依存の版を含む）で、実物の JS は見ない", () => {
  const root = mkdtempSync(join(tmpdir(), "sdk-diff-"))
  const pack = (name: string, files: Record<string, string>, pkg: Record<string, unknown>) => {
    for (const [f, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, name, f)), { recursive: true })
      writeFileSync(join(root, name, f), text)
    }
    writeFileSync(join(root, name, "package.json"), JSON.stringify(pkg))
  }
  const pkg = { name: "x", version: "0.1.0", dependencies: { zod: "4.0.0" } }
  const base = {
    "types/a.d.ts": "export type A = 1;",
    "types/core/b.d.ts": "/** b */\nexport type B = 2;",
    "js/a.js": "1",
  }
  pack("same", { ...base, "js/a.js": "2" }, { ...pkg, version: "0.1.9" })
  pack("base", base, pkg)
  pack("changed", { ...base, "types/core/b.d.ts": "/** bb */\nexport type B = 2;", "types/c.d.ts": "" }, pkg)
  pack("removed", { "types/a.d.ts": base["types/a.d.ts"] }, pkg)
  pack("deps", base, { ...pkg, dependencies: { zod: "4.0.1" } })
  try {
    const at = (n: string) => join(root, n)
    expect(sdkDifferences(at("base"), at("same"))).toEqual([])
    expect(sdkDifferences(at("base"), at("changed"))).toEqual(["types/c.d.ts", "types/core/b.d.ts"])
    expect(sdkDifferences(at("base"), at("removed"))).toEqual(["types/core/b.d.ts"])
    expect(sdkDifferences(at("base"), at("deps"))).toEqual(["package.json"])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

// 組んだパッケージを、作り手と同じく node_modules/matomezu として読む。組むのは 1 回だけ
let work = ""
beforeAll(async () => {
  work = mkdtempSync(join(tmpdir(), "plugin-sdk-"))
  const sdk = join(work, "sdk")
  await buildPluginSdk(sdk, "0.1.0")
  // パッケージの依存は、作り手の手元と同じく隣の node_modules から解く（このリポジトリが入れている物）
  for (const name of [...PLUGIN_SDK_DEPENDENCIES, ...PLUGIN_SDK_PEERS, "happy-dom", "@types/bun", "bun-types"]) {
    const to = join(work, "node_modules", name)
    mkdirSync(join(to, ".."), { recursive: true })
    try {
      symlinkSync(join(ROOT, "node_modules", name), to)
    } catch {}
  }
  symlinkSync(sdk, join(work, "node_modules", "matomezu"))
}, 120_000)
afterAll(() => {
  if (work) rmSync(work, { recursive: true, force: true })
})

const tsc = (project: string) => {
  const r = Bun.spawnSync([process.execPath, "x", "tsc", "--noEmit", "-p", project], { cwd: ROOT })
  return { code: r.exitCode, out: r.stdout.toString() + r.stderr.toString() }
}

test("パッケージの catalog は、ビルトインの書き足しを全部含む（元の core/catalog と interface ごとに id が同じ）", () => {
  const catalog = readFileSync(join(ROOT, "web", "src", "core", "catalog.ts"), "utf8")
  const tables = [...catalog.matchAll(/^export interface (\w+) (?:extends [^{]*)?\{/gm)].map(m => m[1] ?? "")
  expect(tables).toContain("ActionTable")
  const dir = join(work, "same-tables")
  mkdirSync(dir)
  const src = join(ROOT, "web", "src")
  writeFileSync(
    join(dir, "check.ts"),
    [
      `import type {} from ${JSON.stringify(join(src, "plugin-entry", "index"))}`,
      `import type {} from ${JSON.stringify(join(src, "plugin-entry", "ui"))}`,
      `import type * as Src from ${JSON.stringify(join(src, "core", "catalog"))}`,
      `import type * as Sdk from "matomezu/catalog"`,
      "type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false",
      ...tables.map(t => `export const ${t}: Same<keyof Src.${t}, keyof Sdk.${t}> = true`),
      // 表が空や string に広がっていない（Same が両方 never・string で通ってしまわない）
      'export const actionsKnown: "@matomezu/question:question-ask" extends keyof Sdk.ActionTable ? true : false = true',
      'export const actionsClosed: "@matomezu/question:no-such" extends keyof Sdk.ActionTable ? false : true = true',
    ].join("\n"),
  )
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({ extends: join(ROOT, "tsconfig.json"), include: ["check.ts", join(src, "css.d.ts")] }),
  )
  const r = tsc(dir)
  expect(r.out).toBe("")
  expect(r.code).toBe(0)
}, 120_000)

// matomezu new-plugin が書く雛形（internal/plugin/scaffold）を、Go と同じく ID と APIVersion を埋めて書く
const writeScaffold = (dir: string, values: { ID: string; APIVersion: string }) => {
  const from = join(ROOT, "internal", "plugin", "scaffold")
  for (const f of readdirSync(from, { recursive: true, encoding: "utf8" }).filter(f => f.endsWith(".tmpl"))) {
    const name = f.replace(/\.tmpl$/, "").replace(/^gitignore$/, ".gitignore")
    const text = readFileSync(join(from, f), "utf8").replace(
      /\{\{\.(ID|APIVersion)\}\}/g,
      (_, k: "ID" | "APIVersion") => values[k],
    )
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
}

test("雛形の開発者プロジェクトは、パッケージだけで型が通り、bun test が通る（preload で DOM がある）", () => {
  const dir = join(work, "project")
  writeScaffold(dir, { ID: "@someone/hello", APIVersion: "0.1.0" })
  writeFileSync(
    join(dir, "test", "dom.test.ts"),
    'import { expect, test } from "bun:test"\ntest("DOM がある", () => expect(document.body).toBeDefined())\n',
  )
  const r = tsc(dir)
  expect(r.out).toBe("")
  expect(r.code).toBe(0)
  const t = Bun.spawnSync([process.execPath, "test"], { cwd: dir })
  const out = t.stdout.toString() + t.stderr.toString()
  expect(out).toContain("2 pass")
  expect(t.exitCode).toBe(0)
}, 120_000)

test("雛形の package.json の開発用の依存は、このリポジトリが入れている版から始まる", () => {
  const scaffold = JSON.parse(
    readFileSync(join(ROOT, "internal", "plugin", "scaffold", "package.json.tmpl"), "utf8").replaceAll(
      /\{\{\.\w+\}\}/g,
      "0.1.0",
    ),
  ) as { devDependencies: Record<string, string> }
  for (const [name, range] of Object.entries(scaffold.devDependencies)) {
    if (name === "matomezu") continue
    const installed = (
      JSON.parse(readFileSync(join(ROOT, "node_modules", name, "package.json"), "utf8")) as { version: string }
    ).version
    expect(`${name}@${range}`).toBe(`${name}@^${installed}`)
  }
})
