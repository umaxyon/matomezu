// warning の表: 止めるほどではない間違い。止めずに、その物（定義の 1 行・ブック 1 冊など）だけを効かなくする。
// error（core/errors.ts）と違い、止めない（インスタンスは作り、ほかは動く）。
// 番号の決まりは error の表と同じ（いちばん大きい番号を消すときに、コメントで表に残すのも）。文は開発者に向けたもので、画面には出さない（実行ログには出す）。{name} は渡す値で置き換える
export const WARNINGS = {
  W001: "pageType {type}: without names {action}, which is not attached to it",
  W002: "pageType {type}: add names {action}, which is already attached to it",
  W003: "command {command}: performs {action}, which is not in the catalog",
  W005: "book {book} ({title}): it does not fit the shape of a book",
  W006: "book {book} ({title}): it breaks the rules of its lineup",
  W007: "{kind} {id} ({title}): it has {missing}, not in the catalog (kept as they are)",
  W008: "key {key} in {scope} for {command}: a builtin plugin's key is there (not used)",
  W010: "layout {layout}: {kind} {id} is skipped, as its plugin is not there",
  W012: "tool {tool}: performs {action}, which is not in the catalog",
  W013: "controlCenter {controlCenter}: fixedUserSettings names {setting}, which is not a user setting",
  W014: "theme {theme}: textColors names {textColor}, which is not in the catalog",
  W015: "theme {theme}: token {token} is {value}, which is not {expected} (not used)",
  W016: "widget {widget}: place names {target} in slot {slot}, which is not there (not placed)",
  W017: "widget {widget}: place in slot {slot} names both before and after (not placed)",
  W018: "page {page}: annotation {id} is a {annotation}, which is not in the catalog (kept as it is, not used)",
  W019: "page {page}: annotation {id} does not fit {annotation} (kept as it is, not used)",
  W020: "theme {theme}: token {token} is {light} when light and {dark} when dark, but only colors can differ (it does not work)",
  W021: "key {key} in {scope} for {command}: added plugin {other}'s key is there first (not used)",
  W022: "mail {id} is a {mail}, which is not in the catalog (kept as it is, shown as mail)",
  W023: "mail {id} does not fit {mail} (kept as it is, shown as mail)",
  W024: "record {id} is a {subject}, which is not in the catalog (kept as it is, not used)",
  W025: "record {id} does not fit {subject} (kept as it is, not used)",
  W026: "enum value {id}: its enum {enum} is not in the catalog (not used)",
  W027: "book {book} ({title}): {pages} page(s) are of type {type}, which is not in the catalog (kept as they are, not readable)",
  W028: "book {book} ({title}): {pages} page(s) do not fit the shape of their type (kept as they are, not readable)",
  W029: "book {book} ({title}): {pages} page(s) break the rules of their type (kept as they are, not readable)",
  W030: "the library: its home and folders break the rules of the tree (kept as they are; actions on the library are refused)",
  W031: "key {key} in {scope} for {command}: the key scope is not in the catalog (not used)",
  W032: "the library: {count} thing(s) cannot be read now and are kept in the unreadable folder, out of the library ({reasons}); they come back when they can be read",
  W033: "the library: the unreadable things could not be moved to or back from the unreadable folder ({reason}); while unreadable things stay in the library, actions on the library are refused",
  W034: "follow step of plugin {plugin}: what it watches, {kind}, is not in the catalog (not used)",
  W035: "added plugin in {dir}: it could not be read when the host started, so it is not added ({reason})",
  W036: "mail {mail}: inboxSection names {section}, which is not an inbox section in the catalog (its mail goes in the section of its sender)",
  W037: "added plugin: the user turned it on, but it could not be assembled, so matomezu turned it off ({reason})",
  W038: "item {item} drawn with {theme}: a color of its aiPaint cannot be computed (AI is told unknown; write the theme's colors and aiPaint with #hex, rgb(), color-mix(in srgb, …) and var())",
  W039: "action {id}: truncatedFix is written on an action whose target is not page, so it is never asked (AI is not told this action as a fix)",
  W040: "command {id}: choosesPage names {kind} {name}, which is not in the catalog (the command is never given a chosen page)",
  W041: "book {book} ({title}): {pages} page(s) were written by a newer version of a plugin than the one added (kept as they are, not readable; they come back when the plugin is updated)",
  W042: "record {id} of {subject} was written by a newer version of its plugin than the one added (kept as it is, not used; it comes back when the plugin is updated)",
  W043: "record {id} of {subject}: {pages} page copy(s) could not be moved to the versions of their definitions (kept as they are, shown as unreadable)",
  W044: "language pack {id}: alsoFor {tag} is the language {other} itself (not used for choosing {lang})",
  W045: "language pack {id}: alsoFor {tag} is in the alsoFor of {other} too (neither is chosen from {tag})",
  W046: "widget {widget}: it can be put in the arrangeable slot {slot} but has no title (the arrangement screen names it with the plugin's name)",
  W047: "command {id}: drawsConnector {connector} is not used ({why}), so this command does not draw from the connect handles",
  W048: "action {id}: no control center allows it (the user changes the settings on the settings screen), so it is always refused",
  W049: "added plugin: {what} keeps taking too long, so matomezu stops it each time and tries again later",
} as const

export type WarningCode = keyof typeof WARNINGS

// 1 つの warning: 種類（番号）・どのプラグインの warning か・文に埋める値
export interface Warning {
  code: WarningCode
  plugin: string
  params: Readonly<Record<string, string>>
}

export const warning = (code: WarningCode, plugin: string, params: Readonly<Record<string, string>>): Warning => ({
  code,
  plugin,
  params,
})

// 値を文に埋めた warning（エンジンが常駐に渡す形。常駐は番号とプラグインを、文から切り出さずに読む）
export interface WarningLine {
  code: WarningCode
  plugin: string
  text: string
}

export const warningLine = (n: Warning): WarningLine => ({
  code: n.code,
  plugin: n.plugin,
  text: WARNINGS[n.code].replace(/\{(\w+)\}/g, (whole, name: string) => n.params[name] ?? whole),
})

// 開発者に見せる 1 行（番号・プラグイン・文。常駐の engine.Warning の String と同じ形）
export function warningText(n: Warning): string {
  const line = warningLine(n)
  return `${line.code} ${line.plugin}: ${line.text}`
}
