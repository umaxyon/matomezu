// ワーカーブックの片付けと名前: tickets-history のブックを、持ち主のレコード（workKey が指すワークルームや、作業のレコード）の変わりに応じて直すフォローステップ。
// ワークルームが消えたら（ワークルームを消した・引き継がずに入り直した）そのワークルーム自身のブックを、作業のレコードが消えたらそのレコードのブックを完全に消す。
// 作業が終わったら（作業のレコードが、閉じていない物から閉じた物に変わった。workClosed）、その作業のレコードのブックのページとブックそれ自身のアノテーションを消す（ブックは残る）。
// ブックの名前は、ワークルームの名前か作業のレコードの短く呼ぶ名前（worker-book.ts の workerBookOf）の写しなので、それが変わったら同じ書き込みで直す。
// あわせて、作業のレコードの種類（workroomWorkSubjects）が workClosed と workRecordName を持つかの台帳アセンブルの確かめ
import type { CatalogCheckDef, CoreCatalog } from "../../../core/core-catalog"
import type { AnyRecordRead, RecordRead } from "../../../core/def/action"
import type { BackyardFollow, FollowedChange, FollowStepDef } from "../../../core/def/follow-step"
import { problem } from "../../../core/errors"
import type { RecordReader } from "../../../core/record-source"
import { readerOf, sourceOf } from "../../../core/record-source"
import { NO_RECORD, REMOVED } from "../../../core/records"
import { TICKETS_HISTORY } from "../library/backyards"
import { narrowed } from "../utils/record-readers"
import { workRecordNameOf } from "./activity"
import { WORKROOM } from "./workroom"
import { withWorkroomPages } from "./workroom-pages"

declare module "../../../core/catalog" {
  interface SubjectExtras {
    // 作業のレコード record が閉じているか（例: チケットが完了のレーンにある）。workroomWork が答えるレコードの種類が書く。
    // 閉じていない物から閉じた物に変わる（作ったときに閉じていても）と作業が終わり、そのレコードのワーカーブックのページとブックそれ自身のアノテーションを消す。
    // read はレコードの読み口で、読めるのは workClosedReads に書いた種類だけ（ほかは none と空）
    workClosed?(record: unknown, read: RecordReader): boolean
    // workClosed が読む種類
    workClosedReads?: readonly SubjectId[]
    // このレコードの before（作ったなら none）から after（消したなら removed）への変わりで、短く呼ぶ名前（workRecordName の label）が
    // 変わり得る作業のレコード（reads の形。変わり得なければ空）。作業のレコードの種類自身と workRecordNameReads の種類のうち、変わると短く呼ぶ名前が変わる種類が書く。
    // 返した作業のレコードのワーカーブックの名前を、今の短く呼ぶ名前に直す（名前を引くのに読む物は、変わったこのレコード自身と、作業のレコードの種類の workRecordNameReads の種類を base が読む）
    workRecordsRenamedBy?(before: unknown, after: unknown): readonly AnyRecordRead[]
  }
}

// 変わり change のレコードのワーカーブックを、完全に消す（レコードが消えたとき）
const purgedOn = (change: FollowedChange) =>
  change.after === REMOVED
    ? {
        backyard: [
          { backyard: TICKETS_HISTORY.id, key: { subject: change.subject, id: change.id }, does: "purge" as const },
        ],
      }
    : {}

// ワークルームの作業を答える種類が workroomWorkSubjects に書いた種類が、どれも機能台帳に在って workClosed と workRecordName を持つか
// （無ければ片付かないワーカーブックか、名前の無いワーカーブックができる）
export const WORK_SUBJECTS_CHECK: CatalogCheckDef = catalog =>
  [...catalog.subjects.values()].flatMap(s =>
    s.workroomWork
      ? (s.workroomWorkSubjects ?? []).flatMap(ref => {
          const work = catalog.subjects.get(ref)
          return work?.workClosed && work.workRecordName ? [] : [problem("E133", { id: s.id, ref })]
        })
      : [],
  )

// ワークルームを作ったら（ワークルーム自身のブックが無いワークルームが変わったときも）、そのワークルーム自身のブックを、
// タイプが名乗ったページ（workroomPages）を入れて作る（名乗ったタイプが無ければ作らない。在れば変えない）。
// ワークルームが消えたら、そのブックを完全に消す（チケットのブックは残る）。名前が変わったら、そのブックの名前を直す
export const FOLLOW_WORKROOM_BOOK: FollowStepDef<typeof WORKROOM.id> = {
  watches: WORKROOM.id,
  writes: [],
  backyards: [TICKETS_HISTORY.id],
  follow: (change, ctx) => {
    if (change.after === REMOVED) return purgedOn(change as FollowedChange)
    const key = { subject: WORKROOM.id, id: change.id }
    const backyard: BackyardFollow[] = []
    const book = withWorkroomPages({ id: ctx.newId(), title: change.after.name, lineup: [] }, ctx)
    if (!("declined" in book) && book.lineup.length > 0)
      backyard.push({ backyard: TICKETS_HISTORY.id, key, does: "make", book })
    if (change.before !== "none" && change.before.name !== change.after.name)
      backyard.push({ backyard: TICKETS_HISTORY.id, key, does: "retitle", title: change.after.name })
    return backyard.length > 0 ? { backyard } : {}
  },
}

// 変わり change で名前が変わり得る作業のレコードを読む物（workRecordsRenamedBy。空でなければ、変わったレコード自身と、作業のレコードの種類の workRecordNameReads の種類の全部も読む）
function renamedReads(change: FollowedChange, catalog: CoreCatalog): readonly AnyRecordRead[] {
  const works = catalog.subjects.get(change.subject)?.workRecordsRenamedBy?.(change.before, change.after) ?? []
  if (works.length === 0) return []
  const named = new Set(works.flatMap(w => catalog.subjects.get(w.subject)?.workRecordNameReads ?? []))
  named.delete(change.subject)
  return [{ subject: change.subject, id: change.id }, ...works, ...[...named].map(subject => ({ subject, where: [] }))]
}

// 作業のレコードの短く呼ぶ名前が変わり得る変わり（workRecordsRenamedBy が答える）で、読んだ作業のレコードのワーカーブックの名前を、今の名前に直す
// （今と同じ名前なら、core が変えない。ブックが無ければ何もしない）
export const FOLLOW_WORK_RENAMED: FollowStepDef = {
  watches: { having: "workRecordsRenamedBy" },
  writes: [],
  backyards: [TICKETS_HISTORY.id],
  reads: (change, catalog) => renamedReads(change, catalog) as readonly RecordRead[],
  follow: (change, ctx) => {
    if (renamedReads(change, ctx.catalog).length === 0) return {}
    const read: RecordReader = { record: ctx.record, find: () => [] }
    const backyard: BackyardFollow[] = []
    for (const [subject, rows] of Object.entries(ctx.records)) {
      if (!ctx.catalog.subjects.get(subject)?.workRecordName) continue
      for (const id of Object.keys(rows ?? {})) {
        const name = workRecordNameOf(ctx.catalog, read, { subject, id })
        if (name && name.label !== "")
          backyard.push({ backyard: TICKETS_HISTORY.id, key: { subject, id }, does: "retitle", title: name.label })
      }
    }
    return { backyard }
  },
}

// 機能台帳 catalog で、作業のレコードが閉じているかを答えるのに読む種類（workClosed を持つ種類と、その workClosedReads）
export const workClosedReadsOf = (catalog: CoreCatalog): readonly string[] => [
  ...new Set([...catalog.subjects.values()].flatMap(s => (s.workClosed ? [s.id, ...(s.workClosedReads ?? [])] : []))),
]

// 読み口 read から、種類 subject の作業のレコード record が閉じているか（種類が workClosed を持たなければ閉じていない）
function workClosedOf(catalog: CoreCatalog, read: RecordReader, subject: string, record: unknown): boolean {
  const def = catalog.subjects.get(subject)
  return def?.workClosed?.(record, narrowed(read, def.workClosedReads ?? [])) ?? false
}

// 読み口 read から、作業のレコード key が閉じているか（レコードが無ければ閉じていない）
export function workClosedIn(catalog: CoreCatalog, read: RecordReader, key: { subject: string; id: string }): boolean {
  const record = read.record(key.subject, key.id)
  return record !== NO_RECORD && workClosedOf(catalog, read, key.subject, record)
}

// 種類 subject の作業のレコードの before（作ったなら none）から after への変わりで、作業が終わったか（閉じていない物から閉じた物に変わった）
export function workEnded(
  catalog: CoreCatalog,
  read: RecordReader,
  subject: string,
  before: unknown,
  after: unknown,
): boolean {
  return (
    workClosedOf(catalog, read, subject, after) &&
    (before === NO_RECORD || !workClosedOf(catalog, read, subject, before))
  )
}

// 作業のレコード（workClosed を持つ種類）が消えたらそのブックを完全に消し、作業が終わったらそのブックのページとブックそれ自身のアノテーションを消す
export const FOLLOW_WORK_ENDED: FollowStepDef = {
  watches: { having: "workClosed" },
  writes: [],
  backyards: [TICKETS_HISTORY.id],
  reads: (change, catalog) =>
    change.after === REMOVED
      ? []
      : ((catalog.subjects.get(change.subject)?.workClosedReads ?? []).map(
          (subject): AnyRecordRead => ({ subject, where: [] }),
        ) as readonly RecordRead[]),
  follow: (change, ctx) => {
    if (change.after === REMOVED) return purgedOn(change)
    const kinds = ctx.catalog.subjects.get(change.subject)?.workClosedReads ?? []
    const read = readerOf(ctx.catalog, sourceOf(ctx.records), kinds)
    const ended = workEnded(ctx.catalog, read, change.subject, change.before, change.after)
    return ended
      ? {
          backyard: [
            {
              backyard: TICKETS_HISTORY.id,
              key: { subject: change.subject, id: change.id },
              does: "clear-annotations",
            },
          ],
        }
      : {}
  },
}
