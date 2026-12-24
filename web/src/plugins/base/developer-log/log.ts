// 実行ログの行の計算: 呼び出しの行に出すアクション・対象と、プラグインと失敗での絞り込み（純粋）
import { splitId } from "../../../core/names"
import type { DeveloperLogCall, DeveloperLogWarning } from "../../../store/host-state"

// プラグインで絞らないときの値
export const ALL_PLUGINS = ""

const ownersOf = (ids: readonly string[]): string[] => ids.flatMap(id => splitId(id).owner ?? [])

// 呼び出しに関わるプラグイン: 頼んだアクションの持ち主と、止めた認可ステップの持ち主（読む呼び出しなどは空で、「すべて」のときだけ出る）
export const pluginsOfCall = (call: DeveloperLogCall): readonly string[] => [
  ...new Set(ownersOf([...call.actions.map(a => a.action), ...(call.permission ? [call.permission] : [])])),
]

// 選べるプラグイン（id の順）
export const pluginsIn = (plugins: readonly (readonly string[])[]): readonly string[] =>
  [...new Set(plugins.flat())].filter(p => p !== "").sort()

// 出す呼び出し（新しい順）。failuresOnly は、断られた物と失敗した物だけ
export const shownCalls = (
  calls: readonly DeveloperLogCall[],
  plugin: string,
  failuresOnly: boolean,
): readonly DeveloperLogCall[] =>
  calls
    .filter(c => (plugin === ALL_PLUGINS || pluginsOfCall(c).includes(plugin)) && !(failuresOnly && c.outcome === "ok"))
    .reverse()

export const shownWarnings = (
  warnings: readonly DeveloperLogWarning[],
  plugin: string,
): readonly DeveloperLogWarning[] => warnings.filter(w => plugin === ALL_PLUGINS || w.plugin === plugin)

// 行のアクションの文: 頼んだアクションの id（並べて頼んで断られたら、断られた物を先に）。perform でなければツールの名前
export function calledText(call: DeveloperLogCall): string {
  if (call.actions.length === 0) return call.tool
  const refused = call.actions[call.at ?? 0]
  const rest = call.actions.filter(a => a !== refused)
  return [...(refused ? [refused] : []), ...rest].map(a => a.action).join(", ")
}

// 対象の文: 断られたアクション（無ければ 1 つめ）の対象の、種類の名前（names）と id。読む呼び出しは読んだ先。無ければ空
export function targetText(call: DeveloperLogCall, names: Readonly<Record<string, string>>): string {
  const on = call.actions[call.at ?? 0]?.on
  if (!on) return call.read ?? ""
  return Object.entries(on)
    .map(([kind, id]) => `${names[kind] ?? kind} ${id}`)
    .join(", ")
}

// 秒までの時刻（02:03:04 など。画面の言語 lang の書き方）
export const clockText = (at: string, lang: string): string =>
  new Intl.DateTimeFormat(lang, { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(at))
