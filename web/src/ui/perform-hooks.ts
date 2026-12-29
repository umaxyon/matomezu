// 描いている場所の向け先に向けた操作のフック: 画面の操作と、アクションを行う関数。データを変える入口は usePerform（アクション）だけ
import { useCallback, useMemo } from "react"
import type { BookOn } from "../core/book-annotation"
import type { ActionId } from "../core/catalog"
import { type ActionOn, isInOutermost, isOnPage, type PageTarget } from "../core/def/action"
import type { ArgsOf, TargetOf } from "../core/perform"
import { type NoPage, noPage } from "../core/perform-refusals"
import type { RecordOn } from "../core/record-annotation"
import { openedEntry, openedPageById, stageBlocks } from "../core/stage"
import { stageIn } from "../core/window"
import {
  type BoundPlaceActions,
  boundActions,
  type Performed,
  REFUSED_WINDOW_ACTIONS,
  type WindowActions,
  windowActionsOf,
} from "../store/actions"
import { useAt, useScope } from "./scope"
import { useCatalog, useMatomezuState, useReadState, useStoreActions } from "./store-context"

// 描いている場所（ui/scope.tsx）から呼ぶ画面の操作: 窓に向ける操作はそのまま、場所に向ける操作は、向け先（ステージかスクリーン）に向けた形（第 1 引数が無い）。
// 向け先が無い所（ステージの外で見るだけに描くページの中）では、どの操作も何もしない（アクションは no-book で断る）。
// 場所を第 1 引数に取る素の操作（ui/store-context.tsx の useStoreActions）は、土台と骨組みだけが使う
export function useActions(): WindowActions & BoundPlaceActions {
  const actions = useStoreActions()
  const at = useAt()
  const nowhere = useScope().actsOn.kind === "none"
  return useMemo(
    () => ({ ...(nowhere ? REFUSED_WINDOW_ACTIONS : windowActionsOf(actions)), ...boundActions(actions, at) }),
    [actions, at, nowhere],
  )
}

// ページかページのアノテーションが対象のアクションの id（usePerform で宛先のページを渡す物）
export type PageActionId = { [K in ActionId]: TargetOf<K> extends PageTarget ? K : never }[ActionId]
// アノテーションが対象のアクションの id（usePerform で宛先にレコードも渡せる物）
export type AnnotationActionId = { [K in ActionId]: TargetOf<K> extends "annotations" ? K : never }[ActionId]
// usePerform が返す、アクションを行う関数: ページが対象のアクションは宛先のページ on を渡し、アノテーションが対象のアクションはレコード RecordOn も渡せ、ほかのアクションは渡さない
// （型引数のままの id でも、ページが対象のアクションだと言えれば on を渡せるよう、呼び方を分ける）
export interface PerformInStage {
  <Id extends PageActionId>(action: Id, args: ArgsOf<Id>, on: { page: string }): Performed<Id>
  <Id extends AnnotationActionId>(action: Id, args: ArgsOf<Id>, on: RecordOn | BookOn): Performed<Id>
  <Id extends Exclude<ActionId, PageActionId>>(action: Id, args: ArgsOf<Id>): Performed<Id>
}

// アクションを行う関数。向け先のステージが開いているステージエントリ（ブックか、ブックの外のページ・バインダ）か、宛先に渡したレコードに行う（ブック・ページ・アノテーションが対象でないアクションは、ブックを渡さずに行う）。データを変える入口はこれだけ。
// ページとページのアノテーションが対象のアクションは、宛先のページを on に渡す（開いているブックのページか、開いているブックの外のページだけ。ほかのページなら no-page を返す）。
// ブックが対象のアクションは、ブックかブックの外のバインダを開いたステージから、その id を宛先に行う（ブックにだけ行えるアクションをブックの外のバインダに行えば、perform が断る）。ブックの外のページを開いたステージからは行わず、no-book を返す。
// アノテーションが対象のアクションは、宛先にレコード（RecordOn）を渡せば、そのレコードのアノテーションに行う（ステージでない所、道具を使うスクリーンからも。行えるかは perform が問う）。
// 向け先が無い所（ステージの外で見るだけに描くページの中）からは行わず、no-book を返す。
// 印刷プレビューの間のステージからは、ブックを変えるアクションを行わず print-preview を返す（core/stage.ts の stageBlocks）
export function usePerform(): PerformInStage {
  const aim = useAim()
  const { perform } = useStoreActions()
  return useMemo(
    () =>
      <Id extends ActionId>(
        action: Id,
        args: ArgsOf<Id>,
        ...[on]: [on?: { page: string } | RecordOn | BookOn]
      ): Performed<Id> => {
        const loose = perform as (id: string, args: unknown, on?: ActionOn) => Performed<Id>
        const aimed = aim(action, on)
        return "refused" in aimed ? aimed.refused : loose(action, args, aimed.on)
      },
    [perform, aim],
  )
}

// アクションを行わずに、行ったらどうなるかを確かめる関数（usePerform と同じ向け先で）。
// 変えたらすぐ書く入力Formが、書けない選択肢を前もって押せなくするのに使う。プラグイン API には出さない（ProbeActions と同じ）
export function useTryPerform() {
  const aim = useAim()
  const { tryPerform } = useStoreActions()
  return useMemo(
    () =>
      <Id extends ActionId>(action: Id, args: ArgsOf<Id>, on?: { page: string }) => {
        const loose = tryPerform as (id: string, args: unknown, on?: ActionOn) => ReturnType<typeof tryPerform<Id>>
        const aimed = aim(action, on)
        return "refused" in aimed ? aimed.refused : loose(action, args, aimed.on)
      },
    [tryPerform, aim],
  )
}

// usePerform と useTryPerform の向け先: 向け先のステージから、アクション action を宛先 on に向けたときの、store に渡す宛先（行えなければ、その断り）
type Aimed = { on: ActionOn | undefined } | { refused: NoPage | { ok: false; reason: "no-book" | "print-preview" } }
function useAim(): (action: ActionId, on: { page: string } | RecordOn | BookOn | undefined) => Aimed {
  const at = useAt()
  const read = useReadState()
  const catalog = useCatalog().core
  const entry = useMatomezuState(s => (at === null ? undefined : openedEntry(stageIn(s.window, at)?.opened)?.id))
  const outsidePage = useMatomezuState(s => at !== null && openedEntry(stageIn(s.window, at)?.opened)?.kind === "page")
  const mode = useMatomezuState(s => (at === null ? undefined : stageIn(s.window, at)?.mode.kind) ?? "edit")
  return useCallback(
    (action, on) => {
      if (at === null) return { refused: { ok: false, reason: "no-book" } } // 向け先が無い所からは、何も行わない
      if (stageBlocks(catalog, mode, action)) return { refused: { ok: false, reason: "print-preview" } }
      const target = catalog.actions.get(action)?.target
      if (on && "record" in on) return { on: { subject: on.subject, record: on.record } }
      if (on && "book" in on) return { on: { book: on.book } }
      if (!isInOutermost(target)) return { on: undefined }
      if (entry === undefined) return { refused: { ok: false, reason: "no-book" } }
      // ブックが対象のアクションは、ブックの外のページを開いたステージからは行えない
      if (!isOnPage(target))
        return outsidePage ? { refused: { ok: false, reason: "no-book" } } : { on: { book: entry } }
      return on && "page" in on && openedPageById(read(), { outermost: entry }, on.page)
        ? { on }
        : { refused: noPage(on && "page" in on ? on.page : "") }
    },
    [catalog, entry, outsidePage, mode, at, read],
  )
}
