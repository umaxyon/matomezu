// 配る型宣言から公開名を拾う。bun scripts/plugin-reference.ts で GitHub と SDK 共通の一覧（公開名と、名指してよい id）を作り直す。
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { parseSync } from "oxc-parser"
import { PLUGIN_SDK_ENTRIES } from "./npm-pack/manifest"
import { buildPluginSdk, pluginApiVersion } from "./plugin-sdk"
import { PUBLIC_IDS_DOC, publicIds, publicIdsDoc } from "./public-ids"

function declarations(path: string) {
  const result = parseSync(path, readFileSync(path, "utf8"))
  if (result.errors.length) throw new Error(`${path}: ${result.errors[0]?.message}`)
  return result
}

// export * の先も辿る。export type と、値と一緒に出した type をどちらも含める。
function namesOf(path: string, seen = new Set<string>()): string[] {
  if (seen.has(path)) return []
  seen.add(path)
  return declarations(path).module.staticExports.flatMap(group =>
    group.entries.flatMap(entry => {
      if (entry.exportName.name) return [entry.exportName.name]
      if (entry.importName.kind !== "AllButDefault" || !entry.moduleRequest) throw new Error(path)
      const base = join(dirname(path), entry.moduleRequest.value)
      return namesOf(existsSync(`${base}.d.ts`) ? `${base}.d.ts` : join(base, "index.d.ts"), seen).filter(
        n => n !== "default",
      )
    }),
  )
}

function kitMembers(types: string) {
  for (const node of declarations(join(types, "store/kit.d.ts")).program.body) {
    if (node.type !== "ExportNamedDeclaration") continue
    const d = node.declaration
    if (d?.type === "TSInterfaceDeclaration" && d.id.name === "PluginKit") {
      return d.body.body.map(member => {
        if ("key" in member && member.key.type === "Identifier") return member.key.name
        throw new Error("unexpected PluginKit member")
      })
    }
  }
  throw new Error("missing PluginKit")
}

// 型だけの名前を見分けるため、同じ入口から組んだ JS の公開名と突き合わせる。
export function referenceIndex(sdk: string) {
  const types = join(sdk, "types")
  const lines = [
    "# 公開名一覧 / SDK index",
    "",
    "[日本語](api.ja.md) · [English](api.md)",
    "",
    "値には型としても使える名前を含みます。 / Values include names that also denote types.",
    "<!-- bun scripts/plugin-reference.ts -->",
    "",
  ]
  const scanner = new Bun.Transpiler({ loader: "js" })
  const list = (heading: string, names: string[]) => {
    if (!names.length) return
    lines.push(`### ${heading}`, "")
    for (const n of names.sort(
      (a, b) => a.toLowerCase().localeCompare(b.toLowerCase(), "en") || a.localeCompare(b, "en"),
    )) {
      lines.push(`- \`${n}\``)
    }
    lines.push("")
  }
  for (const [key, file] of Object.entries(PLUGIN_SDK_ENTRIES)) {
    const name = `matomezu${key.slice(1)}`
    lines.push(`## ${name}`, "")
    const names = new Set(namesOf(join(types, `${file}.d.ts`)))
    const values = scanner.scan(readFileSync(join(sdk, "js", `${file}.js`), "utf8")).exports
    for (const value of values) {
      if (!names.delete(value)) throw new Error(`${name}: missing declaration for ${value}`)
    }
    if (!values.length && !names.size) lines.push("初期化のみ / Side effects only", "")
    list("値 / Values", values)
    list("型のみ / Types only", [...names])
    if (key === ".") list("pluginKit() の戻り値 / Members of pluginKit()", kitMembers(types))
  }
  return lines.join("\n")
}

if (import.meta.main) {
  // プラグインSDK を組むときに docs を写すので、先に書く
  writeFileSync(join(import.meta.dir, "..", PUBLIC_IDS_DOC), publicIdsDoc(publicIds()))
  const dir = mkdtempSync(join(tmpdir(), "plugin-reference-"))
  try {
    const sdk = join(dir, "sdk")
    await buildPluginSdk(sdk, pluginApiVersion())
    writeFileSync(join(import.meta.dir, "../internal/plugin/docs/index.md"), referenceIndex(sdk))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
