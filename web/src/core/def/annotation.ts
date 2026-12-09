// アノテーションの定義: ブックの物（id を持つ物）に結び付き、ブックのデータとは別に残る物の種類（base の伝言など）。プラグインが種類を足す。
// アノテーションのデータは { id, annotation（種類の id）, anchors（結び付く物の id）, props（種類ごとの形） }（core/annotation.ts）。
// core が知るのは id・annotation・anchors だけで、props の形は種類が決める。図の中身ではないので、画面の履歴にもロックにも掛からない
import type { z } from "zod"
import type { AnnotationExtras } from "../catalog"
import type { MessageKey } from "../i18n/i18n"

export interface AnnotationDef<P extends z.ZodType = z.ZodType, Tt extends string = MessageKey>
  extends AnnotationExtras {
  id: string // 本当の id（例: @matomezu/base:note）
  title: Tt
  aiDescription: string // AI 向けの説明（英語。MCP の actions で見せる。何のための物で、AI がどう応えるか）
  props: P // 種類ごとの形
  shownToVisitors?: true // ビジターの窓に見せる種類（書かない種類は、常駐がビジターの窓に渡さない）
  onBooks?: true // ブックのアノテーションにできる種類（ブックか、ブックの外のバインダそれ自身に付く。書かない種類は付かない）
  awaits?(props: z.output<P>): boolean // AI の応えを待っているか（無ければ待たない。待っている物を AI に知らせる）
  // 送り先のワークルームの id（書かない種類は送り先を持たず、どの AI にも見せて知らせる）。待っている物は送り先の AI にだけ知らせ、
  // 送り先のワークルームが消えると、core が同じ書き込みでどのページからも消す（core/mediator/bound-workroom.ts）
  recipient?(props: z.output<P>): string
  // AI に知らせる 1 行（待っている物を AI のターンの始まりに添えるときの、見分けに要る物。利用者が書いた文はそのまま、決まった言葉は英語で返す）。
  // 長さは core が切る（切れたら「…」と全体の字数が付く）ので、見分けに要る物を頭に置く。無ければ種類の id だけ。画面の行の文（listed の text）とは別
  aiBrief?(props: z.output<P>): string
  // 期限の時点（ISO の時刻。無ければ、期限は無い）。setting は利用者の設定の項目 id の値（無ければ既定）。期限の過ぎた物は残らない（core/annotation.ts の unexpired）
  expiresAt?(props: z.output<P>, setting: (id: string) => unknown): string | null
  // props が指すアセットの id（答えない画像は指されないアセットになり、常駐の起動のときに消える。core/assets.ts の assetsInUse）。
  // 形を確かめる前の props を受ける（読めない形なら投げてよい。投げたら数えきれないとして、常駐は消さない）
  assetsOf?(props: unknown): readonly string[]
}

export function defineAnnotation<const Id extends string, P extends z.ZodType>(
  def: AnnotationDef<P> & { id: Id },
): AnnotationDef<P> & { id: Id } {
  return def
}
