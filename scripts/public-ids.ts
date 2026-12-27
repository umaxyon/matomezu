// 追加プラグインが名指してよい id（規約の「プラグイン」の「プラグインどうしの関係」）を、ビルトインプラグインと土台から集める所。
// scripts/plugin-reference.ts が API リファレンスの一覧（PUBLIC_IDS_DOC）を作り、scripts/release.ts が前に出したプラグインSDK の一覧と比べる
import { readdirSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { parseSync } from "oxc-parser"
import { PARTS, type Part } from "../web/src/core/catalog"
import type { PluginStateDef } from "../web/src/core/def/plugin-state"
import { THEME_TOKENS } from "../web/src/core/def/theme"
import { BUILTIN } from "../web/src/plugins"
import { BASE_KEY_SCOPES } from "../web/src/store/keys"
import { assemble } from "../web/src/store/plugin"

const ROOT = join(import.meta.dir, "..")
const CATALOG = join(ROOT, "web/src/core/catalog.ts")

// リポジトリとプラグインSDK の、一覧のファイルの置き場
export const PUBLIC_IDS_DOC = "internal/plugin/docs/ids.md"
export const SDK_PUBLIC_IDS = "docs/ids.md"
// 文言の鍵の一覧（1 行に 1 つ、JSON の文字列）。守らないので、プラグインSDK にだけ入れる
export const SDK_MESSAGE_KEYS = "message-keys.txt"

// 種類 → id（並べ替えた物）。同じ id が別の種類にもあるので、種類ごとに持つ
export type PublicIds = ReadonlyMap<string, readonly string[]>

// 画面の側の種類は台帳でなく core/catalog.ts の表に並ぶ。表ごとに、一覧の見出しか、一覧に入れない訳を書く
const UI_TABLES: Record<string, string> = {
  SlotTable: "slots",
  WidgetTable: "widgets",
  MenuTable: "menus",
  ContextMenuTable: "contextMenus",
  CapabilityTable: "capabilities",
  ThemeTypeTable: "themeTypes",
}
const OTHER_TABLES: Record<string, string> = {
  MessageTable: "文言の鍵は守らない（消えた物はリリースの本文で知らせる）",
  ItemOptionTable: "鍵はアイテムの id",
  PartDefTable: "鍵は定義の種類の名前",
}

// 定義の種類の、core/catalog.ts の表の名前（pageTypes → PageTypeTable）
const tableOfPart = (part: string) => `${part[0]?.toUpperCase()}${part.slice(1, -1)}Table`

type Interface = { name: string; keys: string[]; inherits: boolean }

// ファイル path が core/catalog.ts に置く interface（そのファイルの中の物か、declare module での書き足し）
function catalogInterfaces(path: string): Interface[] {
  const text = readFileSync(path, "utf8")
  if (path !== CATALOG && !/declare module "[^"]*catalog"/.test(text)) return []
  const { program, errors } = parseSync(path, text)
  if (errors.length > 0) throw new Error(`${path}: ${errors[0]?.message}`)
  const bodies = path === CATALOG ? [program.body] : []
  for (const node of program.body)
    if (
      node.type === "TSModuleDeclaration" &&
      node.id.type === "Literal" &&
      resolve(path, "..", String(node.id.value)) === CATALOG.slice(0, -".ts".length) &&
      node.body
    )
      bodies.push(node.body.body)
  return bodies.flat().flatMap(node => {
    const d = node.type === "ExportNamedDeclaration" ? node.declaration : node
    if (d?.type !== "TSInterfaceDeclaration") return []
    const keys = d.body.body.map(member => {
      if ("key" in member && member.key.type === "Identifier") return member.key.name
      if ("key" in member && member.key.type === "Literal") return String(member.key.value)
      throw new Error(`${path}: ${d.id.name} に、名前を読めないフィールドがある`)
    })
    return [{ name: d.id.name, keys, inherits: d.extends.length > 0 }]
  })
}

const sources = () =>
  readdirSync(join(ROOT, "web/src"), { recursive: true, encoding: "utf8" })
    .filter(f => /(?<!\.d)\.tsx?$/.test(f))
    .map(f => join(ROOT, "web/src", f))

const catalog = () => assemble(BUILTIN).catalog

// 追加プラグインが名指してよい id
export function publicIds(): PublicIds {
  const found = new Map<string, Set<string>>()
  const add = (kind: string, ids: Iterable<string>) => {
    const set = found.get(kind) ?? new Set()
    for (const id of ids) set.add(id)
    found.set(kind, set)
  }

  const { core, store } = catalog()
  const parts = { ...core, ...store } as unknown as Record<Part, ReadonlyMap<string, object>>
  for (const part of Object.keys(PARTS) as Part[])
    add(
      part,
      // ほかのプラグインが値を入れてよいプラグイン状態は、address を持つ宣言だけ
      [...parts[part]]
        .filter(([, def]) => part !== "pluginStates" || (def as PluginStateDef).address !== "none")
        .map(([id]) => id),
    )
  add("keyScopes", Object.keys(BASE_KEY_SCOPES))
  add("tokens", THEME_TOKENS)
  add("tokens", core.tokens.keys())
  for (const def of [...core.items.values(), ...core.pageTypes.values()])
    add(
      "tokens",
      def.tokens.map(t => t.id),
    )
  // スクリーンが中に描く画面のうち、スクリーンの定義の無い物（在る物は screens に入る）
  for (const screen of core.screens.values())
    add(
      "viewsInside",
      Object.keys(screen.viewsInside ?? {}).filter(view => !core.screens.has(view)),
    )

  const partTables = new Set(Object.keys(PARTS).map(tableOfPart))
  for (const path of sources())
    for (const { name, keys, inherits } of catalogInterfaces(path)) {
      const kind = UI_TABLES[name]
      if (kind !== undefined) {
        if (inherits) throw new Error(`${path}: ${name} の extends の中の id は読めない。鍵を並べて書く`)
        add(kind, keys)
      } else if (name.endsWith("Extras"))
        add(
          "fields",
          keys.filter(k => k.includes(":")),
        )
      else if (path === CATALOG && name.endsWith("Table") && !partTables.has(name) && !(name in OTHER_TABLES))
        throw new Error(`${name} の id を一覧に入れるかを scripts/public-ids.ts に書く`)
    }
  return new Map([...found].sort(([a], [b]) => (a < b ? -1 : 1)).map(([kind, ids]) => [kind, [...ids].sort()]))
}

// ビルトインプラグインと土台の、文言の鍵
export const messageKeys = (): string[] => [...catalog().core.messages.keys()].sort()

export function publicIdsDoc(ids: PublicIds): string {
  return [
    "# 名指してよい id の一覧 / Ids your plugin may name",
    "",
    "[日本語](api.ja.md) · [English](api.md)",
    "",
    "ここに並ぶ id を消す・変えるのは、プラグイン API の壊す変更に数えます。ここに無いプラグイン状態とその場の編集は名指さないでください。文言の鍵は載せていません。壊す変更に数えずに変わることがあり、消えた鍵はリリースの本文で知らせます。",
    "",
    "Removing or renaming an id listed here counts as a breaking change of the plugin API. Do not name a plugin state or an in-place edit that is not listed. Message keys are not listed: they can change without a breaking change, and the release notes tell which are gone.",
    "",
    "`:` の無い名前は土台の物です。`fields` は、id の形の名前を持つ定義のフィールドです。 / Names without `:` belong to the host. `fields` are definition fields whose names look like ids.",
    "<!-- bun scripts/plugin-reference.ts -->",
    "",
    ...[...ids].flatMap(([kind, list]) => [`## ${kind}`, "", ...list.map(id => `- \`${id}\``), ""]),
  ].join("\n")
}

// 一覧の文から id を読み戻す
export function publicIdsIn(doc: string): PublicIds {
  const ids = new Map<string, string[]>()
  let list: string[] = []
  for (const line of doc.split(/\r?\n/)) {
    const kind = /^## (.+)$/.exec(line)?.[1]
    if (kind !== undefined) {
      list = []
      ids.set(kind, list)
    }
    const id = /^- `(.+)`$/.exec(line)?.[1]
    if (id !== undefined) list.push(id)
  }
  return ids
}

// 組んだプラグインSDK のフォルダ sdk から、名指してよい id と文言の鍵を読む（ファイルが無ければ投げる。無い版と比べると、消えた物を見落とす）
export const publicIdsOfSdk = (sdk: string): PublicIds => publicIdsIn(readFileSync(join(sdk, SDK_PUBLIC_IDS), "utf8"))
export const messageKeysOfSdk = (sdk: string): string[] =>
  readFileSync(join(sdk, SDK_MESSAGE_KEYS), "utf8")
    .split("\n")
    .filter(line => line !== "")
    .map(line => JSON.parse(line) as string)

export const messageKeysText = (keys: readonly string[]) => `${keys.map(k => JSON.stringify(k)).join("\n")}\n`

// before に在って after に無い id（「種類 id」の形）
export const goneIds = (before: PublicIds, after: PublicIds): string[] =>
  [...before].flatMap(([kind, ids]) => {
    const left = new Set(after.get(kind))
    return ids.filter(id => !left.has(id)).map(id => `${kind} ${id}`)
  })
