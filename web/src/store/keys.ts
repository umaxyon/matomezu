// キーバインド: プラグインの既定と利用者の変更から、効いているキーバインドの表を作り、押したキーをコマンドに引く。
// 同じ範囲・同じキーのキーバインドは並べ（利用者 → ビルトインプラグイン → 追加プラグインの id の順）、効くのは先頭の 1 つだけ（先勝ち）。
// 範囲が違えば狭いほうが先（引く側が決める）

import type {
  BaseKeyScope,
  CommandId,
  CommandTable,
  KeyExtras,
  KeyScopeExtras,
  KeyScopeId,
  KeyScopeTable,
  MessageKey,
} from "../core/catalog"
import type { CoreCatalog } from "../core/core-catalog"
import type { Inspected, Source, Step } from "../core/inspect"
import { type KeyBinding, type KeyChanges, normalizeKey, sameBinding } from "../core/keys"
import { NO_PAGE, NO_STAGE, NOTHING_OPENED, openedPage } from "../core/stage"
import { bookScreenCurrent, currentScreen, stageIn } from "../core/window"
import type { CommandArgs } from "./commands"
import { openedAt } from "./dialogs"
import type { MatomezuState } from "./state"

// キーの範囲が、そこに置くキーバインドに呼ばせるコマンド: ステージで呼ぶコマンド（stage）か、スクリーンから呼ぶコマンド（screen）か。
// ステージに属さない要素（ダイアログ・右クリックのメニュー・左サイドパネルなど、ステージを並べないスクリーンでも出る物）が名乗る範囲は screen。
// stage の範囲にはスクリーンから呼ぶコマンドも置ける（スクリーンから呼ぶコマンドはステージからも呼べる）
export type KeyScopeCommandsFrom = "stage" | "screen"

// 土台のキーの範囲: 題名と、そこに置くキーバインドが呼ぶコマンド
export const BASE_KEY_SCOPES = {
  global: { title: "Whole screen", commandsFrom: "stage" },
  stage: { title: "Stage", commandsFrom: "stage" },
  dialog: { title: "While a dialog is open", commandsFrom: "screen" },
  menu: { title: "While a context menu is open", commandsFrom: "screen" },
  picker: { title: "While the right-press menu is open", commandsFrom: "screen" },
  screen: { title: "Screens without stages", commandsFrom: "screen" },
  text: { title: "While writing text", commandsFrom: "screen" }, // テキストFormの中（テキストFormに任せたキーを、その要素の範囲の次に引く）
} as const satisfies Readonly<Record<BaseKeyScope, { title: MessageKey; commandsFrom: KeyScopeCommandsFrom }>>

// 範囲 S に置くキーバインドが呼ぶコマンド（プラグインの範囲は KeyScopeTable の定義の型から）
type CommandsFromOf<S extends KeyScopeId> = S extends BaseKeyScope
  ? (typeof BASE_KEY_SCOPES)[S]["commandsFrom"]
  : S extends keyof KeyScopeTable
    ? KeyScopeTable[S] extends { commandsFrom: infer F }
      ? F
      : never
    : never

// コマンド C を置ける範囲: スクリーンから呼ぶコマンドと、スクリーンで呼ばれたときの定義（onScreen）を持つコマンドはどの範囲にも、ほかのステージで呼ぶコマンドは stage の範囲だけ
type ScopeFor<C extends CommandId> = CommandTable[C] extends { from: "screen" } | { onScreen: object }
  ? KeyScopeId
  : { [S in KeyScopeId]: CommandsFromOf<S> extends "stage" ? S : never }[KeyScopeId]

// プラグインが書く既定のキーバインド 1 つ（kit.defineKey で書き、id と題名に頭が付く）。コマンドの引数の型が、args の型になる（引数の無いコマンドには書かない）。
// title は、設定画面で行を見分ける題名（無ければコマンドの題名）。args を書くキーバインドは、同じコマンドを args で分けるので title が要る。
// scope は、コマンドを置ける範囲（ScopeFor）だけ
export type KeyDef = {
  [C in CommandId]: {
    id: string
    key: string
    command: C
    scope: ScopeFor<C>
  } & (CommandArgs<C> extends [] ? { args?: undefined; title?: string } : { args: CommandArgs<C>[0]; title: string }) &
    KeyExtras
}[CommandId]

// プラグインのキーの範囲: id と、画面に出す題名（設定画面の見出しなど。kit.defineKeyScope で書き、id と題名に頭が付く）と、
// そこに置くキーバインドが呼ぶコマンド（KeyScopeCommandsFrom）
export interface KeyScopeDef extends KeyScopeExtras {
  id: string
  title: string
  commandsFrom: KeyScopeCommandsFrom
}

// 既定の 1 行と、それを書いたプラグイン（キーはそろえた書き方）
export interface DefaultKey {
  id: string // 既定のキーバインドの id（KeyDef の id）
  title?: string // 設定画面で見分ける題名（KeyDef の title）
  binding: KeyBinding
  plugin: string
  builtin: boolean
}

// 表の 1 行。from は誰の行か
export interface KeyEntry {
  binding: KeyBinding
  from: "user" | "builtin" | "plugin"
  plugin: string | null // 既定の行を書いたプラグイン（利用者の行は null）
}

// 使わなかった既定の行と、その理由（利用者が外した）
interface DroppedKey {
  entry: KeyEntry
  reason: "removed"
}

export interface KeyTable {
  active: readonly KeyEntry[] // 先の順（利用者の行は後に足したものが先）。同じ範囲・同じキーなら、先頭の行だけが効く
  dropped: readonly DroppedKey[]
}

// 既定と利用者の変更から、表を作る。利用者の行で読めないキーのものは使わない
export function keyTable(defaults: readonly DefaultKey[], changes: KeyChanges): KeyTable {
  const user: KeyEntry[] = changes.added
    .flatMap(b => {
      const key = normalizeKey(b.key)
      return key ? [{ binding: { ...b, key }, from: "user" as const, plugin: null }] : []
    })
    .reverse()
  const builtin: KeyEntry[] = []
  const plugin: KeyEntry[] = []
  const dropped: DroppedKey[] = []
  for (const d of defaults) {
    const entry: KeyEntry = { binding: d.binding, from: d.builtin ? "builtin" : "plugin", plugin: d.plugin }
    if (changes.removed.some(r => sameBinding(r, d.binding))) dropped.push({ entry, reason: "removed" })
    else (d.builtin ? builtin : plugin).push(entry)
  }
  // 追加プラグインは id の順（読み込んだ順は環境で変わるため）。同じプラグインの中は書いた順
  const byPlugin = plugin
    .map((e, i) => ({ e, i }))
    .sort((a, b) => (a.e.plugin ?? "").localeCompare(b.e.plugin ?? "") || a.i - b.i)
    .map(x => x.e)
  return { active: [...user, ...builtin, ...byPlugin], dropped }
}

// その範囲で、そのキー（そろえた書き方）の先頭の行（効く行）
export function findKey(table: KeyTable, scope: string, key: string): KeyEntry | undefined {
  return table.active.find(e => e.binding.scope === scope && e.binding.key === key)
}

// そのコマンドに効いている行（ほかの行に負けていないもの。並びは勝つ順）。メニューにキーを添えるのに使う
export function keysOf(table: KeyTable, command: string): KeyEntry[] {
  return table.active.filter(e => e.binding.command === command && findKey(table, e.binding.scope, e.binding.key) === e)
}

// メニューやヒントにそのコマンドのキーとして出す行: そのコマンドに効いている行の先頭。無ければ、keyLabelFrom に書いたコマンドに効いている行の先頭（表示だけ借りる）
export function keyShownFor(
  table: KeyTable,
  commands: ReadonlyMap<string, { keyLabelFrom?: string }>,
  command: string,
): KeyEntry | undefined {
  const own = keysOf(table, command)[0]
  if (own) return own
  const from = commands.get(command)?.keyLabelFrom
  return from === undefined ? undefined : keysOf(table, from)[0]
}

// キーを引く範囲の広さ: 名乗った範囲から外へ土台の範囲まで（outward）か、名乗った範囲だけ（named。テキストFormの中で押したキーを、そのテキストFormが名乗った範囲だけで引く）
export type KeyReach = "outward" | "named"

// 押したキーを引く範囲の並び（狭いものから）。右クリックのメニュー・右プレスメニュー・ダイアログは開いている間ほかを止める。カレントスクリーンがステージを並べないスクリーンの間は、土台の範囲として screen だけを引く。
// scopes はプラグインの範囲（押した所の要素が名乗ったもの。狭いものから）、shown はカレントのステージのプレゼンテーションが名乗った範囲（ステージの範囲の前に探す）
export function keyScopes(
  open: { menu: boolean; picker?: boolean; dialog: boolean; center?: boolean },
  scopes: readonly string[] = [],
  shown?: string,
  reach: KeyReach = "outward",
): string[] {
  if (reach === "named") return [...scopes]
  if (open.menu) return [...scopes, "menu"]
  // 右プレスメニューは焦点を取らないので、押した所の要素が名乗った範囲は、右プレスメニューの外の物（引かない）
  if (open.picker) return ["picker"]
  if (open.dialog) return [...scopes, "dialog"]
  // カレントスクリーンがステージを並べないスクリーンの間は、ステージの範囲（stage・global・プレゼンテーションの範囲）を引かない
  if (open.center) return [...scopes, "screen"]
  return [...scopes, ...(shown && !scopes.includes(shown) ? [shown] : []), "stage", "global"]
}

// 押したキーの宛先と、引く範囲を選ぶのに要る物。stage はコマンドを呼ぶ所（ステージか、ステージを持たないスクリーンの id）、
// open は開いている物（keyScopes に渡す）、shown は宛先のステージのプレゼンテーションが名乗ったキーの範囲
interface KeyTarget {
  stage: string
  open: { menu: boolean; picker: boolean; dialog: boolean; center: boolean }
  shown: string | undefined
}

// 押したキーの宛先: 右クリックのメニューを開いた所（ステージか、ステージを並べないスクリーン）・右プレスメニューを開いた所・ダイアログを開いたステージ。
// 無ければ（ステージを並べないスクリーンで開いたダイアログも）、カレントスクリーンのカレントのステージ（ステージを並べなければ、そのスクリーン）
export function keyTargetOf(
  state: Pick<MatomezuState, "contextMenu" | "dialog" | "window" | "picker">,
  catalog: Pick<CoreCatalog, "pageTypes" | "presentations">,
): KeyTarget {
  const { contextMenu, dialog, window } = state
  // 右プレスメニューを開いた所（ステージか、ステージを並べないスクリーン）
  const picker = state.picker ? openedAt(state.picker) : undefined
  const opener = dialog && dialog.stage !== NO_STAGE ? dialog.stage : undefined
  const current = currentScreen(window)
  const stage =
    (contextMenu ? openedAt(contextMenu) : undefined) ?? picker ?? opener ?? current.stages?.current ?? current.id
  // プレゼンテーションのキーの範囲は、ページを開いているときだけ（空のバインダでは、プレゼンテーションのビューを描かない）
  const shownPage = openedPage(stageIn(window, stage)?.opened ?? NOTHING_OPENED)
  const type = shownPage === NO_PAGE ? undefined : shownPage.type
  const presentation = type && catalog.pageTypes.get(type)?.presentation
  const shown = presentation ? catalog.presentations.get(presentation)?.keyScope : undefined
  const open = {
    menu: contextMenu !== null,
    picker: picker !== undefined,
    dialog: dialog !== null,
    center: !bookScreenCurrent(window),
  }
  return { stage, open, shown }
}

const sourceOf = (e: KeyEntry, dropped?: DroppedKey["reason"]): Source => ({
  source: "key",
  from: e.from,
  plugin: e.plugin,
  binding: e.binding,
  ...(dropped ? { dropped } : {}),
})

// 問い合わせ: その範囲のそのキーが、どのコマンドに決まったか。ステップは勝つ順の行と、使わなかった既定の行（値は null）
export function inspectKey(table: KeyTable, q: { scope: string; key: string }): Inspected<string> {
  const key = normalizeKey(q.key)
  const hits = (e: KeyEntry) => e.binding.scope === q.scope && e.binding.key === key
  const steps: Step<string>[] = [
    ...table.active.filter(hits).map(e => ({ from: sourceOf(e), value: e.binding.command })),
    ...table.dropped.filter(d => hits(d.entry)).map(d => ({ from: sourceOf(d.entry, d.reason), value: null })),
  ]
  const hit = steps[0]?.value != null ? steps[0] : undefined
  return { value: hit?.value ?? null, decidedBy: hit?.from ?? null, steps }
}
