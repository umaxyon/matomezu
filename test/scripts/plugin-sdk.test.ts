import { afterAll, beforeAll, expect, test } from "bun:test"
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { PLUGIN_SDK_DEPENDENCIES, PLUGIN_SDK_ENTRIES, PLUGIN_SDK_PEERS } from "../../scripts/npm-pack/manifest"
import { referenceIndex } from "../../scripts/plugin-reference"
import { buildPluginSdk, catalogAugmenters, sdkDifferences } from "../../scripts/plugin-sdk"
import {
  goneIds,
  messageKeys,
  messageKeysOfSdk,
  publicIds,
  publicIdsOfSdk,
  SDK_MESSAGE_KEYS,
} from "../../scripts/public-ids"
import * as ENTRY from "../../web/src/plugin-entry/index"
import * as UI_ENTRY from "../../web/src/plugin-entry/ui"
import { UI_NAMES } from "../../web/src/plugin-modules"
import { pluginKit } from "../../web/src/store/kit"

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

test("2 つのパッケージの違いは、型のファイル（増えた・消えた・中身・コメント）と、版と files を除いた package.json（依存の版を含む）で、実物の JS と手引きと見本は見ない", () => {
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
  pack(
    "same",
    { ...base, "js/a.js": "2", "GUIDE.md": "other", "examples/ex1/index.ts": "" },
    { ...pkg, version: "0.1.9", files: ["types", "js", "GUIDE.md", "examples"] },
  )
  pack("base", base, pkg)
  pack("changed", { ...base, "types/core/b.d.ts": "/** bb */\nexport type B = 2;", "types/c.d.ts": "" }, pkg)
  pack("removed", { "types/a.d.ts": base["types/a.d.ts"] }, pkg)
  const ids = "## slots\n\n- `@a/b:one`\n"
  pack("ids", { ...base, "docs/ids.md": ids }, pkg)
  pack("ids-title", { ...base, "docs/ids.md": `# Ids\n\n${ids}` }, pkg)
  pack("ids-gone", { ...base, "docs/ids.md": "## slots\n" }, pkg)
  pack("deps", base, { ...pkg, dependencies: { zod: "4.0.1" } })
  try {
    const at = (n: string) => join(root, n)
    expect(sdkDifferences(at("base"), at("same"))).toEqual([])
    expect(sdkDifferences(at("base"), at("changed"))).toEqual(["types/c.d.ts", "types/core/b.d.ts"])
    expect(sdkDifferences(at("base"), at("removed"))).toEqual(["types/core/b.d.ts"])
    expect(sdkDifferences(at("base"), at("deps"))).toEqual(["package.json"])
    // 名指してよい id は、一覧の文でなく id で比べる
    expect(sdkDifferences(at("ids"), at("ids-title"))).toEqual([])
    expect(sdkDifferences(at("ids"), at("ids-gone"))).toEqual(["docs/ids.md"])
    expect(goneIds(publicIdsOfSdk(at("ids")), publicIdsOfSdk(at("ids-gone")))).toEqual(["slots @a/b:one"])
    // 一覧の無い SDK とは比べずに止める（黙って通すと、消えた id を見落とす）
    expect(() => publicIdsOfSdk(at("base"))).toThrow()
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
  // 雛形の開発用の依存（画面のテストの @testing-library など）も同じ
  const dev = Object.keys(
    (
      JSON.parse(readFileSync(join(ROOT, "internal", "plugin", "scaffold", "package.json.tmpl"), "utf8")) as {
        devDependencies: Record<string, string>
      }
    ).devDependencies,
  ).filter(n => n !== "matomezu")
  for (const name of [...PLUGIN_SDK_DEPENDENCIES, ...PLUGIN_SDK_PEERS, ...dev, "happy-dom", "bun-types"]) {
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

test("SDK には本体のライセンスと、実際に組み込んだ依存の原文だけが入る", () => {
  const sdk = join(work, "sdk")
  for (const file of ["LICENSE", "NOTICE"]) {
    expect(readFileSync(join(sdk, file), "utf8")).toBe(readFileSync(join(ROOT, file), "utf8"))
  }
  const notices = readFileSync(join(sdk, "THIRD-PARTY.txt"), "utf8")
  expect(notices).toContain(readFileSync(join(ROOT, "node_modules/entities/LICENSE"), "utf8"))
  expect(notices).toContain("UNICODE LICENSE V3")
  expect(notices).toContain("====== emojibase-data ")
  expect(notices).not.toContain("====== react ")
  expect(notices).not.toContain("====== zod ")
})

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

test("SDK の見本は、どれも SDK だけで型が通り、bun test が通る（雛形と同じ tsconfig と bunfig）", () => {
  // 作り手の node_modules の隣に写す（見本どうしの paths は隣のフォルダを指す）
  const examples = join(work, "examples")
  cpSync(join(work, "sdk", "examples"), examples, { recursive: true })
  const names = readdirSync(examples)
  expect(names.filter(n => /^ex\d+$/.test(n)).length).toBeGreaterThan(0)
  const failed: string[] = []
  for (const name of names) {
    const dir = join(examples, name)
    const r = tsc(dir)
    if (r.code !== 0) failed.push(`${name} tsc:\n${r.out}`)
    if (name.endsWith("-spec")) continue
    const t = Bun.spawnSync([process.execPath, "test"], { cwd: dir })
    if (t.exitCode !== 0) failed.push(`${name} bun test:\n${t.stdout.toString()}${t.stderr.toString()}`)
  }
  expect(failed.join("\n")).toBe("")
}, 300_000)

// プラグインの手引きのうち、数えられる所を、決まりを持つコードと突き合わせる
const guide = readFileSync(join(ROOT, "internal", "plugin", "GUIDE.md"), "utf8")
const guideSection = (title: string) => {
  const start = guide.indexOf(`## ${title}\n`)
  if (start < 0) throw new Error(`no section ${title} in GUIDE.md`)
  const end = guide.indexOf("\n## ", start + 1)
  return guide.slice(start, end < 0 ? undefined : end)
}
const ticked = (text: string) => [...text.matchAll(/`([^`]+)`/g)].map(m => m[1] as string)

test("手引きの見本の表は、SDK の見本を全部挙げ、無い見本を挙げない", () => {
  const table = guideSection("Kinds of definitions, by example")
  const named = new Set([...table.matchAll(/\bex\d+(-spec)?\b/g)].map(m => m[0]))
  expect([...named].sort()).toEqual(readdirSync(join(work, "sdk", "examples")).sort())
})

test("手引きに書いた define の名前は、どれもプラグイン API に在る（pluginKit が返す物か、入口が出す名前）", () => {
  const api = new Set([...Object.keys(pluginKit("@x/y", {})), ...Object.keys(ENTRY), ...Object.keys(UI_ENTRY)])
  const named = [...new Set([...guide.matchAll(/`(define[A-Z]\w*)`/g)].map(m => m[1] as string))]
  expect(named.filter(n => !api.has(n))).toEqual([])
})

test("手引きの matomezu.json のフィールドは、ホストが読むフィールドと同じ", () => {
  const go = readFileSync(join(ROOT, "internal", "plugin", "plugin.go"), "utf8")
  const struct = go.slice(go.indexOf("type Manifest struct"), go.indexOf("\n}", go.indexOf("type Manifest struct")))
  const fields = [...struct.matchAll(/json:"([^",]+)/g)].map(m => m[1] as string)
  const line =
    guideSection("The project")
      .split("\n")
      .find(l => l.startsWith("- `matomezu.json`")) ?? ""
  const named = ticked(line).filter(
    n => n !== "matomezu.json" && !n.includes(" ") && !n.startsWith("^") && !n.startsWith("@"),
  )
  expect(named.sort()).toEqual(fields.sort())
})

test("手引きの読める import とバンドルしない名前は、SDK の入口とホストが渡す名前（と zod）と同じ", () => {
  const imports = guideSection("Imports")
  const lines = imports.split("\n")
  const readable = ticked(lines.find(l => l.startsWith("- From matomezu")) ?? "").filter(n => n.startsWith("matomezu"))
  const sdk = Object.keys(PLUGIN_SDK_ENTRIES).map(n => (n === "." ? "matomezu" : `matomezu/${n.slice(2)}`))
  expect(readable.sort()).toEqual(sdk.sort())
  const kept = ticked(lines.find(l => l.startsWith("- Other libraries")) ?? "")
  expect(kept.sort()).toEqual([...UI_NAMES, "zod"].sort())
})

test("SDK は、名指してよい id と文言の鍵の一覧を持つ（リリースのときに、前の版から消えた物を調べる）", () => {
  const sdk = join(work, "sdk")
  expect(JSON.parse(readFileSync(join(sdk, "package.json"), "utf8")).files).toContain(SDK_MESSAGE_KEYS)
  expect([...publicIdsOfSdk(sdk)]).toEqual([...publicIds()])
  expect(messageKeysOfSdk(sdk)).toEqual(messageKeys())
})

// 開発入門と目的別 API は同じ言語の組で配る。公開名一覧は日英共用。
const guides = ["", ".ja"].map(suffix => ({ intro: `README${suffix}.md`, api: `api${suffix}.md` }))

test("SDK の日英の入門と API から同梱した文書を辿れ、公開名一覧が配布する型と値に合う", () => {
  const sdk = join(work, "sdk")
  const docs = join(sdk, "docs")
  const pkg = JSON.parse(readFileSync(join(sdk, "package.json"), "utf8"))
  expect(pkg.files).toContain("docs")
  const index = readFileSync(join(docs, "index.md"), "utf8")
  expect(index, "bun scripts/plugin-reference.ts で公開名一覧を更新").toBe(referenceIndex(sdk))
  const names = new Set(ticked(index))
  for (const name of [...Object.keys(ENTRY), ...Object.keys(UI_ENTRY), ...Object.keys(pluginKit("@you/hello", {}))]) {
    expect(names.has(name), name).toBe(true)
  }
  for (const file of ["index.md", "ids.md", ...guides.flatMap(g => [g.intro, g.api])]) {
    const content = readFileSync(join(docs, file), "utf8")
    expect(content).toBe(readFileSync(join(ROOT, "internal/plugin/docs", file), "utf8"))
    for (const [, target, anchor] of content.matchAll(/\]\(([^)#]+)(?:#([^)]+))?\)/g)) {
      const linked = readFileSync(join(docs, target as string), "utf8")
      if (anchor) expect(linked.toLowerCase()).toContain(`## ${anchor}`)
    }
  }
})

// 開発者プロジェクト dir の型が通り、bun test が通る
const passes = (dir: string) => {
  const r = tsc(dir)
  expect(r.out).toBe("")
  expect(r.code).toBe(0)
  const t = Bun.spawnSync([process.execPath, "test"], { cwd: dir })
  expect(t.exitCode, t.stderr.toString()).toBe(0)
}

test("日英の入門のコードを雛形に足して保存した本文を読み返せる", () => {
  const dir = join(work, "tutorial")
  writeScaffold(dir, { ID: "@you/hello", APIVersion: "0.1.0" })
  const snippet = (file: string) =>
    readFileSync(join(work, "sdk/docs", file), "utf8")
      .split("```ts\n")[1]
      ?.split("```")[0]
  const checks = guides.map(g => snippet(g.intro))
  const check = checks[0]
  expect(check).toBeTruthy()
  expect(new Set(checks).size).toBe(1)
  const path = join(dir, "test/plugin.test.ts")
  writeFileSync(path, readFileSync(path, "utf8").replace(/\n}\)\s*$/, `\n${check}})\n`))
  expect(readFileSync(path, "utf8")).toContain(check as string)
  passes(dir)
}, 120_000)

// 入門の手順 5 の例の動き: 2 つのボードのうち、プロジェクト設定でオンにした方にだけメモが並ぶ
const FRAME_TEST = `
import { expect, test } from "bun:test"
import { fireEvent, render, screen, within } from "@testing-library/react"
import {
  BUILTIN_CONTROL_CENTER, BUILTIN_UI, createMatomezu, DEFAULT_LAYOUT, MatomezuProvider, placeAdded, WindowRoot,
} from "matomezu/testing"
import UI from "../ui"

test("only the board of the chosen project shows the notes", () => {
  const instance = createMatomezu({ plugins: BUILTIN_UI, added: [UI], controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja" })
  const { perform } = instance.actions
  const add = (args: { name: string; prefix?: string; storyPrefix?: string }) => {
    const r = perform("@matomezu/taskboard:project-add", args)
    return r.ok ? (r.result as { project: string }).project : ""
  }
  const ids = [add({ name: "P" }), add({ name: "Q", prefix: "B-", storyPrefix: "C" })]
  perform("@you/hello:note-add", { text: "a note" })
  perform("@matomezu/base:settings-set", { values: { "@matomezu/taskboard:shown-projects": ids } })
  render(
    <MatomezuProvider instance={instance} layout={placeAdded(DEFAULT_LAYOUT, instance.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  const board = (id = "") => document.querySelector(\`[data-board="\${id}"]\`) as HTMLElement
  const shown = () => ids.map(id => within(board(id)).queryAllByText("a note").length)
  expect(shown()).toEqual([0, 0])
  fireEvent.click(within(board(ids[1])).getByRole("button", { name: "プロジェクト設定" }))
  const row = () => screen.getByRole("switch", { name: "ボードにメモを出す" })
  fireEvent.click(row())
  expect(shown()).toEqual([0, 1])
  fireEvent.click(row())
  expect(shown()).toEqual([0, 0])
})
`

test("日英の入門の手順 5 は同じコードで、雛形に足すと、プロジェクト設定で選んだプロジェクトのボードにだけ出る", () => {
  const codes = guides.map(g => {
    const step = readFileSync(join(work, "sdk/docs", g.intro), "utf8").split("\n## 5. ")[1] ?? ""
    return [...step.matchAll(/```tsx?\n([\s\S]*?)```/g)].map(m => m[1] as string)
  })
  expect(codes[0]).toHaveLength(5)
  expect(codes[1]).toEqual(codes[0] as string[])
  const [setting, catalog, messages, ui, state] = codes[0] as [string, string, string, string, string]
  const dir = join(work, "tutorial-projects")
  writeScaffold(dir, { ID: "@you/hello", APIVersion: "0.1.0" })
  // 入門に書いたとおりに直す（直す所が雛形に無ければ落ちる）
  const edit = (file: string, from: string | RegExp, to: string) => {
    const text = readFileSync(join(dir, file), "utf8")
    expect(text).toMatch(from)
    writeFileSync(
      join(dir, file),
      text.replace(from, () => to),
    )
  }
  edit("index.ts", /^const PLUGIN = .*\n/m, `${state}\n${setting}`)
  edit("index.ts", 'declare module "matomezu/catalog" {\n', `declare module "matomezu/catalog" {\n${catalog}`)
  edit("index.ts", "interface SubjectTable {\n", 'interface SubjectTable {\n"@you/hello:counter": typeof COUNTER\n')
  edit("index.ts", "subjects: [NOTE]", "subjects: [NOTE, COUNTER]")
  edit("messages.ts", "defineMessages({\n", `defineMessages({\n  counter: { en: "Counter" },\n${messages}`)
  edit("matomezu.json", '"ui.ts"', '"ui.tsx"')
  rmSync(join(dir, "ui.ts"))
  writeFileSync(join(dir, "ui.tsx"), ui)
  writeFileSync(join(dir, "test", "frame.test.tsx"), FRAME_TEST)
  passes(dir)
}, 120_000)
