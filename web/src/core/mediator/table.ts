// メディエーターが持つ、プラグインをまたぐ決まりの宣言の表（定義のフィールドの分は fields.ts）。プラグインが書く並びと core 台帳の定義の種類のうち、
// またぐ決まりの物はここに載せる（メディエーターの外の土台・ホストクライアント・ホストのエンジンは、ここに載った宣言を読まない。test/rules/architecture.test.ts が見張る）

import type { CorePart } from "../catalog"
import type { CoreCatalogParts } from "../core-catalog"
import type {
  AwaitingEndedFollowStepDef,
  EntryFollowStepDef,
  FollowStepDef,
  SentFollowStepDef,
} from "../def/follow-step"
import type { NormalizeStepDef } from "../def/normalize-step"
import type { PageTypeDef } from "../def/page-type"

export const MEDIATED = {
  // またぐ決まりを書く、core 台帳の定義の種類
  parts: ["permissions"],
  // プラグインが書く、またぐ決まりの並び（鍵は MediatedPluginParts と同じ）。builtinOnly は、追加プラグインが書いたときに台帳アセンブルが止める error の番号
  plugin: {
    normalizeSteps: { builtinOnly: "E310" },
    followSteps: { builtinOnly: null },
    irreversibleTypes: { builtinOnly: "E324" },
  },
} as const satisfies {
  parts: readonly string[]
  plugin: { readonly [K in keyof MediatedPluginParts]-?: { builtinOnly: string | null } }
}

// またぐ決まりの並びの鍵
export type MediatedKey = keyof typeof MEDIATED.plugin
export const MEDIATED_KEYS = Object.keys(MEDIATED.plugin) as MediatedKey[]

// 戻せないタイプの決め: ページのタイプの定義 type を受け、そのタイプが戻せないタイプなら true。戻せないタイプのバインダとページを作る・変える・完全に消す
// アクションバルクの変わりは、画面の履歴に入らない（メディエーターの irreversibleRowsIn）
export type IrreversibleTypeDef = (type: PageTypeDef) => boolean

// フォローステップ 1 つ（レコードを見る物か、ブック・ページを見る物か、送ったアノテーションを見る物か、待たなくなったアノテーションを見る物）
export type AnyFollowStepDef = FollowStepDef | EntryFollowStepDef | SentFollowStepDef | AwaitingEndedFollowStepDef

// フォローステップ 1 つと、それを持つプラグインの id
export interface PluginFollowStep {
  plugin: string
  step: AnyFollowStepDef
}

// 台帳に並べた、レコードを見るフォローステップ: 見る種類を、台帳にある種類の id に解いた物 watched を添える
export interface CatalogFollowStep {
  plugin: string
  step: FollowStepDef
  watched: readonly string[]
}

// 台帳に並べた、ブック・ページを見るフォローステップ
interface CatalogEntryFollowStep {
  plugin: string
  step: EntryFollowStepDef
}

// 台帳に並べた、送ったアノテーションを見るフォローステップ
interface CatalogSentFollowStep {
  plugin: string
  step: SentFollowStepDef
}

// 台帳に並べた、待たなくなったアノテーションを見るフォローステップ
interface CatalogAwaitingEndedFollowStep {
  plugin: string
  step: AwaitingEndedFollowStepDef
}

// プラグインが書く、またぐ決まりの並び
export interface MediatedPluginParts {
  normalizeSteps?: readonly NormalizeStepDef[] // ノーマライズステップ（core/def/normalize-step.ts。ビルトインプラグインだけ）
  followSteps?: readonly AnyFollowStepDef[] // フォローステップ（core/def/follow-step.ts。追加プラグインも持てる）
  irreversibleTypes?: readonly IrreversibleTypeDef[] // 戻せないタイプの決め（ビルトインプラグインだけ）
}

// 追加プラグインが書けない並び（definePlugin の型で止める。表の builtinOnly から決まる）
export type BuiltinOnlyParts = {
  [K in MediatedKey as (typeof MEDIATED.plugin)[K]["builtinOnly"] extends string ? K : never]?: never
}

// core 台帳の定義の組に入る、またぐ決まりの並び
export interface MediatedParts {
  normalizeSteps: readonly NormalizeStepDef[] // ノーマライズステップ（並びの順にかける）
  followSteps: readonly PluginFollowStep[] // フォローステップと、それを持つプラグインの id
  irreversibleTypes: readonly IrreversibleTypeDef[] // 戻せないタイプの決め
}

// core 台帳に入る、またぐ決まりの表
export interface MediatedCatalog {
  normalizeSteps: readonly NormalizeStepDef[] // ノーマライズステップ（core/def/normalize-step.ts）
  // フォローステップ（core/def/follow-step.ts）。見る種類が台帳にある物だけを、依る順（ある種類を書くステップが、それを見るステップより先）に並べた物
  followSteps: readonly CatalogFollowStep[]
  // ブック・ページを見るフォローステップ（定義の並び。レコードを見るステップより先に当てる）
  entryFollowSteps: readonly CatalogEntryFollowStep[]
  // 送ったアノテーションを見るフォローステップ（定義の並び。ブック・ページを見るステップのあと、レコードを見るステップより先に当てる）
  sentFollowSteps: readonly CatalogSentFollowStep[]
  // 待たなくなったアノテーションを見るフォローステップ（定義の並び。送ったアノテーションを見るステップのあと、レコードを見るステップより先に当てる）
  endedFollowSteps: readonly CatalogAwaitingEndedFollowStep[]
  irreversibleTypes: ReadonlySet<string> // 戻せないタイプの id（どれかの戻せないタイプの決めが true と答えたページのタイプ）
}

// core 台帳に入る、またぐ決まりの表の鍵（MediatedCatalog の鍵の全部。見張りは、プラグインが書く並びの名前と一緒に、台帳の側の名前でも探す）
const CATALOG_KEYS: { readonly [K in keyof MediatedCatalog]-?: true } = {
  normalizeSteps: true,
  followSteps: true,
  entryFollowSteps: true,
  sentFollowSteps: true,
  endedFollowSteps: true,
  irreversibleTypes: true,
}
export const MEDIATED_CATALOG_KEYS = Object.keys(CATALOG_KEYS) as (keyof MediatedCatalog)[]

// core 台帳の定義の組の、定義の種類でもまたぐ決まりでもない並び（組に並びを足したら、ここかメディエーターの並びに書かないと型の error になる）
/** @typeCheckOnly */
export const PLAIN_CATALOG_LISTS = { messages: true, languages: true, tokens: true } as const satisfies {
  readonly [K in Exclude<keyof CoreCatalogParts, CorePart | MediatedKey>]-?: true
}
