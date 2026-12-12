// 開発者プロジェクトに配るパッケージ @matomezu/plugin-sdk を組む: web/src の入口（PLUGIN_SDK_ENTRIES）から、型（types/）と実物の JS（js/）を作る。
// npm-pack.ts が本体と一緒に作り、test/scripts/plugin-sdk.test.ts が組んだ物を作り手と同じ形で確かめる。
//   bun scripts/plugin-sdk.ts <作る先のフォルダ> [<版>]
// 宣言ファイルでは、ビルトインの一覧（plugins/index.ts）が型に畳まれて import が消え、ビルトインが core/catalog に書き足した物が届かない。
// そこで、作った宣言ファイルのうち core/catalog に書き足す物を全部、入口の型から読ませる。
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"
import { slashed } from "./import-graph"
import {
  PLUGIN_SDK_DEPENDENCIES,
  PLUGIN_SDK_ENTRIES,
  PLUGIN_SDK_PEERS,
  pluginSdkPackageJson,
} from "./npm-pack/manifest"

const ROOT = join(import.meta.dir, "..")
const SRC = join(ROOT, "web", "src")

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

/** 2 つの組んだパッケージで、作り手から見て違う物: 型（types/ の下のファイル）と、版を除いた package.json。違うファイルの名前（パッケージからのパス）を返す。
 * 実物の JS は比べない（型が同じなら、中の作りの違い） */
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
    const { version: _, ...rest } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as Record<
      string,
      unknown
    >
    return JSON.stringify(rest)
  }
  const [ta, tb] = [types(a), types(b)]
  const differ = [...new Set([...ta.keys(), ...tb.keys()])].filter(f => ta.get(f) !== tb.get(f))
  if (manifest(a) !== manifest(b)) differ.push("package.json")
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

export async function buildPluginSdk(out: string, version: string) {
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
  await run([
    process.execPath,
    "build",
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

  const installed = Object.fromEntries(
    [...PLUGIN_SDK_DEPENDENCIES, ...PLUGIN_SDK_PEERS].map(n => [n, installedVersion(n)]),
  )
  writeFileSync(join(out, "package.json"), `${JSON.stringify(pluginSdkPackageJson(version, installed), null, 2)}\n`)
  return { augmenters }
}

if (import.meta.main) {
  const [out, version] = process.argv.slice(2)
  if (!out) throw new Error("usage: bun scripts/plugin-sdk.ts <out> [<version>]")
  const { augmenters } = await buildPluginSdk(resolve(out), version ?? pluginApiVersion())
  console.log(`built ${out} (${augmenters.length} files add to the catalog)`)
}
