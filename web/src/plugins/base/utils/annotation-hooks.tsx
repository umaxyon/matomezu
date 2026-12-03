// アノテーションのレイヤー（伝言・マーク）が共通に使うフック

import { useMemo } from "react"
import { useShallow } from "zustand/react/shallow"
import { type Annotation, type Annotations, unexpired } from "../../../core/annotation"
import type { MessageKey } from "../../../core/i18n/i18n"
import type { ArgsOf } from "../../../core/perform"
import type { RecordOn } from "../../../core/record-annotation"
import { NO_PAGE } from "../../../core/stage"
import { useMatomezuState } from "../../../ui/store-context"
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
import { refusalMessage } from "./refusal"
import { usableAnnotations } from "./usable-annotations"
import { useNow } from "./useNow"
import { useOpenedPages } from "./useOpenedPages"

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

// 描いている場所のステージで開いている物（ブックか、ブックの外のページ）の、ページごとの効くアノテーション（ページの id → 並び。1 つも無いページは持たない）。期限の過ぎた物は、常駐が消すまでの間も出さない（この窓で利用者が直している物は出す）
export function useOpenedAnnotations(): Annotations {
  const catalog = useCoreCatalog()
  const pages = useOpenedPages()
  const all = useMatomezuState(s => s.annotations)
  const settings = useMatomezuState(s => s.settings)
  const locks = useMatomezuState(s => s.editLocks)
  const now = useNowIso()
  return useMemo(() => {
    const out: Record<string, readonly Annotation[]> = {}
    for (const p of pages) {
      const list = all[p.id]
      if (!list) continue
      const locked = Object.values(locks).flatMap(l => ("within" in l && l.within === p.id ? l.ids : []))
      const live = unexpired(catalog, usableAnnotations(catalog, p, list), settings, now, new Set(locked))
      if (live.length > 0) out[p.id] = live
    }
    return out
  }, [catalog, pages, all, settings, now, locks])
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

// アノテーションの宛先: ページの id か、レコード
export type AnnotationsTo = string | RecordOn
export const isRecordTo = (to: AnnotationsTo): to is RecordOn => typeof to === "object"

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
    const done =
      to === undefined ? null : isRecordTo(to) ? perform<Id>(action, args, to) : perform<Id>(action, args, { page: to })
    // 常駐へ送ったなら、結果はまだ無い（常駐が断れば、そのときトーストに出す）
    if (done?.ok && "confirmed" in done) {
      void done.confirmed.then(d => {
        if (!d.ok) showToast({ kind: "warn", message: refusalMessage(catalog, d, refused) })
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
  const record = to !== undefined && isRecordTo(to) ? to : undefined
  const onPage = useAllowed(action, to !== undefined && !isRecordTo(to) ? { page: to } : undefined)
  const onRecord = useAllowedOn(action, args, record)
  return record ? onRecord : onPage
}
