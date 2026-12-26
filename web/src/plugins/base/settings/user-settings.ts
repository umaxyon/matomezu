// 利用者の設定の項目のうち、土台が読むもの: 言語・スキン・キーバインドの、利用者の変更（role で引かれる）。と、言語の項目で選んでいるパックと、設定の画面が値の形から作る入力Form を求める関数
import { z } from "zod"
import type { CatalogCheckDef, CoreCatalog } from "../../../core/core-catalog"
import type { SettingDef } from "../../../core/def/setting"
import { enumValuesOf } from "../../../core/enum"
import { enumRefOf } from "../../../core/enum-ref"
import { problem } from "../../../core/errors"
import type { Lang } from "../../../core/i18n/i18n"
import { KeyChangesSchema, NO_KEY_CHANGES } from "../../../core/keys"
import { connectHostsOn, type Settings, settingSchema, userNameOf } from "../../../core/settings"
import { ASSET_ID } from "../assets/kinds"
import { kit } from "../kit"

declare module "../../../core/catalog" {
  interface SettingExtras {
    // 値の形が選択肢の利用者の設定の項目で、選択肢の値 → 名前（頭の付いた文言の鍵。kit.message で作る）。設定の画面が選択肢に出す（無い値は、値をそのまま出す）
    optionTitles?: Readonly<Record<string, string>>
    // 設定の項目の短い説明（頭の付いた文言の鍵。kit.message で作る）。設定の画面とダイアログが、項目の名前の右の「？」を押すと吹き出しに出す
    help?: string
  }
}

// 言語: 言語パックの id（選んでいなければ、インスタンスを作ったときに決めた言語）
export const LANG = kit.defineSetting({
  id: "lang",
  shownToVisitors: true,
  title: "Language",
  schema: z.string().min(1),
  role: "lang",
  describe: catalog => z.enum([...catalog.languagePacks.keys()] as [string, ...string[]]),
})

// 利用者名: コントロールセンターの「あなた」に出す名前。無ければ「あなた」。利用者だけが変える
export const USER_NAME = kit.defineSetting({
  id: "user-name",
  shownToVisitors: true,
  title: "User name",
  schema: z.string().max(40),
  role: "user-name", // 常駐が引き、ほかのホストに見せる
  userOnly: true,
})

// アバターが無いとき（useAvatar）
export const NO_AVATAR: unique symbol = Symbol("no avatar")

// アバター: 利用者が自分の絵として選んだ画像のアセットの id（丸く切り抜いた正方形の PNG。書庫に画像のページを作らず、この値がシステムアセットとして指す）。
// 無ければ既定の人の絵。利用者だけが変える（AI の読む設定にも出さない）。変えるのは全体設定の頭の行から開くダイアログ（ユーザー名と一緒に）
export const AVATAR = kit.defineSetting({
  id: "avatar",
  shownToVisitors: true,
  title: "Avatar",
  schema: ASSET_ID,
  role: "avatar", // 常駐が引き、ほかのホストに見せる
  userOnly: true,
  assetsOf: value => (ASSET_ID.safeParse(value).success ? [value as string] : []),
})

// スキン: スキンの id か、OS の明暗に合わせる "auto"
export const SKIN = kit.defineSetting({
  id: "skin",
  shownToVisitors: true,
  title: "Skin",
  schema: z.string().min(1),
  default: "auto",
  role: "skin",
  describe: catalog => z.enum(["auto", ...catalog.skins.keys()]),
})

// キーバインドの、利用者の変更（足した行・外した既定の行）。今のインスタンスに無いコマンドの行も残す（プラグインを戻せばまた効く）。
// 変えるのは設定画面のショートカットキー（KeysPane）なので、項目のビューを持たない。値の形からも入力Formを作れないので、利用者の設定の並び（UserSettings）には出ない
export const KEYS = kit.defineSetting({
  id: "keys",
  title: "Shortcut keys",
  schema: KeyChangesSchema,
  default: NO_KEY_CHANGES,
  role: "keys",
})

// lacksUserName は、利用者の設定 settings が、ほかのホストとつなぐ（role connect-hosts）が入なのに利用者名（role user-name）が空か。
// ほかのホストは利用者名でこのホストを見分けるので、利用者の設定を変えるアクションはこの設定を書かず、画面は送る前に止める
export const lacksUserName = (catalog: CoreCatalog, settings: Settings): boolean =>
  connectHostsOn(catalog, settings) && userNameOf(catalog, settings) === ""

// 言語の項目で選んでいる言語パック: 選んだパックか、選んでいない・使えなければ今の言語 lang のパック
export function shownLanguagePack(catalog: CoreCatalog, settings: Readonly<Record<string, unknown>>, lang: Lang) {
  const chosen = settings[LANG.id]
  if (typeof chosen === "string" && catalog.languagePacks.has(chosen)) return chosen
  return [...catalog.languagePacks.values()].find(p => p.lang === lang)?.id
}

// 項目のビューが無い項目に、設定の画面が値の形から作る入力Form: 真偽はスイッチ、選択肢はセレクトForm、数と文字はテキストForm。作れない形なら null
export type AutoInput =
  | { kind: "switch" }
  | { kind: "select"; options: readonly string[] }
  | { kind: "number" }
  | { kind: "text" }

export function autoInputOf(catalog: CoreCatalog, def: SettingDef): AutoInput | null {
  const schema = settingSchema(catalog, def, "user")
  if (schema instanceof z.ZodBoolean) return { kind: "switch" }
  if (schema instanceof z.ZodEnum) return { kind: "select", options: schema.options.map(String) }
  const enumId = enumRefOf(schema)
  if (enumId !== undefined) return { kind: "select", options: enumValuesOf(catalog, enumId).map(v => v.id) }
  if (schema instanceof z.ZodNumber) return { kind: "number" }
  if (schema instanceof z.ZodString) return { kind: "text" }
  return null
}

// 数の項目の上限（数の項目でないか、上限が無ければ Infinity）
export function maxOf(catalog: CoreCatalog, def: SettingDef): number {
  const schema = settingSchema(catalog, def, "user")
  return schema instanceof z.ZodNumber ? (schema.maxValue ?? Number.POSITIVE_INFINITY) : Number.POSITIVE_INFINITY
}
// 打っている途中の字 text が上限 max を超える数なら、上限の数の字にする（ほかの字はそのまま）
export const cappedText = (text: string, max: number): string => (Number(text) > max ? String(max) : text)

// optionTitles と help の文言の鍵が文言にあるか（台帳アセンブルのときの確かめ。help は設定の項目も見る）
export const OPTION_TITLES_CHECK: CatalogCheckDef = catalog => [
  ...[...catalog.userSettings.values()].flatMap(d =>
    [...Object.values(d.optionTitles ?? {}), ...(d.help === undefined ? [] : [d.help])]
      .filter(title => !catalog.messages.has(title))
      .map(title => problem("E018", { kind: "userSetting", id: d.id, title })),
  ),
  ...[...catalog.settings.values()].flatMap(d =>
    d.help === undefined || catalog.messages.has(d.help)
      ? []
      : [problem("E018", { kind: "setting", id: d.id, title: d.help })],
  ),
]
