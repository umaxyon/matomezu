// 開発者プロジェクトに配るパッケージ @matomezu/plugin-sdk を組む: web/src の入口（PLUGIN_SDK_ENTRIES）から、型（types/）と実物の JS（js/）を作り、
// プラグインの手引き（GUIDE.md）と、手引きが指す見本（examples/。雛形と同じ tsconfig と bunfig の開発者プロジェクトの形）を入れる。
// npm-pack.ts が本体と一緒に作り、test/scripts/plugin-sdk.test.ts が組んだ物を作り手と同じ形で確かめる。
//   bun scripts/plugin-sdk.ts <作る先のフォルダ> [<版>]
// 宣言ファイルでは、ビルトインの一覧（plugins/index.ts）が型に畳まれて import が消え、ビルトインが core/catalog に書き足した物が届かない。
// そこで、作った宣言ファイルのうち core/catalog に書き足す物を全部、入口の型から読ませる。
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"
import { slashed } from "./import-graph"
import { bundledPackages, writeLicenses } from "./npm-pack/licenses"
import {
  PLUGIN_SDK_DEPENDENCIES,
  PLUGIN_SDK_ENTRIES,
  PLUGIN_SDK_PEERS,
  pluginSdkPackageJson,
} from "./npm-pack/manifest"
import { goneIds, messageKeys, messageKeysText, publicIdsIn, SDK_MESSAGE_KEYS, SDK_PUBLIC_IDS } from "./public-ids"

const ROOT = join(import.meta.dir, "..")
const SRC = join(ROOT, "web", "src")
// プラグインの手引き（開発者プロジェクトの AI が読む。雛形の AGENTS.md が node_modules/matomezu/GUIDE.md を指す）
const GUIDE = join(ROOT, "internal", "plugin", "GUIDE.md")
const EXAMPLES = join(ROOT, "test", "added-plugins")
const SCAFFOLD = join(ROOT, "internal", "plugin", "scaffold")

/** 見本（test/added-plugins の exN と exN-spec）を、開発者プロジェクトの形で out に写す。
 * リポジトリでの tsconfig（web/src を paths で指す）は、雛形の tsconfig に替え、matomezu のほかの paths（隣の見本の連携ポイント）と頭のコメントだけを残す。
 * 雛形の bunfig を足す。リポジトリだけで使う tsconfig.*.json は写さない */
function writeExamples(out: string) {
  const scaffoldTsconfig = JSON.parse(readFileSync(join(SCAFFOLD, "tsconfig.json.tmpl"), "utf8")) as {
    compilerOptions: Record<string, unknown>
  }
  const bunfig = readFileSync(join(SCAFFOLD, "bunfig.toml.tmpl"))
  for (const name of readdirSync(EXAMPLES).filter(n => /^ex\d+(-spec)?$/.test(n))) {
    const from = join(EXAMPLES, name)
    const to = join(out, name)
    cpSync(from, to, {
      recursive: true,
      filter: f => !/[\\/]node_modules$/.test(f) && !/[\\/]tsconfig\.[^/\\]+\.json$/.test(f),
    })
    const text = readFileSync(join(from, "tsconfig.json"), "utf8")
    const comments = text.split("\n").filter(l => l.trim().startsWith("//"))
    const own = JSON.parse(text.replace(/^\s*\/\/.*$/gm, "")) as {
      compilerOptions?: { paths?: Record<string, string[]> }
    }
    const paths = Object.fromEntries(
      Object.entries(own.compilerOptions?.paths ?? {}).filter(([n]) => n !== "matomezu" && !n.startsWith("matomezu/")),
    )
    const tsconfig = {
      ...scaffoldTsconfig,
      compilerOptions: { ...scaffoldTsconfig.compilerOptions, ...(Object.keys(paths).length > 0 ? { paths } : {}) },
    }
    writeFileSync(
      join(to, "tsconfig.json"),
      [...comments.map(l => l.trim()), JSON.stringify(tsconfig, null, 2), ""].join("\n"),
    )
    if (!name.endsWith("-spec")) writeFileSync(join(to, "bunfig.toml"), bunfig)
  }
}

/** プラグイン API の版（Go の internal/plugin も同じファイルを読む） */
export const pluginApiVersion = () => readFileSync(join(ROOT, "internal", "plugin", "api-version.txt"), "utf8").trim()

type DeclFile = { path: string; text: string }

/** 宣言ファイルのうち、core/catalog に declare module で書き足す物（パスは types の根から、拡張子 .d.ts なし）。指定子はそのファイルからのパスに解いて比べる */
export function catalogAugmenters(files: DeclFile[], typesRoot: string): string[] {
  const catalog = resolve(typesRoot, "core", "catalog")
  return files
    .filter(f =>
      [...f.text.matchAll(/declare module "(\.{1,2}\/[^"]*)"/g)].some(
        m => resolve(dirname(f.path), m[1] ?? "") === catalog,
      ),
    )
    .map(f => slashed(relative(typesRoot, f.path)).replace(/\.d\.ts$/, ""))
    .sort()
}

/** 入口の宣言ファイルの頭に足す行: CSS と画像の import の型（css.d.ts）と、ビルトインの書き足し */
function entryPreamble(entryFile: string, typesRoot: string, augmenters: string[]): string {
  const from = dirname(join(typesRoot, entryFile))
  const spec = (p: string) => {
    const r = slashed(relative(from, join(typesRoot, p)))
    return r.startsWith(".") ? r : `./${r}`
  }
  return [
    `/// <reference path="${spec("css.d.ts")}" />`,
    ...augmenters.map(a => `import type {} from "${spec(a)}";`),
    "",
  ].join("\n")
}

/** 2 つの組んだパッケージで、作り手から見て違う物: 型（types/ の下のファイル）と、版と files を除いた package.json。違うファイルの名前（パッケージからのパス）を返す。
 * 名指してよい id の一覧も比べる（型に出ない id もある）。
 * 実物の JS は比べない（型が同じなら、中の作りの違い）。手引きも比べない（手引きだけの直しでは版を上げず、次に型が変わる回で届ける） */
export function sdkDifferences(a: string, b: string): string[] {
  const types = (root: string) => {
    const dir = join(root, "types")
    const files = existsSync(dir) ? readdirSync(dir, { recursive: true, encoding: "utf8" }) : []
    return new Map(
      files
        .filter(f => statSync(join(dir, f)).isFile())
        .map(f => [`types/${f.split(sep).join("/")}`, readFileSync(join(dir, f), "utf8")]),
    )
  }
  const manifest = (root: string) => {
    const {
      version: _,
      files: __,
      ...rest
    } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as Record<string, unknown>
    return JSON.stringify(rest)
  }
  const [ta, tb] = [types(a), types(b)]
  const differ = [...new Set([...ta.keys(), ...tb.keys()])].filter(f => ta.get(f) !== tb.get(f))
  if (manifest(a) !== manifest(b)) differ.push("package.json")
  const ids = (root: string) =>
    existsSync(join(root, SDK_PUBLIC_IDS)) ? publicIdsIn(readFileSync(join(root, SDK_PUBLIC_IDS), "utf8")) : new Map()
  if (goneIds(ids(a), ids(b)).length + goneIds(ids(b), ids(a)).length > 0) differ.push(SDK_PUBLIC_IDS)
  return differ.sort()
}

const declFiles = (dir: string): DeclFile[] =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter(f => f.endsWith(".d.ts"))
    .map(f => ({ path: join(dir, f), text: readFileSync(join(dir, f), "utf8") }))

const run = async (cmd: string[], cwd = ROOT) => {
  const p = Bun.spawn(cmd, { cwd, stdout: "pipe", stderr: "pipe" })
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited])
  if (code !== 0) throw new Error(`${cmd.join(" ")} failed (${code}):\n${out}${err}`)
}

const installedVersion = (name: string) =>
  (JSON.parse(readFileSync(join(ROOT, "node_modules", name, "package.json"), "utf8")) as { version: string }).version

export async function buildPluginSdk(to: string, version: string) {
  // tsconfig の outDir は tsconfig の在る所から読まれるので、根からの道にする
  const out = resolve(to)
  rmSync(out, { recursive: true, force: true })
  const types = join(out, "types")
  const js = join(out, "js")
  mkdirSync(out, { recursive: true })
  const entries = Object.values(PLUGIN_SDK_ENTRIES)

  const tsconfig = join(out, "tsconfig.decl.json")
  writeFileSync(
    tsconfig,
    JSON.stringify({
      extends: join(ROOT, "tsconfig.json"),
      compilerOptions: {
        noEmit: false,
        declaration: true,
        emitDeclarationOnly: true,
        typeRoots: [join(ROOT, "node_modules", "@types")],
        rootDir: SRC,
        outDir: types,
      },
      include: [],
      files: [...entries.map(e => join(SRC, `${e}.ts`)), join(SRC, "css.d.ts")],
    }),
  )
  await run([process.execPath, "x", "tsc", "-p", tsconfig])
  rmSync(tsconfig)
  writeFileSync(join(types, "css.d.ts"), readFileSync(join(SRC, "css.d.ts")))
  const augmenters = catalogAugmenters(declFiles(types), types)
  for (const e of entries) {
    const file = join(types, `${e}.d.ts`)
    writeFileSync(file, entryPreamble(`${e}.d.ts`, types, augmenters) + readFileSync(file, "utf8"))
  }

  const external = [...PLUGIN_SDK_DEPENDENCIES, ...PLUGIN_SDK_PEERS, "bun:test"].flatMap(n => [
    "--external",
    n,
    "--external",
    `${n}/*`,
  ])
  const meta = join(out, "sdk.json")
  await run([
    process.execPath,
    "build",
    `--metafile=${meta}`,
    ...entries.map(e => join(SRC, `${e}.ts`)),
    "--root",
    SRC,
    "--outdir",
    js,
    "--splitting",
    "--format",
    "esm",
    "--target",
    "browser",
    ...external,
  ])

  writeLicenses(out, bundledPackages([meta]))
  rmSync(meta)
  const installed = Object.fromEntries(
    [...PLUGIN_SDK_DEPENDENCIES, ...PLUGIN_SDK_PEERS].map(n => [n, installedVersion(n)]),
  )
  writeFileSync(join(out, "GUIDE.md"), readFileSync(GUIDE))
  cpSync(join(dirname(GUIDE), "docs"), join(out, "docs"), { recursive: true })
  writeFileSync(join(out, SDK_MESSAGE_KEYS), messageKeysText(messageKeys()))
  writeExamples(join(out, "examples"))
  writeFileSync(join(out, "package.json"), `${JSON.stringify(pluginSdkPackageJson(version, installed), null, 2)}\n`)
  return { augmenters }
}

if (import.meta.main) {
  const [out, version] = process.argv.slice(2)
  if (!out) throw new Error("usage: bun scripts/plugin-sdk.ts <out> [<version>]")
  const { augmenters } = await buildPluginSdk(resolve(out), version ?? pluginApiVersion())
  console.log(`built ${out} (${augmenters.length} files add to the catalog)`)
}
