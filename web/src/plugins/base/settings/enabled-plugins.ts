// 追加プラグインの有効の利用者の設定の項目: 有効にしたプラグインの id の並び。追加プラグインは、足したときは無効で（この並びに無い）、利用者が設定で有効にする。
// 無効のプラグインのウィジェットとコマンドは、画面の UI マッピングに置かない（プラグインは取り外さず、設定に残る。ビルトインプラグインは並びに関わらず有効。
// 土台は role で読む: core/settings.ts の disabledPluginsOf）
import { z } from "zod"
import type { MessageKey } from "../../../core/catalog"
import { BROKEN } from "../../../core/folders"
import type { UnreadableItem } from "../../../core/folders-unreadable"
import type { Warning } from "../../../core/warnings"
import { isBuiltin, type Plugin } from "../../../store/plugin"
import type { PluginProblems, UnmetDependency } from "../../../store/state"
import { kit } from "../kit"

export const ENABLED_PLUGINS = kit.defineSetting({
  id: "enabled-plugins",
  title: "Enabled plugins",
  schema: z.array(z.string()),
  default: [],
  role: "enabled-plugins",
  userOnly: true, // 利用者だけが変える（AI に変えさせず、AI が読む設定にも出さない。画面に置くかは利用者が決める）
})

// プラグイン id を有効・無効にした設定の値（有効にすれば末尾に足し、無効にすれば外す。重ねて足さない）
export function withPluginEnabled(enabled: readonly string[], id: string, on: boolean): readonly string[] {
  const rest = enabled.filter(e => e !== id)
  return on ? [...rest, id] : rest
}

// 入れた追加プラグイン（ビルトインプラグインを除く。入れた順）
export const addedPluginsOf = <P extends Plugin>(plugins: readonly P[]): P[] => plugins.filter(p => !isBuiltin(p))

// プラグイン p を画面に出す名前: 名乗った名前（文言の鍵を t で引く）、無ければ id
export const pluginLabel = (p: Pick<Plugin, "id" | "title">, t: (key: MessageKey) => string): string =>
  p.title ? t(p.title) : p.id

// 追加プラグインの行 1 つに出す問題: unreadable は、そのプラグインの定義のせいで読めない、読めない物のフォルダの直下の物の数（pages は全部がページか。無ければ出さない）、
// warned は、定義の一部が効いていないか、unmet は足りない依存先（依存先の id の順）
export interface RowProblems {
  unreadable: { count: number; pages: boolean } | null
  warned: boolean
  unmet: readonly UnmetDependency[]
}

// プラグイン id の行の問題: 常駐が組んだ problems と、手元の読めない物のフォルダの直下の物 unreadable（完全に消した物は数えない）と、
// この窓が見つけた定義の warning のあるプラグイン own（常駐の problems は、この窓が知らせる前に読んだ物なので足す）
export function rowProblemsOf(
  id: string,
  problems: PluginProblems | undefined,
  unreadable: readonly UnreadableItem[],
  own: readonly string[],
): RowProblems {
  let count = 0
  let pages = true
  for (const item of unreadable) {
    if (!problems?.owners[item.id]?.includes(id)) continue
    count++
    if (item.ref === BROKEN || item.ref.entry.kind !== "page") pages = false
  }
  return {
    unreadable: count > 0 ? { count, pages } : null,
    warned: (problems?.warned.includes(id) ?? false) || own.includes(id),
    unmet: problems?.unmet?.[id] ?? [],
  }
}

// 立つときに読めずに外した追加プラグインの行 1 つ: 出す名前 name（名乗った id。無ければフォルダの名前）と、添えるフォルダの名前 folder
// （id があって、同じ id の行がほかにあるときだけ。無ければ null）と、読めない物を数えるプラグインの id counted（同じ id の行が動いていれば、数はそちらの行に出すので null）
export interface DroppedRow {
  name: string
  folder: string | null
  counted: string | null
}

// 外した追加プラグインの行（running は入れた追加プラグインの id。無効の物も）
export function droppedRowsOf(problems: PluginProblems | undefined, running: readonly string[]): DroppedRow[] {
  const dropped = problems?.dropped ?? []
  return dropped.map(d => {
    if (d.id === undefined) return { name: d.folder, folder: null, counted: null }
    const live = running.includes(d.id)
    const shared = live || dropped.filter(o => o.id === d.id).length > 1
    return { name: d.id, folder: shared ? d.folder : null, counted: live ? null : d.id }
  })
}

// 窓が見つける warning のうち、定義の一部が効いていない物（置けなかったウィジェット。常駐の plugin_problems.go の windowWarnedCodes と同じ）
const WINDOW_WARNED: ReadonlySet<string> = new Set(["W016", "W017"])

// この窓が見つけた warning warnings のうち、定義の一部が効いていないプラグイン
export const windowWarnedOf = (warnings: readonly Warning[]): string[] => [
  ...new Set(warnings.flatMap(w => (WINDOW_WARNED.has(w.code) ? [w.plugin] : []))),
]
