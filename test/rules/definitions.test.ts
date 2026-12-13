// 「定義と機能台帳」の決まりを見張る: 参照の向き、テーマ、ページのタイプ、アクション、拡張ポイント、id
import { expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"
import { MARKDOWN_DOCUMENT_TOKENS } from "../../web/src/plugins/base"
import { ART_TOKENS } from "../../web/src/plugins/base/art"
import {
  ADDED,
  added,
  BUNDLED,
  bundled,
  crateOf,
  filesEnding,
  isView,
  pluginRoot,
  plugins,
  ROOT,
  relative,
  SRC,
  sources,
  specOwner,
  specs,
  withoutDeclareModule,
} from "./sources"

test("ページのタイプの名前で振る舞いを分けない（使えるかは、タイプが選んだものと宣言で決める）", () => {
  const pageTypeIs = /\b(?:book|ctx\.book|opened|stage\.opened)\??\.type\s*[!=]==\s*["']/
  const offenders = sources.filter(f => pageTypeIs.test(f.text)).map(f => f.rel)
  expect(offenders).toEqual([])
})

test("テーマの値を引く関数（resolveTokens・bookTokens）を読むのは見た目のファイルだけ（データを変える処理と並べ方の計算は、テーマで変わる値を使わない）。機能台帳のテーマを直に読む所は見張れない", () => {
  // 関数を書く所（base の book-look/tokens.ts と look.ts）のほかは、どのクレートも見る。出し直し（export … from）は読んだことにしない
  const readsTheme = /\bimport\s*\{[^}]*\b(?:resolveTokens|bookTokens)\b[^}]*\}/
  const offenders = sources
    .filter(
      f => !isView(f.rel) && !["plugins/base/book-look/tokens.ts", "plugins/base/book-look/look.ts"].includes(f.rel),
    )
    .filter(f => readsTheme.test(f.text))
    .map(f => f.rel)
  expect(offenders).toEqual([])
})

test("ページのタイプの slide.allowed に書くのは、ケイパビリティ @matomezu/slide:on-slide を持つ形だけ", async () => {
  const { CORE_CATALOG } = await import("../support")
  const others = [...CORE_CATALOG.pageTypes.values()].flatMap(t =>
    (t.slide?.allowed ?? [])
      .filter(id => !CORE_CATALOG.items.get(id)?.capabilities.includes("@matomezu/slide:on-slide"))
      .map(id => `${t.id}: ${id}`),
  )
  expect(others).toEqual([])
})

test("アクションは同じ入力なら同じ結果: アクションと、アクションの中で動くページのフィールドの受け方と、フォローステップを定義するファイルは、時刻と乱数を直に使わない（ctx.now・ctx.today と ctx.newId を使う）", () => {
  const defining = [...sources, ...added, ...bundled].filter(
    f =>
      /\bdefineAction\s*\(|\bpageFieldsInput\b|\bpageFieldsWay\b|\bFollowStepDef\b/.test(f.text) &&
      !f.rel.endsWith("def/action.ts") &&
      !f.rel.endsWith("def/follow-step.ts"),
  )
  expect(defining.length).toBeGreaterThan(0)
  const bad = defining
    .filter(f => /\bDate\b|\bMath\.random\b|\bcrypto\.|\bperformance\.now\b/.test(f.text.replace(/\/\/.*$/gm, "")))
    .map(f => relative(ROOT, f.path))
  expect(bad).toEqual([])
})

// ページを替えるのは土台の putPage だけ。プラグイン（ビルトインと見本）はブックを { ...book, pages } で組み直さない（新しいブックを作る create の pages: [] は除く）
test("プラグインはブックのページを { ...book, pages } で組み直さない（putPage を使う）", () => {
  const rebuild = /\.\.\.\s*\w+\s*,\s*pages\s*(?:[,}]|:(?!\s*\[\s*\]))/
  const offenders = [...sources.filter(f => crateOf(f.rel) === "plugins"), ...added, ...bundled]
    .filter(f => rebuild.test(f.text))
    .map(f => f.rel)
  expect(offenders).toEqual([])
})

// 自分の物は返した定義（STAR.id）か kit.name(名前) で名指す（conventions/definitions.md の「id」）。プラグイン（ビルトインと見本）のコードに、
// 自分の id で始まる文字列を書かない。core/catalog.ts への書き足し（declare module の中）と文言（messages.ts）、見本のテスト（test/）は除く
const kitIdOf = (dir: string): string | null => {
  try {
    return /pluginKit\(\s*["']([^"']+)["']/.exec(readFileSync(join(dir, "kit.ts"), "utf8"))?.[1] ?? null
  } catch {
    return null
  }
}

test("プラグインは自分の物を、自分の id で始まる文字列で名指さない（返した定義の id か kit.name を使う）", () => {
  const files = [
    ...sources
      .filter(f => crateOf(f.rel) === "plugins" && f.rel.split("/").length > 2)
      .map(f => ({ ...f, root: join(SRC, pluginRoot(f.rel)) })),
    ...added
      .filter(f => f.rel.split("/")[1] !== "test" && plugins.includes(f.rel.split("/")[0]!)) // 連携ポイントは kit を持たない
      .map(f => ({ ...f, root: join(ADDED, f.rel.split("/")[0]!) })),
    ...bundled
      .filter(f => f.rel.split("/")[1] !== "test")
      .map(f => ({ ...f, root: join(BUNDLED, f.rel.split("/")[0]!) })),
  ]
  // どのプラグインも kit.ts から id が読める（読めないプラグインを見張りから黙って外さない）
  expect([...new Set(files.map(f => f.root))].filter(root => kitIdOf(root) === null)).toEqual([])
  const offenders = files.flatMap(f => {
    const id = kitIdOf(f.root)
    if (id === null || basename(f.rel) === "messages.ts") return []
    const own = new RegExp(`["'\`]${id.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}:`)
    return withoutDeclareModule(f.text)
      .split("\n")
      .flatMap((line, i) => (own.test(line) ? [`${f.rel}:${i + 1}: ${line.trim()}`] : []))
  })
  expect(offenders).toEqual([])
})

// 定義オブジェクトの拡張ポイント（core/catalog.ts の …Extras）への書き足しの名前（conventions/definitions.md の「拡張ポイント」）:
// base は短い名前、ほかのプラグイン（ビルトイン・見本・連携ポイント）は自分の id で始まる "<id>:<名前>" だけ。
// 連携ポイントは、持ち主の見本（ex6-spec → ex6）の id で、拡張ポイントにだけ書き足す
const EXTRAS = new Set(
  [...readFileSync(join(SRC, "core/catalog.ts"), "utf8").matchAll(/^export interface (\w+Extras)\b/gm)].map(m => m[1]!),
)
// 波かっこの組の中身（start は開きかっこの位置）
const braced = (text: string, start: number): string => {
  let depth = 0
  for (let i = start; i < text.length; i++) {
    if (text[i] === "{") depth++
    else if (text[i] === "}" && --depth === 0) return text.slice(start + 1, i)
  }
  return ""
}
// declare module の中の interface の名前と、その中の最上位の名前
const augmented = (text: string) =>
  [...text.matchAll(/declare module\s+["'][^"']+["']\s*\{/g)].flatMap(m => {
    const body = braced(text, m.index + m[0].length - 1)
    return [...body.matchAll(/interface\s+(\w+)[^{]*\{/g)].map(i => ({
      name: i[1]!,
      members: [
        ...braced(body, i.index + i[0].length - 1).matchAll(
          /^\s*(?:readonly\s+)?("[^"]+"|[A-Za-z_$][\w$]*|\[[^\]]+\])\??\s*[(:<]/gm,
        ),
      ].map(x => x[1]!),
    }))
  })

test("拡張ポイントへの書き足しは、base は短い名前、ほかのプラグインは自分の id で始まる名前だけ", () => {
  expect(EXTRAS.size).toBeGreaterThan(0)
  const owners = [
    ...sources
      .filter(f => crateOf(f.rel) === "plugins" && f.rel.split("/").length > 2)
      .map(f => ({ f, id: kitIdOf(join(SRC, pluginRoot(f.rel))), spec: false })),
    ...added.map(f => {
      const folder = f.rel.split("/")[0]!
      const spec = specs.includes(folder)
      return { f, id: kitIdOf(join(ADDED, spec ? specOwner(folder) : folder)), spec }
    }),
    ...bundled.map(f => ({ f, id: kitIdOf(join(BUNDLED, f.rel.split("/")[0]!)), spec: false })),
  ]
  const bad = owners.flatMap(({ f, id, spec }) =>
    augmented(f.text).flatMap(({ name, members }) => {
      if (!EXTRAS.has(name)) return spec ? [`${f.rel}: ${name}（連携ポイントは拡張ポイントにだけ書き足す）`] : []
      return members
        .filter(m => (id === "@matomezu/base" ? !/^[A-Za-z_$]/.test(m) : !m.startsWith(`"${id}:`)))
        .map(m => `${f.rel}: ${name}.${m}`)
    }),
  )
  // 見張りが空振りしていない（base・紙・見本の連携ポイントの書き足しを見ている）
  expect(owners.some(({ f }) => augmented(f.text).some(a => EXTRAS.has(a.name)))).toBe(true)
  expect(bad).toEqual([])
})

test("base のテーマは、ほかのプラグインのテーマキーを名指さない（値は宣言したプラグインが themeValues に持つ）", async () => {
  const { CORE_CATALOG } = await import("../support")
  const { splitId } = await import("../../web/src/core/names")
  const BASE = "@matomezu/base"
  const ofBase = [...CORE_CATALOG.themes.values()].filter(t => splitId(t.id).owner === BASE)
  expect(ofBase.length).toBeGreaterThan(0)
  for (const t of ofBase)
    for (const key of Object.keys(t.tokens ?? {}))
      expect({ theme: t.id, owner: splitId(key).owner }).toEqual({ theme: t.id, owner: BASE })
})

test("ビルトインプラグインと画面の CSS とビューが書いた --theme-… は土台のテーマキー、var(--…) は自分が宣言したか名指したテーマキーか自分で置く変数", async () => {
  const { BUILTIN_PARTS } = await import("../support")
  const { PALETTE } = await import("../../web/src/core/color")
  const { THEME_TOKENS, tokenVarName } = await import("../../web/src/core/def/theme")
  const core = new Set(
    [...THEME_TOKENS, ...PALETTE.flatMap(name => [`palette.${name}`, `palette.${name}.ink`])].map(tokenVarName),
  )
  const own = new Map<string, Set<string>>() // プラグインのフォルダ → 自分のテーマキーの --名前（アイテム・タイプ・プラグインが持つもの）
  for (const t of [
    ...[...BUILTIN_PARTS.pageTypes, ...BUILTIN_PARTS.items].flatMap(d => d.tokens),
    ...BUILTIN_PARTS.tokens,
  ]) {
    const dir = tokenOwnerDir(t.id)
    own.set(dir, (own.get(dir) ?? new Set()).add(`--${t.id.split(":")[1]}`))
  }
  // アイテムとタイプが名指したテーマキー（borrowedTokens）も、そのプラグインのフォルダの自分のテーマキー
  for (const d of [...BUILTIN_PARTS.pageTypes, ...BUILTIN_PARTS.items])
    for (const id of d.borrowedTokens ?? []) {
      const dir = tokenOwnerDir(d.id)
      own.set(dir, (own.get(dir) ?? new Set()).add(`--${id.split(":")[1]}`))
    }
  const inView = (rel: string) => rel.startsWith("plugins/") || rel.startsWith("ui/")
  const files = [
    ...sources.filter(f => inView(f.rel)),
    ...["plugins", "ui"].flatMap(dir =>
      filesEnding(join(SRC, dir), ".css").map(path => ({
        path,
        rel: relative(SRC, path),
        text: readFileSync(path, "utf8"),
      })),
    ),
  ]
  // コードが置く変数（style の "--名前" と CSS の --名前:）
  const placed = new Set(
    files.flatMap(f => [...f.text.matchAll(/"(--[a-z][a-z0-9-]*)"|(--[a-z][a-z0-9-]*):/g)].map(m => m[1] ?? m[2]!)),
  )
  const unknown: string[] = []
  for (const { rel, text } of files) {
    for (const [, name] of text.matchAll(/(--theme-[a-z0-9-]+)(?![a-z0-9-]*\$)/g))
      if (!core.has(name as string)) unknown.push(`${rel}: ${name}`)
    const dir = [...own.keys()].find(d => rel.startsWith(d))
    if (!dir) continue
    // 名前を組み立てる所（var(--data-series-${…})）は見ない
    for (const [, name] of text.matchAll(/var\((--[a-z][a-z0-9-]*)(?![a-z0-9-]*\$)/g))
      if (
        !name!.startsWith("--theme-") &&
        !name!.startsWith("--skin-") &&
        !own.get(dir)?.has(name!) &&
        !placed.has(name!)
      )
        unknown.push(`${rel}: ${name}`)
  }
  expect(unknown).toEqual([])
})

// base のテーマキーを宣言した機能のフォルダ（web/src から見た）。base にテーマキーを足したら、ここに足す
const BASE_TOKEN_DIRS: ReadonlyMap<string, string> = new Map([
  ...ART_TOKENS.map(t => [t.id, "plugins/base/art"] as const),
  ...MARKDOWN_DOCUMENT_TOKENS.map(t => [t.id, "plugins/base/markdown"] as const),
])

// テーマキーの持ち主のビルトインプラグインのフォルダ（web/src から見た、アイテムかブックのプラグイン。base のテーマキーは BASE_TOKEN_DIRS）。
// 知らない持ち主なら落とす（見張る範囲から黙って抜けないように）
const tokenOwnerDir = (id: string) => {
  const name = id.split(":")[0]!.replace(/^@matomezu\//, "")
  const dir =
    name === "base"
      ? BASE_TOKEN_DIRS.get(id)
      : ["items/", "page-types/", ""].map(kind => `plugins/${kind}${name}`).find(d => existsSync(join(SRC, d)))
  if (!dir) throw new Error(`テーマキーの持ち主のフォルダが無い: ${id}（base のテーマキーなら BASE_TOKEN_DIRS に足す）`)
  return `${dir}/`
}
