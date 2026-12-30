// アノテーションのレイヤー（伝言・マーク）が共通に使うフック

import { useMemo } from "react"
import { useShallow } from "zustand/react/shallow"
import { type Annotation, unexpired } from "../../../core/annotation"
import type { BookOn } from "../../../core/book-annotation"
import type { MessageKey } from "../../../core/i18n/i18n"
import type { ArgsOf } from "../../../core/perform"
import type { RecordOn } from "../../../core/record-annotation"
import { NO_PAGE } from "../../../core/stage"
import { useMatomezuState, useReadState } from "../../../ui/store-context"
import {
  type Allowed,
  type AnnotationActionId,
  type PageActionId,
  useActions,
  useAllowed,
  useAllowedOn,
  useCoreCatalog,
  usePage,
  usePerform,
} from "../../../ui/view-hooks"
import { refusalMessage, refusalToast } from "./refusal"
import { usableAnnotations } from "./usable-annotations"
import { useNow } from "./useNow"

const NONE: readonly Annotation[] = []

// 期限を見直す間隔（ms）
const EXPIRY_CHECK_MS = 60_000

// 今の時点（ISO の時刻）。期限を見直す間隔ごとに進む
const useNowIso = (): string => new Date(useNow(EXPIRY_CHECK_MS)).toISOString()

// 描いているページの、効くアノテーション（usableAnnotations）。期限の過ぎた物は、常駐が消すまでの間も出さない（この窓で利用者が直している物は出す）
function useAnnotationsIn(): readonly Annotation[] {
  const catalog = useCoreCatalog()
  const shown = usePage()
  const page = shown === NO_PAGE ? null : shown.id
  const all = useMatomezuState(s => (page && s.annotations[page]) || NONE)
  const settings = useMatomezuState(s => s.settings)
  const locked = useMatomezuState(
    useShallow(s => Object.values(s.editLocks).flatMap(l => ("within" in l && l.within === page ? l.ids : []))),
  )
  const now = useNowIso()
  const usable = useMemo(
    () => (shown === NO_PAGE ? NONE : usableAnnotations(catalog, shown, all)),
    [catalog, shown, all],
  )
  return useMemo(
    () => unexpired(catalog, usable, settings, now, new Set(locked)),
    [catalog, usable, settings, now, locked],
  )
}

// 種類 subject のレコード record の、種類 annotation のアノテーション。期限の過ぎた物は、常駐が消すまでの間も出さない（この窓で利用者が直している物は出す）
export function useRecordAnnotationsOf(subject: string, record: string, annotation: string): readonly Annotation[] {
  const catalog = useCoreCatalog()
  const all = useMatomezuState(s => s.recordAnnotations[subject]?.[record] ?? NONE)
  const settings = useMatomezuState(s => s.settings)
  const locked = useMatomezuState(
    useShallow(s =>
      Object.values(s.editLocks).flatMap(l =>
        "record" in l && l.subject === subject && l.record === record ? l.ids : [],
      ),
    ),
  )
  const now = useNowIso()
  return useMemo(
    () => unexpired(catalog, all, settings, now, new Set(locked)).filter(a => a.annotation === annotation),
    [catalog, all, settings, now, locked, annotation],
  )
}

// 描いているページの、種類 annotation のアノテーション
export function useAnnotationsOf(annotation: string): readonly Annotation[] {
  const all = useAnnotationsIn()
  return useMemo(() => all.filter(a => a.annotation === annotation), [all, annotation])
}

// アノテーションの宛先: ページの id か、レコードか、ブック（ブックの外のバインダも）
export type AnnotationsTo = string | RecordOn | BookOn
const isBookTo = (to: AnnotationsTo): to is BookOn => typeof to === "object" && "book" in to

// 宛先 to に付いているアノテーションの id を、呼んだときに読む関数（宛先がまだ無ければ空）
export function useReadToldIds(to: AnnotationsTo | undefined): () => readonly string[] {
  const read = useReadState()
  return () => {
    if (to === undefined) return []
    const s = read()
    const all =
      typeof to === "string"
        ? s.annotations[to]
        : isBookTo(to)
          ? s.bookAnnotations[to.book]
          : s.recordAnnotations[to.subject]?.[to.record]
    return (all ?? []).map(a => a.id)
  }
}
// 宛先 to を、アクションの宛先（perform の on）にした物
const actionOnOfTo = (to: AnnotationsTo): { page: string } | RecordOn | BookOn =>
  typeof to === "string" ? { page: to } : isBookTo(to) ? { book: to.book } : { subject: to.subject, record: to.record }

// ブックかブックの外のバインダ book の、種類 annotation のアノテーション。期限の過ぎた物は、常駐が消すまでの間も出さない（この窓で利用者が直している物は出す）
export function useBookAnnotationsOf(book: string, annotation: string): readonly Annotation[] {
  const catalog = useCoreCatalog()
  const all = useMatomezuState(s => s.bookAnnotations[book] ?? NONE)
  const settings = useMatomezuState(s => s.settings)
  const locked = useMatomezuState(
    useShallow(s => Object.values(s.editLocks).flatMap(l => ("book" in l && l.book === book ? l.ids : []))),
  )
  const now = useNowIso()
  return useMemo(
    () => unexpired(catalog, all, settings, now, new Set(locked)).filter(a => a.annotation === annotation),
    [catalog, all, settings, now, locked, annotation],
  )
}

// 宛先 on に、アノテーションが対象のアクション action を行う（usePerform の重ねた形をまとめて呼ぶ）
const performOn = <Id extends AnnotationActionId>(
  perform: ReturnType<typeof usePerform>,
  action: Id,
  args: ArgsOf<Id>,
  on: { page: string } | RecordOn | BookOn,
) => ("page" in on ? perform<Id>(action, args, on) : perform<Id>(action, args, on))

// usePerformOrToast が返す、アノテーションが対象のアクションを行う関数（宛先にレコードを渡せるのは、アノテーションが対象のアクションだけ）
export interface PerformOrToast {
  <Id extends AnnotationActionId>(action: Id, args: ArgsOf<Id>, to?: AnnotationsTo): false | object
  <Id extends PageActionId>(action: Id, args: ArgsOf<Id>, to?: string): false | object
}

// アノテーションが対象のアクションを行う関数: 宛先は、描いているページ（to にページの id かレコードを渡せば、それ）。行えたら結果（無ければ {}）、断られたら断りをトーストに出して false を返す。
// refused は断りの理由が無いときの文言の鍵（呼ぶ機能の kit.message で頭を付けた物）
export function usePerformOrToast(refused: MessageKey): PerformOrToast {
  const perform = usePerform()
  const catalog = useCoreCatalog()
  const { showToast } = useActions()
  const shownPage = usePage()
  const drawn = shownPage === NO_PAGE ? undefined : shownPage.id
  return (<Id extends AnnotationActionId>(action: Id, args: ArgsOf<Id>, on?: AnnotationsTo) => {
    const to = on ?? drawn
    // 宛先のページが無ければ行わず、断りの理由の無い断りと同じに知らせる
    const done = to === undefined ? null : performOn(perform, action, args, actionOnOfTo(to))
    // 常駐へ送ったなら、結果はまだ無い（常駐が断れば、そのときトーストに出す）
    if (done?.ok && "confirmed" in done) {
      void done.confirmed.then(d => {
        if (!d.ok) showToast(refusalToast(catalog, d, refused))
      })
      return {}
    }
    if (done?.ok) return done.result ?? {}
    showToast({ kind: "warn", message: done ? refusalMessage(catalog, done, refused) : refused })
    return false
  }) as PerformOrToast
}

// アノテーションが対象のアクション action を引数 args で、宛先 to（無ければ描いているページ）に行えるか（答えは useAllowed と同じ形）
export function useAnnotationAllowed<Id extends AnnotationActionId>(
  action: Id,
  args: ArgsOf<Id>,
  to: AnnotationsTo | undefined,
): Allowed {
  const held = to !== undefined && typeof to === "object" ? actionOnOfTo(to) : undefined
  const onPage = useAllowed(action, typeof to === "string" ? { page: to } : undefined)
  const onHeld = useAllowedOn(action, args, held)
  return held ? onHeld : onPage
}
