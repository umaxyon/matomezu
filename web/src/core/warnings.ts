// warning の表: 止めるほどではない間違い。止めずに、その物（定義の 1 行・ブック 1 冊など）だけを効かなくする。
// error（core/errors.ts）と違い、止めない（インスタンスは作り、ほかは動く）。
// 番号は一度付けたら変えず、消した番号も使い回さない。文は開発者に向けたもので、画面には出さない。{name} は渡す値で置き換える
export const WARNINGS = {
  W001: "pageType {type}: without names {action}, which is not attached to it",
  W002: "pageType {type}: add names {action}, which is already attached to it",
  W003: "command {command}: performs {action}, which is not in the catalog",
  W005: "book {book} ({title}): it does not fit the shape of a book",
  W006: "book {book} ({title}): it breaks the rules of its lineup or of a page type",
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
  W034: "follow step of plugin {plugin}: the kind it watches, {kind}, is not in the catalog (not used)",
  W035: "added plugin in {dir}: it could not be read when the host started, so it is not added ({reason})",
} as const

export type WarningCode = keyof typeof WARNINGS

// 番号ごとに、設定の追加プラグインの行のどれに出すか: definition は「定義の一部が効いていない」、unreadable は「読めない物のフォルダにある」（読めない物の持ち主で数える）、
// dropped は「起動のときに外した」、null は出さない（データの側の問題・持ち主の無い物。AI の actions の warnings にだけ出る）
export const SETTINGS_ROW_LINE: Readonly<Record<WarningCode, "definition" | "unreadable" | "dropped" | null>> = {
  W001: "definition",
  W002: "definition",
  W003: "definition",
  W005: null,
  W006: null,
  W007: null,
  W008: "definition",
  W010: null,
  W012: "definition",
  W013: "definition",
  W014: "definition",
  W015: "definition",
  W016: "definition",
  W017: "definition",
  W018: null,
  W019: null,
  W020: "definition",
  W021: "definition",
  W022: null,
  W023: null,
  W024: null,
  W025: null,
  W026: "definition",
  W027: "unreadable",
  W028: "unreadable",
  W029: "unreadable",
  W030: null,
  W031: "definition",
  W032: null,
  W033: null,
  W034: "definition",
  W035: "dropped",
}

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

// 開発者に見せる 1 行（番号と文。常駐のログなど）
export function warningText(n: Warning): string {
  const text = WARNINGS[n.code].replace(/\{(\w+)\}/g, (whole, name: string) => n.params[name] ?? whole)
  return `${n.code} ${n.plugin}: ${text}`
}
