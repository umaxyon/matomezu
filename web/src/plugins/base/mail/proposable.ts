// 利用者限定の提案対象: 利用者だけの（userOnly）アクションと利用者の設定の項目のうち、AI が変更提案郵便（ask.ts）で利用者に頼める物。
// 定義に、base が拡張ポイントで書き足すフィールド proposable を書いた物だけが当たる。アクションは、引数で変わる所を全部答える（利用者はそれを見て許すので、
// 答えていない所が変わってはいけない）。設定の項目は、項目の名前と値から base が変わる所を作る
import type { z } from "zod"
import type { PaletteName } from "../../../core/color"
import type { CatalogCheckDef, CoreCatalog } from "../../../core/core-catalog"
import { type ActionContext, BASE_TARGETS, type Declined, type RecordRead } from "../../../core/def/action"
import type { SettingDef } from "../../../core/def/setting"
import type { Naming } from "../../../core/entry-titles"
import { problem } from "../../../core/errors"
import type { Library } from "../../../core/folders"
import { NO_RECORD } from "../../../core/records"
import { sameData } from "../../../core/same"
import { settingSchema } from "../../../core/settings"
import { kit } from "../kit"

// 郵便に出す字: そのままの字 text か、利用者の言語で組む文言の鍵 message（頭の付いた鍵。kit.message で作る）と文に入れる値 params か、それを並べた物 list
type ProposedWord =
  | { text: string }
  | { message: string }
  | { message: string; params: Readonly<Record<string, string | number>> }
// 色の値は、代表色 color の色見本と、その名前 label で出す
export type ProposedText =
  | ProposedWord
  | { list: readonly ProposedWord[] }
  | { color: PaletteName; label: ProposedWord }

// 変わる所 1 つ: どこか where（外から中への道。例: プロジェクト matomezu > レーン「作業中」> プロンプト）と、今の値 before と、変えたあとの値 after（値が無ければ空の text）
export interface ProposedChange {
  where: readonly ProposedText[]
  before: ProposedText
  after: ProposedText
}

// 変わる所と一緒に起きる事 1 つ（宛先の物のほかに変わる物。例: 消すレーンのチケットは未分類になる）
export interface ProposedFollow {
  follows: ProposedText
}

// 変わる所を答えるときの読み口（reads が答えた物だけが読める）: レコード 1 件（無ければ none）と、keysOnly で読んだ種類の索引キー（id → キー）
export interface ProposableRead {
  record(subject: string, id: string): unknown
  readonly keys: NonNullable<ActionContext["keys"]>
}

// 書庫を読む物（readsLibrary）が、変わる所を答えるときに受ける物: 読み口と、書庫のページメタと並びと、エントリの名前を引く決まり
export interface ProposableLibraryRead extends ProposableRead {
  readonly library: Library
  readonly naming: Naming
}

export interface ProposableAction {
  // changes が読むレコード（on は宛先のレコードの id、宛先が無ければ none。宛先のレコードも書く）
  reads(args: unknown, on: string | typeof NO_RECORD, catalog: CoreCatalog): readonly RecordRead[]
  // 引数 args で行うと変わる所と、一緒に起きる事の全部。今の値から決め、行う事を試さない。頼めない引数なら断る（文は AI に見せる英語）
  changes(
    args: unknown,
    on: string | typeof NO_RECORD,
    read: ProposableRead,
  ): readonly (ProposedChange | ProposedFollow)[] | Declined
}

// 書庫のページメタと並びも読んで答える物（書庫が対象のアクション。proposableInLibrary で作る）。changes の read は ProposableLibraryRead になる
export interface ProposableInLibrary extends ProposableAction {
  readsLibrary: true
}

declare module "../../../core/catalog" {
  interface ActionExtras {
    // AI が利用者に頼める、利用者だけのアクション（レコードか書庫が対象の物だけ。proposable で作る）
    proposable?: ProposableAction | ProposableInLibrary
  }
  interface SettingExtras {
    // AI が利用者に頼める、利用者だけの設定の項目（今の値も AI に見せる）
    proposable?: true
  }
}

// アクションの定義に書く proposable を作る。args はアクションの引数の形（形に合わない引数は、ここで断る）
export function proposable<A>(
  args: z.ZodType<A>,
  def: {
    reads(args: A, on: string | typeof NO_RECORD): readonly RecordRead[]
    changes(
      args: A,
      on: string | typeof NO_RECORD,
      read: ProposableRead,
    ): readonly (ProposedChange | ProposedFollow)[] | Declined
  },
): ProposableAction {
  return {
    reads: (given, on) => {
      const parsed = args.safeParse(given)
      return parsed.success ? def.reads(parsed.data, on) : []
    },
    changes: (given, on, read) => {
      const parsed = args.safeParse(given)
      if (parsed.success) return def.changes(parsed.data, on, read)
      const issue = parsed.error.issues[0]
      return {
        declined: `the args of the change do not match the action's args: ${issue?.path.join(".") || "args"}: ${issue?.message ?? "wrong form"}`,
      }
    },
  }
}

// 書庫が対象のアクションの proposable を作る（base の中だけで使う）。reads は機能台帳から、changes は読んだ書庫からも答える
export function proposableInLibrary<A>(
  args: z.ZodType<A>,
  def: {
    reads(catalog: CoreCatalog): readonly RecordRead[]
    changes(args: A, read: ProposableLibraryRead): readonly (ProposedChange | ProposedFollow)[] | Declined
  },
): ProposableInLibrary {
  const made = proposable(args, {
    reads: () => [],
    changes: (given, _on, read) => def.changes(given, read as ProposableLibraryRead),
  })
  return { ...made, readsLibrary: true, reads: (_args, _on, catalog) => def.reads(catalog) }
}

// 名前 where の所の値が before から after に変わるなら、その 1 つ（同じなら空）
export const proposedChange = (
  where: readonly ProposedText[],
  before: ProposedText,
  after: ProposedText,
): readonly ProposedChange[] => (sameData(before, after) ? [] : [{ where, before, after }])

// 入り切りの値の見せ方
export const onOffText = (on: boolean): ProposedText => ({
  message: on ? kit.message("Switched on") : kit.message("Switched off"),
})

// AI が頼める利用者の設定の項目（機能台帳の並び）
export const proposableSettings = (catalog: CoreCatalog): readonly SettingDef[] =>
  [...catalog.userSettings.values()].filter(d => d.proposable)

// 設定の項目 def の値 value の見せ方
function settingText(def: SettingDef, value: unknown): ProposedText {
  if (typeof value === "boolean") return onOffText(value)
  if (value === undefined || value === null) return { text: "" }
  const title = typeof value === "string" ? def.optionTitles?.[value] : undefined
  if (title !== undefined) return { message: title }
  return { text: typeof value === "string" ? value : JSON.stringify(value) }
}

// 設定の項目 id を値 value（null は既定に戻す）にすると変わる所。setting は今の値の読み口（無ければ既定を返す）
export function settingChanges(
  catalog: CoreCatalog,
  id: string,
  value: unknown,
  setting: (id: string) => unknown,
): readonly ProposedChange[] | Declined {
  const def = catalog.userSettings.get(id)
  if (!def?.proposable) return { declined: `${id} is not a setting you can ask the user to change (see actions)` }
  const parsed = value === null ? undefined : settingSchema(catalog, def, "user").safeParse(value)
  if (parsed && !parsed.success)
    return {
      declined: `the value of ${id} does not fit the setting: ${parsed.error.issues[0]?.message ?? "wrong form"}`,
    }
  return proposedChange(
    [{ message: def.title }],
    settingText(def, setting(id)),
    settingText(def, parsed ? parsed.data : def.default),
  )
}

// アクションの文脈 ctx から、変わる所を答えるときの読み口を作る
export const readerOf = (
  ctx: Pick<ActionContext, "records" | "keys" | "library" | "naming">,
): ProposableLibraryRead => ({
  record: (subject, id) => ctx.records?.[subject]?.[id] ?? NO_RECORD,
  keys: ctx.keys ?? {},
  library: ctx.library ?? { pages: {}, folders: {} },
  naming: ctx.naming,
})

// proposable は、利用者だけの物にだけ書ける: アクションは、窓の中だけの物でも、自分だけのアクションバルクで行う物（確かめと結果を一緒に行えない）でもなく、レコードか書庫が対象の物。設定の項目は、利用者の設定の項目
export const PROPOSABLE_CHECK: CatalogCheckDef = catalog => [
  ...[...catalog.actions.values()]
    .filter(
      a =>
        a.proposable &&
        (!a.userOnly ||
          a.windowOnly ||
          a.bulk === "alone" ||
          (a.target !== "library" && BASE_TARGETS.includes(a.target as string))),
    )
    .map(a => problem("E462", { id: a.id })),
  ...[...catalog.userSettings.values(), ...catalog.settings.values()]
    .filter(d => d.proposable && !("userOnly" in d && d.userOnly))
    .map(d => problem("E463", { id: d.id })),
]
