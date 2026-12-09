// スクリーンの定義: 窓が見せる画面 1 枚の種類。窓はスクリーンを何枚でも開け、同じ定義・同じ渡す値でも別の 1 枚として開ける（core/window.ts）。
// 開くときに渡す値（props）は、ビューが受け取るデータで、画面の場所（URL）にも入るので、形（zod）を持つ。描き方はプラグインの見た目で結ぶ。
// stages を名乗るスクリーンは、ステージを並べる（ブックスクリーン）。土台が、開いた 1 枚ごとにステージの並び（core/workspace.ts）を持つ
import type { z } from "zod"
import type { LibraryAppearanceId, ScreenExtras, ToolSetId } from "../catalog"
import type { MessageKey } from "../i18n/i18n"
import type { NO_RECORD } from "../records"
import type { PluginStateRead } from "./plugin-state"

// スクリーンの定義の toolsOn の答え: 道具を使えるかを問うレコード
export interface ToolsOn {
  readonly kind: string // 種類（対象の定義の本当の id）
  readonly id: string
}
// スクリーンの定義の toolsOn の答えの、レコードで問わずに道具を使い、どのアクションもコントロールセンターで問うときの値（toolsOn を書かないのと同じ問い方）
export const TOOLS_ON_CONTROL_CENTER = "control-center"

export interface ScreenDef<P extends z.ZodObject = z.ZodObject, Tt extends string = MessageKey>
  extends ScreenExtras<z.output<P>> {
  id: string // 本当の id（例: @matomezu/taskboard:ticket-screen）
  title: Tt
  aiDescription: string // AI 向けの説明（英語。何を見せるスクリーンで、渡す値が何か）
  props: P // 開くときに渡す値の形（渡す値の無いスクリーンは、空のオブジェクトの形）
  stages?: true // ステージを並べるスクリーン
  atStart?: true // 窓を開いたときから開いているスクリーン（閉じられない）
  shownToVisitors?: true // ビジターの窓にも開くスクリーン（書かないスクリーンは、ビジターの窓では開かず、画面の場所が名指しても開かない）
  // このスクリーンが見せることのある書庫アピアランス（定義の id）
  libraryAppearances?: readonly LibraryAppearanceId[]
  // libraryAppearances のうち、今見せている物の id（描いたまま隠している物は含めない）。read は、聞かれたスクリーンの、持ち主のプラグイン状態を読む
  // （ほかのプラグインの宣言は E125）。無ければ、libraryAppearances を全部、いつも見せている
  shownLibraryAppearances?(read: PluginStateRead): readonly string[]
  // ステージを並べないスクリーンで使う道具の組（ページのタイプの tools と同じ。置く道具（places）を名指す組は名指せない: E091）
  tools?: ToolSetId
  // 道具を使わない所（ページを開いていないステージ・道具を使わないスクリーン）から開いたダイアログが、代わりに使う道具のスクリーン（tools のあるスクリーンだけ。窓に 1 つ開いている物）
  dialogTools?: true
  // 道具を使えるかを問うレコード（種類と id）。道具が行うアクションのうち、アノテーションが対象の物はこのレコードのアノテーションとして問い、ほかはコントロールセンターで問う。
  // 答えが NO_RECORD なら、そのときは道具を使わない。TOOLS_ON_CONTROL_CENTER なら、道具を使い、どのアクションもコントロールセンターで問う。read は、聞かれたスクリーンの、持ち主のプラグイン状態を読む（shownLibraryAppearances と同じ）。props は、そのスクリーンを開いたときに渡された値。
  // 無ければ、いつも道具を使い、どのアクションもコントロールセンターで問う（tools の無いスクリーンには書けない: E092）
  toolsOn?(read: PluginStateRead, props: z.output<P>): ToolsOn | typeof NO_RECORD | typeof TOOLS_ON_CONTROL_CENTER
  maxOpen?: number // 開いたままにする枚数（1 以上。超えた分は、土台がカレントにしたのが古い物から閉じる。無ければ何枚でも）
  // スクリーンが見せるレコード: 見せるレコードの種類（対象の定義の本当の id）と、渡す値からその id を答える関数（AI の view と、郵便の行き先を見たかが読む。core/window.ts の shownRecords）
  showsRecord?: { readonly kind: string; idOf(props: z.output<P>): string }
}
