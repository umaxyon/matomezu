// サブミットした問いを開く部品: 問い asked を、その作業の種類の開き方で開く onClick を children に渡して描く（ボタンの見た目は使う側が決める）。
// 開き方を選ばせるなら、押した所の下に吹き出しで出す。その種類の開き方が置かれていない・開き方のフックが投げたら、fallback を描く
import type { MouseEvent, ReactNode } from "react"
import { PluginViewBoundary } from "../../../ui/plugin-view-boundary"
import { useLayout, useUiCatalog } from "../../../ui/store-context"
import { kit } from "../kit"
import { openerOf, type RecordOpened } from "../record-open/ui"
import { useOpening } from "../record-open/useOpening"
import { QUESTION_OPENERS } from "./slots"

// 開く問い: 問うた作業のレコード（種類 kind と id）と、サブミットしたアンサーシート（控え）の id
export interface AskedRef {
  work: { kind: string; id: string }
  sheet: string
}

// どこに開いてほしいか: below は、押した所のスクリーンを上に残し、その下に分けて（分けられない窓なら 1 枚で開いてよい）。by-opener は、開き方が決める
export type AskedPlace = "below" | "by-opener"

// 開き方: 問いを開く関数を返すフック。開いたら "opened" を、開き方を利用者に選ばせるなら選ぶ物の並びを返す（引いた側が、押した所の下に吹き出しで出す）
export interface QuestionOpener {
  useOpen: () => (ref: AskedRef, place: AskedPlace) => RecordOpened
}

type Drawn = (onClick: (e: MouseEvent<HTMLElement>) => void) => ReactNode

export function AskedOpener({
  asked,
  place = "by-opener",
  fallback,
  children,
}: {
  asked: AskedRef
  place?: AskedPlace
  fallback: ReactNode
  children: Drawn
}) {
  const placed: readonly string[] = useLayout().slots[QUESTION_OPENERS] ?? []
  const opener = openerOf(placed, useUiCatalog().widgets, asked.work.kind, "questionOpener")
  if (!opener) return fallback
  return (
    <PluginViewBoundary origin={{ kind: kit.name("question-opener"), id: asked.work.kind }} fallback={fallback}>
      <Opening opener={opener} asked={asked} place={place}>
        {children}
      </Opening>
    </PluginViewBoundary>
  )
}

function Opening({
  opener,
  asked,
  place,
  children,
}: {
  opener: QuestionOpener
  asked: AskedRef
  place: AskedPlace
  children: Drawn
}) {
  const open = opener.useOpen()
  const { onClick, bubble } = useOpening(() => open(asked, place))
  return (
    <>
      {children(onClick)}
      {bubble}
    </>
  )
}
