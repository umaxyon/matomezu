// 追加プラグインの有効の利用者の設定の項目: 有効にしたプラグインの id の並び。追加プラグインは、足したときは無効で（この並びに無い）、利用者が設定で有効にする。
// 無効のプラグインのウィジェットとコマンドは、画面の UI マッピングに置かない（プラグインは取り外さず、設定に残る。ビルトインプラグインは並びに関わらず有効。
// 土台は role で読む: core/settings.ts の disabledPluginsOf）
import { z } from "zod"
import type { MessageKey } from "../../../core/catalog"
import { BROKEN } from "../../../core/folders"
import type { UnreadableItem } from "../../../core/folders-unreadable"
import type { Params } from "../../../core/i18n/i18n"
import type { Warning } from "../../../core/warnings"
import type { InstallOrigin, PluginProblems, UnmetDependency, VersionChange } from "../../../store/host-state"
import type { Plugin } from "../../../store/plugin"
import { kit } from "../kit"
import type { MovedPlace } from "../library/library-rows"

export const ENABLED_PLUGINS = kit.defineSetting({
  id: "enabled-plugins",
  title: "Added plugins",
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

// プラグイン p を画面に出す名前: 名乗った名前（文言の鍵を t で引く）、無ければ id
export const pluginLabel = (p: Pick<Plugin, "id" | "title">, t: (key: MessageKey) => string): string =>
  p.title ? t(p.title) : p.id

// 有効にしたのに組めなかった訳: 計算が決まった時間で終わらなかった（組む計算 assembly・組んだあとにデータを確かめる計算 data）か、ほか other
type Failure = "assembly" | "data" | "other"

const failureOf = (id: string, problems: PluginProblems | undefined): Failure | null =>
  problems?.failed?.[id] === undefined ? null : (problems.timedOut?.[id] ?? "other")

// 追加プラグインの行 1 つに出す問題: unreadable は、そのプラグインの定義のせいで読めない、読めない物のフォルダの直下の物の数（pages は全部がページか。無ければ出さない）、
// warned は、定義の一部が効いていないか、unmet は足りない依存先（依存先の id の順）、failed は、利用者が有効にしたのに組めず、常駐が無効に戻した訳（常駐が立て直すまで）
export interface RowProblems {
  unreadable: { count: number; pages: boolean } | null
  warned: boolean
  unmet: readonly UnmetDependency[]
  failed: Failure | null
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
    failed: failureOf(id, problems),
  }
}

// 立つときに読めずに外した追加プラグインの行 1 つ: 出す名前 name（名乗った id。無ければフォルダの名前）と、添えるフォルダの名前 folder
// （id があって、同じ id の行がほかにあるときだけ。無ければ null）と、読めない物を数えるプラグインの id counted（同じ id の行が動いていれば、数はそちらの行に出すので null）と、
// アンインストールに渡す id uninstall（保管庫フォルダに入れた物だけ。--plugin の物で写さなかった物は null）
export interface DroppedRow {
  name: string
  folder: string | null
  counted: string | null
  uninstall: string | null
}

// 外した追加プラグインの行（running は入れた追加プラグインの id。無効の物も）
export function droppedRowsOf(problems: PluginProblems | undefined, running: readonly string[]): DroppedRow[] {
  const dropped = problems?.dropped ?? []
  return dropped.map(d => {
    const uninstall = d.uninstall ?? null
    if (d.id === undefined) return { name: d.folder, folder: null, counted: null, uninstall }
    const live = running.includes(d.id)
    const shared = live || dropped.filter(o => o.id === d.id).length > 1
    return { name: d.id, folder: shared ? d.folder : null, counted: live ? null : d.id, uninstall }
  })
}

// 窓が見つける warning のうち、定義の一部が効いていない物（置けなかったウィジェット。常駐の plugin_problems.go の windowWarnedCodes と同じ）
const WINDOW_WARNED: ReadonlySet<string> = new Set(["W016", "W017"])

// この窓が見つけた warning warnings のうち、定義の一部が効いていないプラグイン
export const windowWarnedOf = (warnings: readonly Warning[]): string[] => [
  ...new Set(warnings.flatMap(w => (WINDOW_WARNED.has(w.code) ? [w.plugin] : []))),
]

// 文を作る関数が受ける t（base の文言の鍵を訳す。useMessages(kit) の返す物）
export type Say = (key: Parameters<typeof kit.message>[0] | MessageKey, params?: Params) => string

// 問題の 1 行: 文 text と、読めない物のフォルダを開くボタンを添えるか
export interface Problem {
  text: string
  open?: true
}

// 移る物: 在る所 places の物（合わせて count 件。pages はどれもページか）
export interface Moving {
  places: readonly MovedPlace[]
  count: number
  pages: boolean
}

// アンインストールを確かめている事: 入れた追加プラグイン id（出す名前 plugin・id と版 version）をアンインストールすると、プラグイン stops（出す名前）が止まり、
// moving が読めない物のフォルダへ移り、印 annotations 件が消える
export interface Uninstalling {
  id: string
  plugin: string
  version: string
  stops: readonly string[]
  moving: Moving
  annotations: number
}

// インストール元 o を出す文
export const originText = (o: InstallOrigin, t: Say): string => {
  switch (o.kind) {
    case "path":
      return o.path
    case "npm":
      return o.registry === NPM_REGISTRY
        ? t("npm {name}", { name: o.name })
        : t("npm {name} ({registry})", { name: o.name, registry: o.registry })
    case "url":
      return o.url
    case "upload":
      return t("a zip sent from the browser")
    case "bundled":
      return t("the plugins distributed bundled with matomezu itself")
  }
}

// npm の既定のレジストリ（インストール元の文で、これなら書かない）
const NPM_REGISTRY = "https://registry.npmjs.org/"

// 確かめている事: 設定を next に変えると、moving が読めない物のフォルダへ移り、プラグイン stops（出す名前）が止まる
// インストールを確かめている事: 常駐が読んだ入れる元 staged（名乗った id・出す名前 plugin・版 version・概要 description）と、
// 入っている同じ id の物の版 installed とそこからの変わり方 change、インストール元 origin と入っている物のインストール元 installedOrigin、
// 同じ所から来たか sameOrigin、有効のまま入れ替わるか keepsOn、足りない依存先 unmet。入れると無効に戻るので止まる物 stops（出す名前）と移る物 moving
export interface Installing {
  staged: string
  id: string
  plugin: string
  version: string
  description?: string
  installed?: string
  change: VersionChange
  origin: InstallOrigin
  installedOrigin?: InstallOrigin
  sameOrigin: boolean
  keepsOn: boolean
  unmet: readonly UnmetDependency[]
  stops: readonly string[]
  moving: Moving
}

export interface Asking extends Moving {
  plugin: string
  next: readonly string[]
  stops: readonly string[]
}

// 足りない依存先 u 1 つの行（labelOf は追加プラグイン id を出す名前にする）
const unmetLine = (u: UnmetDependency, labelOf: (id: string) => string, t: Say): Problem => {
  const plugin = labelOf(u.dependency ?? "")
  switch (u.kind) {
    case "missing":
      return { text: t("⚠ Not working: its dependency {plugin} is not added", { plugin }) }
    case "off":
      return { text: t("⚠ Not working: its dependency {plugin} is off", { plugin }) }
    case "version":
      return {
        text: t("⚠ Not working: its dependency {plugin} is v{version}, which does not fit {range}", {
          plugin,
          version: u.version ?? "",
          range: u.range ?? "",
        }),
      }
    case "cycle":
      return { text: t("⚠ Not working: its dependencies form a loop") }
  }
}

// 有効にしたのに組めず、無効に戻された物の行
const failedLine = (why: Failure, t: Say): Problem => {
  switch (why) {
    case "assembly":
      return { text: t("⚠ Turned off because it did not finish loading. Tell its maker") }
    case "data":
      return { text: t("⚠ Turned off because checking your data with it did not finish. Tell its maker") }
    case "other":
      return { text: t("⚠ It could not be turned on. Tell its maker. Ask the AI for the reason") }
  }
}

// 常駐が数えた問題の行（足りない依存先・読めない物のフォルダにある物・定義の一部が効いていない）
export const hostLines = (
  { unreadable: count, warned, unmet, failed }: RowProblems,
  labelOf: (id: string) => string,
  t: Say,
): Problem[] => [
  ...(failed ? [failedLine(failed, t)] : []),
  ...unmet.map(u => unmetLine(u, labelOf, t)),
  ...(count
    ? [
        {
          text: t(
            count.pages
              ? "⚠ {count} pages of this plugin are in the unreadable folder"
              : "⚠ {count} items of this plugin are in the unreadable folder",
            { count: count.count },
          ),
          open: true as const,
        },
      ]
    : []),
  ...(warned ? [{ text: t("⚠ Some of its definitions do not work. Ask the AI for details") }] : []),
]

// プラグイン id の行の問題の行（この窓で描く所が止まった物と、有効なら常駐が数えた問題。無効でも、組めずに無効に戻された物はそう出す）。from は問題の元になる物（stopped は描く所が止まったプラグインの id、enabled は有効なプラグインの id、
// problems・unreadable・own は rowProblemsOf に渡す物）
export const problemsOf = (
  id: string,
  from: {
    stopped: ReadonlySet<string>
    enabled: readonly string[]
    problems: PluginProblems | undefined
    unreadable: readonly UnreadableItem[]
    own: readonly string[]
  },
  labelOf: (id: string) => string,
  t: Say,
): readonly Problem[] => {
  const failure = failureOf(id, from.problems)
  return [
    ...(from.stopped.has(id)
      ? [{ text: t("⚠ An error occurred while drawing on this screen (it goes away when you reload)") }]
      : []),
    ...(from.enabled.includes(id)
      ? hostLines(rowProblemsOf(id, from.problems, from.unreadable, from.own), labelOf, t)
      : failure
        ? [failedLine(failure, t)]
        : []),
  ]
}
