// 世界（World）から対象を選んでアクションを行い、変わった物だけの形にする。行う前の問い（permittedIn）も同じ対象の選び方で

import type { Actor } from "./actor"
import {
  type Annotation,
  type Annotations,
  type BookAnnotations,
  type PageAnnotations,
  prune,
  type RecordAnnotations,
} from "./annotation"
import { allPagesOf } from "./book"
import { annotatableGone, type BookAnnotationsOf } from "./book-annotation"
import type { CoreCatalog } from "./core-catalog"
import {
  type ActionContext,
  type ActionDef,
  type ActionOn,
  type ActionTarget,
  type AIEditTicketChange,
  type LibraryAIEditTicketChange,
  type OtherRecord,
  type RefreshRequest,
  takesBook,
} from "./def/action"
import type {
  AnnotatedOn,
  FollowedAwaitingEnded,
  FollowedEntryChange,
  FollowedSentAnnotation,
  OwnedHostMessage,
} from "./def/follow-step"
import type { SentPayload } from "./def/payload"
import { shownToAI } from "./def/subject"
import { placeOf } from "./entries"
import { type Naming, namingOf, titleClashes, withFreeTitles } from "./entry-titles"
import { fail, problem, problemText } from "./errors"
import { isHeld, type Library, type PageRow, type TableChanges } from "./folders"
import { bookMetaOf, bookOf, unheldIn } from "./folders-books"
import { changesBetween, createdIn, noChanges, placedChanges, rowChanges, withChanges } from "./folders-changes"
import {
  bookIdOf,
  hiddenOnlyBinder,
  inTrash,
  isAbsent,
  outsideBinderIn,
  outsideBinderMetaIn,
  permissionFoldersOf,
  treeHolds,
} from "./folders-tree"
import { shownBetween } from "./hidden-library"
import { idInText } from "./id-in-text"
import type { Books } from "./library"
import {
  awaitingEnded,
  bornHiddenIn,
  boundRecordChanges,
  boundRemovals,
  brokenRecipient,
  entryChangesOf,
  followChanges,
  followedInBackyard,
  sentAnnotations,
  workroomRemovals,
  workroomsGone,
} from "./mediator"
import { type BinderOutsideBook, type PageAt, type PageOutsideBook, performById } from "./perform"
import { hidingDeclined, isRecordTarget } from "./perform-checks"
import { brokenIn } from "./perform-library"
import { NOT_IN_BOOK, type PermitContext, type Permitted, permitted } from "./perform-permit"
import {
  brokenResult,
  languageTitleTaken,
  type NoPage,
  noPage,
  type Refused,
  refusedWith,
  titleTaken,
} from "./perform-refusals"
import { FOLDERS, type WithFolders } from "./permission-input"
import type { ItemPage } from "./placed"
import { type RecordAnnotationsChange, type RecordAnnotationsOf, recordAnchorsGone } from "./record-annotation"
import { otherChanges } from "./record-changes"
import { type RecordSource, readerOf, readFrom, SOURCE, sourceIn, sourceOf, type WithSource } from "./record-source"
import { type Counters, NO_RECORD, REMOVED, type RecordChange, type Records } from "./records"
import { deadReferences, newReferencesHold, unreadTargets } from "./references"
import { sameData } from "./same"
import type { Book, BookMeta } from "./schema/book"
import { langChosen, type Settings, userSetting } from "./settings"

// アクションが変えるもの全部: ページの表とフォルダの表（ゴミ箱のブックの分も。ブックは、ここから組む。core/folders.ts）と、利用者の設定と、ページごとのアノテーションと、対象の定義が足した種類のレコードと番号の表
export interface World extends Library {
  settings: Settings
  annotations: Annotations
  records: Records // 対象の定義が足した種類ごとのレコード（種類の id → id → レコード）
  counters: Counters // 番号を振る種類ごとの、区切りごとの次の番号
  // レコードの読み口（無ければ records から引く。ホストのエンジンは、records に宛先だけを持ち、ほかは置き場所から引く読み口を渡す）
  source?: RecordSource
  // 全部のページのアノテーションの読み口（読めない物のフォルダの中のページも。無ければ annotations。ホストのエンジンは、要るページだけを annotations に持ち、
  // ほかは常駐から引く読み口を渡す）。ワークルームが消えた書き込みでだけ引く
  allAnnotations?: () => Annotations
  // レコードのアノテーションの読み口（無ければ、どのレコードにも無い）
  recordAnnotations?: RecordAnnotationsOf
  // アノテーションの有るレコードの全部の読み口（無ければ、どのレコードにも無い）。ワークルームが消えた書き込みでだけ引く
  allRecordAnnotations?: () => readonly RecordAnnotationsChange[]
  // ブックのアノテーションの読み口（無ければ、どのブックにも無い）
  bookAnnotations?: BookAnnotationsOf
  // アノテーションの有るブック・ブックの外のバインダの全部の読み口（id → 並び。無ければ、どれにも無い）。ワークルームが消えた書き込みでだけ引く
  allBookAnnotations?: () => Annotations
}

// performIn の結果。変わったものだけを持つ（changes は変わった・足した・無くなったページとフォルダ。ブック・ページ・書庫が対象のアクションで、何も変わらなければ無い。
// annotations はアノテーションが変わったページの id → 新しい並び。アノテーションが対象のアクションのほか、ページの物が消えたときと、ページが無くなったときと、ブックが一覧から無くなったときにも変わる）
export type PerformedIn =
  | {
      ok: true
      result: unknown
      changes?: TableChanges
      settings?: Settings
      annotations?: Annotations
      recordAnnotations?: readonly RecordAnnotationsChange[] // アノテーションが変わったレコードの、新しい並び（レコードが変わって結び付く物が無くなったときも）
      bookAnnotations?: Annotations // アノテーションが変わったブック・ブックの外のバインダの id → 新しい並び（空の並びは消す）
      records?: readonly RecordChange[] // レコードか書庫が対象のアクションで変わったレコード（レコードが対象なら宛先の 1 件が先で、ほかは run が返した順。1 つのトランザクションで当てる）
      counters?: Counters // レコードか書庫が対象のアクションが進めた番号（種類の id → 区切り → 次の番号。進めた区切りだけ）
      // レコードか書庫が対象のアクションが返した、AI 編集チケットの変え方の並び（レコードと同じ 1 回の書き込みで当てる。書庫が対象なら変え方ごとに種類を持つ）
      aiEditTickets?: readonly (AIEditTicketChange | LibraryAIEditTicketChange)[]
      payloads?: readonly SentPayload[] // レコードか書庫が対象のアクションが返した、送る matomezu ペイロードの並び（常駐がバルクの書き込みと一緒に送る）
      refreshRequest?: RefreshRequest // 書庫かレコードが対象のアクションが返したリフレッシュリクエスト（常駐が、バルクが通ったら行った参加者に覚える）
      // records のうち、フォローステップが応じて変えたレコード（core/mediator/follow.ts。常駐は、行う者に関わらず、これが編集ロックに当たれば断る）
      followed?: readonly { subject: string; id: string }[]
      // フォローステップがバックヤードの中で消したページ・フォルダと、名前を変えたブックと、アノテーションを消したページ（常駐は、行う者に関わらず、これが編集ロックに当たれば断る）
      followedRows?: readonly string[]
      // フォローステップがバックヤードの中を変えたときの、アクションが自分で変えたページとフォルダ（応じた分を当てる前。画面の履歴の段と書庫の履歴の段には、これだけを入れる）
      actionChanges?: TableChanges
      // フォローステップがバックヤードの中で変えたページとフォルダの id（アクションも変えた物を含む）
      followedRowIds?: readonly string[]
      hostMessages?: readonly OwnedHostMessage[] // フォローステップが返した、送る常駐メッセージの並び（常駐がバルクの書き込みと一緒に送る）
    }
  | Refused
  // 要る行が世界に無いか、中身を持っていない（常駐は、その行を足して行い直す）。books は、フォローステップがバックヤードの中に行う事の先のブックか、
  // ブックが新しく置いた参照エントリの指す先か、中身を持っていないページの id
  | { ok: false; reason: "needs-rows"; books: readonly string[] }
  | NoBook
  | { ok: false; reason: "no-record"; detail: string }

// 宛先のブックが無い。detail は、on の形が取り違えだったときの AI への説明
type NoBook = { ok: false; reason: "no-book"; detail?: string }

// ページかアノテーションが対象のアクションの宛先（on のページ）と、そのページを持っているブック（どのブックにも入っていなければ、そのページと、認可ステップに見せるフォルダの列）。
// performIn と permittedIn で同じ決まりを使う。無い物として扱うページ（isAbsent。ゴミ箱のブックのページも）は、無いものとする
// built はブックを組む関数（行うときは bookOf、行う前に問うだけなら、中身を持っていないブックも組む bookMetaOf）
function targetPageIn(
  world: World,
  on: ActionOn | undefined,
  built: (library: Library, id: string) => Book | BookMeta | undefined = bookOf,
): PageAt | NoPage {
  const page = (on && "page" in on ? on.page : undefined) ?? ""
  const row = world.pages[page]
  if (!row || isAbsent(world, page)) return noPage(page)
  const id = bookIdOf(world.folders, page)
  const book = id === undefined ? undefined : (built(world, id) as Book | undefined)
  if (id !== undefined && !book) return noPage(page)
  return book
    ? { book, page }
    : { book: NOT_IN_BOOK, page, held: row, folders: permissionFoldersOf(world.folders, page) }
}

// アクション id（対象 target）が読む物のうち、世界 world が中身を持っていないページの id（持っていれば空）。
// 書庫が対象なら書庫の全部、ブックが対象なら宛先のブックかバインダ、ページとアノテーションが対象なら宛先のページを持っているブック（ブックの外なら、そのページ）、
// レコードが対象なら引数から答えた読むだけのブック
function unheldFor(
  catalog: CoreCatalog,
  world: World,
  target: ActionTarget | undefined,
  id: string,
  args: unknown,
  on: ActionOn | undefined,
): readonly string[] {
  if (target === "library") return Object.values(world.pages).flatMap(p => (isHeld(p) ? [] : [p.id]))
  if (target === "book") return unheldIn(world, (on && "book" in on ? on.book : undefined) ?? "")
  if (target === "annotations" && on && ("record" in on || "book" in on)) return []
  if (target === "page" || target === "annotations") {
    const page = (on && "page" in on ? on.page : undefined) ?? ""
    return unheldIn(world, bookIdOf(world.folders, page) ?? page)
  }
  if (target === undefined || !isRecordTarget(catalog, target)) return []
  const action = catalog.actions.get(id)
  const parsed = action?.readsBooks ? action.args.safeParse(args) : undefined
  if (!action?.readsBooks || !parsed?.success) return []
  return (action.readsBooks as (args: unknown) => readonly string[])(parsed.data).flatMap(b => unheldIn(world, b))
}

// on.record に指した id のレコードが無いときの断り: どの種類のどの id が無いか。AI に見える種類なら、直し方（一覧の引き方）と種類の説明（id が何の id か）も
function noRecord(
  catalog: CoreCatalog,
  target: string,
  wanted: string,
): { ok: false; reason: "no-record"; detail: string } {
  const def = catalog.subjects.get(target)
  // AI に見せる種類（aiBrief を書いた種類）だけ、一覧の引き方と種類の説明を言う
  const shown = def !== undefined && shownToAI(def)
  const list = shown ? `; read_records with kind ${target} lists the records` : ""
  const about = shown ? ` About that subject: ${def.aiDescription}` : ""
  return {
    ok: false,
    reason: "no-record",
    detail: `there is no ${target} record with the id ${idInText(wanted)} (on.record is the id of a record of the action's subject${list}).${about}`,
  }
}

// アクションを行うのに、書庫からは名前だけを読むか（利用者の設定が対象のアクション。言語を変えるときに、システムフォルダの名前と同じフォルダのほかの物の名前を比べる）。
// そうなら、常駐は、ページの中身でなくページメタだけの行で書庫を渡せる
export const readsOnlyNames = (target: ActionTarget | undefined): boolean => target === "settings"

// 対象を world から選んでアクションを行う（画面の store・常駐・行い直しで同じ決まりを使う）。
// ブックが対象なら on のブックか、ブックの外のバインダで（ゴミ箱の中の物は無いものとして断る。ブックにだけ行えるアクションは、バインダを断る）、ページとアノテーションが対象なら on のページを持っているブックで（ブックの外のページなら、そのページで）行い、ブックの id を変えたら断る。同じ値の設定は変わらなかったとみなす。
// ブックが変わったら、無くなった物をそのページのアノテーションのアンカーから外し（core/annotation.ts の prune）、無くなったページと、一覧から無くなったブックのページと、ゴミ箱に入ったページのアノテーションは消す
export function performIn(
  world: World,
  id: string,
  args: unknown,
  on: ActionOn | undefined,
  given: Omit<ActionContext, "naming">,
): PerformedIn {
  const done = performed(world, id, args, on, given)
  if (!done.ok) return done
  const bound = withRecordAnchorsGone(
    given.catalog,
    world,
    withRecordsGone(given.catalog, world, withBoundGone(given.catalog, world, done)),
  )
  return withWorkroomGone(given.catalog, world, withRecipientsKept(given, world, id, bound))
}

// 行った結果 done に、変わった・消えたレコードで結び付く物が無くなったアノテーションを外す変わりを足した物（同じ書き込みで外し、認可ステップにも編集ロックにも止められない）
function withRecordAnchorsGone(catalog: CoreCatalog, world: World, done: PerformedIn): PerformedIn {
  if (!done.ok || !done.records || !world.recordAnnotations) return done
  const changed = new Map((done.recordAnnotations ?? []).map(c => [`${c.subject}\n${c.id}`, c.annotations]))
  const of: RecordAnnotationsOf = (subject, id) =>
    changed.get(`${subject}\n${id}`) ?? world.recordAnnotations?.(subject, id) ?? []
  const gone = recordAnchorsGone(catalog, of, done.records)
  if (gone.length === 0) return done
  const keys = new Set(gone.map(c => `${c.subject}\n${c.id}`))
  const kept = (done.recordAnnotations ?? []).filter(c => !keys.has(`${c.subject}\n${c.id}`))
  return { ...done, recordAnnotations: [...kept, ...gone] }
}

// 行った結果 done のうち、送り先を持つアノテーション（ページの物もレコードの物も）を足した・送り直した・送り先を変えた物ごとに、keepsRecipient の確かめをかける。
// 守らないステップがあれば断る（送り先が在るか・届くかは、確かめる認可ステップが決める）
function withRecipientsKept(
  given: Omit<ActionContext, "naming">,
  world: World,
  id: string,
  done: PerformedIn,
): PerformedIn {
  if (!done.ok || (!done.annotations && !done.recordAnnotations && !done.bookAnnotations)) return done
  const action = given.catalog.actions.get(id)
  if (!action) return done
  const ctx = { ...given, ...inputsOf(world) }
  const sent = sentIn(given.catalog, world, done, given.actor)
  for (const { workroom, annotation, on } of sent) {
    const permission = brokenRecipient(ctx, action, { workroom, annotation, on })
    if (permission) return { ok: false, reason: "denied", permission }
  }
  return done
}

// アノテーションの変わった結果 done の、変わった所ごとの付いている所 on と、行う前の並び was と後の並び now（世界 world は行う前）。ページ・レコード・ブックの物を同じ形にする
type AnnotationsDone = Pick<Extract<PerformedIn, { ok: true }>, "annotations" | "recordAnnotations" | "bookAnnotations">
function changedPlaces(
  world: World,
  done: AnnotationsDone,
): { on: AnnotatedOn; was: readonly Annotation[]; now: readonly Annotation[] }[] {
  const onPages = Object.entries(done.annotations ?? {}).map(([page, now]) => {
    const folder = placeOf(world.folders, page)?.holder.id
    return { on: { page, ...(folder !== undefined ? { folder } : {}) }, was: world.annotations[page] ?? [], now }
  })
  const onRecords = (done.recordAnnotations ?? []).map(c => ({
    on: { subject: c.subject, record: c.id },
    was: world.recordAnnotations?.(c.subject, c.id) ?? [],
    now: c.annotations,
  }))
  const onBooks = Object.entries(done.bookAnnotations ?? {}).map(([book, now]) => ({
    on: { book },
    was: world.bookAnnotations?.(book) ?? [],
    now,
  }))
  return [...onPages, ...onRecords, ...onBooks]
}

// 行った者 by が行った結果 done のうち、送り先を持つアノテーション（ページ・レコード・ブックの物）を足した・送り直した・送り先を変えた物（世界 world は行う前）。
// keepsRecipient にかける物と、送ったアノテーションを見るフォローステップに渡す物は、これで同じ物にする
function sentIn(catalog: CoreCatalog, world: World, done: AnnotationsDone, by: Actor): FollowedSentAnnotation[] {
  return changedPlaces(world, done).flatMap(({ on, was, now }) =>
    sentAnnotations(catalog, { at: was }, { at: now }).map(s => ({
      by,
      workroom: s.workroom,
      annotation: s.annotation,
      on,
    })),
  )
}

// 行った者 by が行った結果 done のうち、送り先の AI の応えを待っていたアノテーション（ページ・レコード・ブックの物）を、読んだ・消した・送り先を変えた物（世界 world は行う前）。
// 待たなくなったアノテーションを見るフォローステップに渡す物
function endedIn(catalog: CoreCatalog, world: World, done: AnnotationsDone, by: Actor): FollowedAwaitingEnded[] {
  return changedPlaces(world, done).flatMap(({ on, was, now }) =>
    awaitingEnded(catalog, { at: was }, { at: now }).map(e => ({
      by,
      workroom: e.workroom,
      before: e.before,
      after: e.after,
      on,
    })),
  )
}
// レコードの種類と id の鍵
const recordKey = (c: { subject: string; id: string }) => `${c.subject}\n${c.id}`

// レコードの並びの変わりを、鍵 → 並びにした物
const recordKeyed = (list: readonly RecordAnnotationsChange[]): Annotations =>
  Object.fromEntries(list.map(c => [recordKey(c), c.annotations]))

// 行った結果 done に、消えたワークルームを送り先に持つアノテーション（種類の定義の recipient）を、どのページ・レコード・ブックからも消す変わりを足した物。
// 同じ書き込みで消し、認可ステップにも編集ロックにも止められない。done が同じ書き込みで変えたページのアノテーションは、その後の並びから消す
function withWorkroomGone(catalog: CoreCatalog, world: World, done: PerformedIn): PerformedIn {
  if (!done.ok) return done
  const gone = workroomsGone(catalog, done.records ?? [])
  if (gone.size === 0) return done
  const all = { ...(world.allAnnotations?.() ?? world.annotations), ...world.annotations, ...done.annotations }
  const removed = workroomRemovals(catalog, all, room => gone.has(room))
  // レコードの物も（done が同じ書き込みで変えたレコードの物は、その後の並びから）
  const allRecords = [...(world.allRecordAnnotations?.() ?? []), ...(done.recordAnnotations ?? [])]
  const keyed = new Map(allRecords.map(c => [recordKey(c), c]))
  const removedOnRecords = Object.entries(
    workroomRemovals(catalog, recordKeyed([...keyed.values()]), room => gone.has(room)),
  ).flatMap(([key, annotations]) => {
    const c = keyed.get(key)
    return c ? [{ subject: c.subject, id: c.id, annotations }] : []
  })
  // ブックの物も
  const allBooks = { ...world.allBookAnnotations?.(), ...done.bookAnnotations }
  const removedOnBooks = workroomRemovals(catalog, allBooks, room => gone.has(room))
  if (Object.keys(removed).length === 0 && removedOnRecords.length === 0 && Object.keys(removedOnBooks).length === 0)
    return done
  const recordAnnotations = [
    ...(done.recordAnnotations ?? []).filter(c => !removedOnRecords.some(r => recordKey(r) === recordKey(c))),
    ...removedOnRecords,
  ]
  return {
    ...done,
    ...(Object.keys(removed).length > 0 ? { annotations: { ...done.annotations, ...removed } } : {}),
    ...(recordAnnotations.length > 0 ? { recordAnnotations } : {}),
    ...(Object.keys(removedOnBooks).length > 0
      ? { bookAnnotations: { ...done.bookAnnotations, ...removedOnBooks } }
      : {}),
  }
}

// 行った結果 done に、完全に消えたページ・フォルダ（バインダ・ブックも）に結び付くレコード（対象の定義の boundEntry）を消す変わりを足した物。
// 同じ書き込みで消し、RECORDS_MAX に数えず、フォローステップは応じない。done が同じ書き込みで直したレコードも消す
function withBoundGone(catalog: CoreCatalog, world: World, done: Extract<PerformedIn, { ok: true }>): PerformedIn {
  const gone = [...Object.entries(done.changes?.pages ?? {}), ...Object.entries(done.changes?.folders ?? {})].flatMap(
    ([id, row]) => (row === REMOVED ? [id] : []),
  )
  const removed = new Map(
    boundRemovals(catalog, world.source ?? sourceOf(world.records), gone).map(c => [`${c.subject}\n${c.id}`, c]),
  )
  if (removed.size === 0) return done
  // 同じ書き込みで直したレコードは、その位置で消す変わりに替え、ほかは後ろに足す
  const records = (done.records ?? []).map(c => {
    const key = `${c.subject}\n${c.id}`
    const removal = removed.get(key)
    removed.delete(key)
    return removal ?? c
  })
  return { ...done, records: [...records, ...removed.values()] }
}

// 行った結果 done に、消えたレコードを指す値を直す変わり（消えた先の片付け。core/mediator/bound-records.ts）を足した物。
// 同じ書き込みで直し、RECORDS_MAX に数えず、認可ステップにも止められず、フォローステップは応じない。直したレコードは、アクションが自分で変えたレコードと同じに records に入れる
// （followed に入れない。編集ロックは、AI と lockedForUser のアクションだけを断る）
function withRecordsGone(catalog: CoreCatalog, world: World, done: PerformedIn): PerformedIn {
  if (!done.ok || !(done.records ?? []).some(c => c.record === REMOVED)) return done
  const out = boundRecordChanges(catalog, world.source ?? sourceOf(world.records), done.records ?? [])
  if ("wrongShape" in out)
    return { ok: false, reason: "refused", detail: problemText(problem("E338", { subject: out.wrongShape })) }
  if (out.changes.length === 0) return done
  const fixed = new Map(out.changes.map(c => [`${c.subject}\n${c.id}`, c]))
  // 同じ書き込みで直したレコードは、その位置で直した変わりに替え、ほかは後ろに足す
  const records = (done.records ?? []).map(c => {
    const key = `${c.subject}\n${c.id}`
    const change = fixed.get(key)
    fixed.delete(key)
    return change ?? c
  })
  return { ...done, records: [...records, ...fixed.values()] }
}

// アクションの対象 target に、宛先 on の形が合わなければ、その断り（合えば undefined）。performIn と permittedIn の頭で、行の足りなさを見る前に同じ決まりで確かめる。
// 書庫と利用者の設定は on を取らない。ブックは on.book、ページは on.page、アノテーションは on.page か、on.record と on.subject（アノテーションを受ける種類）か、on.book を取る。
// 対象の定義が足した種類（レコード）は on.record を取る（無ければ新しく作る）
function onRefusal(
  catalog: CoreCatalog,
  target: ActionTarget | undefined,
  on: ActionOn | undefined,
): Refused | NoBook | undefined {
  if (on === undefined || target === undefined) return undefined
  const given = "record" in on ? "on.record" : "page" in on ? "on.page" : "on.book"
  if (target === "library" || target === "settings")
    return { ok: false, reason: "refused", detail: `this action takes no on (its target is ${target}): leave on out` }
  if ("subject" in on && on.subject !== undefined && target !== "annotations")
    return { ok: false, reason: "refused", detail: "on.subject is only for an annotation action on a record" }
  if (isRecordTarget(catalog, target) && given !== "on.record")
    return {
      ok: false,
      reason: "refused",
      detail: `this action (target: ${target}) takes on.record, or no on to make a new record; not ${given}`,
    }
  if (target === "book" && given !== "on.book")
    return { ok: false, reason: "no-book", detail: `this action (target: book) takes on.book, not ${given}` }
  if (target === "page" && given !== "on.page")
    return { ok: false, reason: "no-page", detail: `this action (target: page) takes on.page, not ${given}` }
  if (target !== "annotations" || !("record" in on)) return undefined
  if (on.subject === undefined)
    return { ok: false, reason: "refused", detail: "on.subject (the kind of the record) goes with on.record" }
  if (!catalog.subjects.get(on.subject)?.annotations)
    return { ok: false, reason: "refused", detail: `the records of ${on.subject} take no annotations` }
  return undefined
}

// アノテーションが対象のアクション id を、on の種類 subject の record のレコードのアノテーションに行う（種類が受けなければ断る）
function performOnRecord(
  world: World,
  on: { record: string; subject?: string },
  id: string,
  args: unknown,
  ctx: ActionContext,
): PerformedIn {
  const { record: recordId, subject = "" } = on // subject は onRefusal が確かめた
  const record = (world.source ?? sourceOf(world.records)).byId(subject, recordId)
  if (record === undefined) return noRecord(ctx.catalog, subject, recordId)
  const annotations = world.recordAnnotations?.(subject, recordId) ?? []
  const done = performById({ holder: { subject, id: recordId, record }, annotations }, id, args, ctx)
  if (!done.ok) return done
  const next = (done.next as RecordAnnotations).annotations
  if (next === annotations) return { ok: true, result: done.result }
  const out = {
    ok: true as const,
    result: done.result,
    recordAnnotations: [{ subject, id: recordId, annotations: next }],
  }
  return withSentFollowed(world, ctx, id, out)
}

// アノテーションが対象のアクション id を、on の book のブックか、ブックの外のバインダのアノテーションに行う（無い・ゴミ箱の中なら no-book）
function performOnBook(world: World, on: { book: string }, id: string, args: unknown, ctx: ActionContext): PerformedIn {
  const annotated = targetLineupIn(ctx.catalog, world, id, on, bookMetaOf)
  if (!annotated) return { ok: false, reason: "no-book" }
  const annotations = world.bookAnnotations?.(on.book) ?? []
  const done = performById({ annotated, annotations }, id, args, ctx)
  if (!done.ok) return done
  const next = (done.next as BookAnnotations).annotations
  if (next === annotations) return { ok: true, result: done.result }
  return withSentFollowed(world, ctx, id, { ok: true, result: done.result, bookAnnotations: { [on.book]: next } })
}

// アノテーションが対象のアクション id の結果 out に、送ったアノテーションと待たなくなったアノテーションにフォローステップを応じさせた変わりを足す（応じる物が無ければ out のまま）
function withSentFollowed(
  world: World,
  ctx: ActionContext,
  id: string,
  out: Extract<PerformedIn, { ok: true }>,
): PerformedIn {
  const sent = sentIn(ctx.catalog, world, out, ctx.actor)
  const ended = endedIn(ctx.catalog, world, out, ctx.actor)
  if (sent.length === 0 && ended.length === 0) return out
  const after: World = { ...world, annotations: { ...world.annotations, ...out.annotations } }
  const source = world.source ?? sourceOf(world.records)
  const followed = withFollowed(after, ctx, ctx.catalog.actions.get(id), source, [], [], sent, ended)
  if (!followed.ok) return followed
  const { annotations, bookAnnotations, ...rest } = followedOut(followed)
  const merged = { ...out.annotations, ...annotations }
  const mergedBooks = { ...out.bookAnnotations, ...bookAnnotations }
  return {
    ...out,
    ...rest,
    ...(Object.keys(merged).length > 0 ? { annotations: merged } : {}),
    ...(Object.keys(mergedBooks).length > 0 ? { bookAnnotations: mergedBooks } : {}),
    ...ticketsAfter(out.aiEditTickets, followed.aiEditTickets),
  }
}

// performIn の本体（結び付くレコードを足す前）
function performed(
  world: World,
  id: string,
  args: unknown,
  on: ActionOn | undefined,
  given: Omit<ActionContext, "naming">,
): PerformedIn {
  // 名前を引く決まりは、どの対象のアクションにも、世界の利用者の設定から入れる
  const naming = namingOf(given.catalog, world.settings)
  const ctx: ActionContext = { ...given, naming, ...settingIn(given.catalog, world.settings, id), ...inputsOf(world) }
  const target: ActionTarget | undefined = ctx.catalog.actions.get(id)?.target
  const born = bornOf(ctx.catalog, world, ctx.catalog.actions.get(id))
  const wrongOn = onRefusal(ctx.catalog, target, on)
  if (wrongOn) return wrongOn
  if (target === "annotations" && on && "record" in on) return performOnRecord(world, on, id, args, ctx)
  if (target === "annotations" && on && "book" in on) return performOnBook(world, on, id, args, ctx)
  const unheld = unheldFor(ctx.catalog, world, target, id, args, on)
  if (unheld.length > 0) return { ok: false, reason: "needs-rows", books: unheld }
  if (target !== undefined && isRecordTarget(ctx.catalog, target))
    return performRecord(world, target, id, args, on, ctx)
  if (target === "book") {
    const at = targetLineupIn(ctx.catalog, world, id, on)
    if (!at) return { ok: false, reason: "no-book" }
    const changed =
      "binder" in at
        ? changedLibrary(naming, world, performById(at, id, args, ctx), born)
        : changedBook(ctx.naming, world, at, id, performById(at, id, args, ctx), born)
    return changed.ok ? withOthersFollowed(world, ctx, id, changed, []) : changed
  }
  if (target === "annotations") {
    const at = targetPageIn(world, on)
    if ("ok" in at) return at
    const annotations = world.annotations[at.page] ?? []
    const done = performById({ ...at, annotations }, id, args, ctx)
    if (!done.ok) return done
    const next = (done.next as PageAnnotations).annotations
    if (next === annotations) return { ok: true, result: done.result }
    const out = { ok: true as const, result: done.result, annotations: { [at.page]: next } }
    return withSentFollowed(world, ctx, id, out)
  }
  if (target === "page") {
    const at = targetPageIn(world, on)
    if ("ok" in at) return at
    const changed =
      at.book === NOT_IN_BOOK
        ? changedPage(ctx.naming, world, at, performById(at, id, args, ctx))
        : changedBook(ctx.naming, world, at.book, id, performById(at, id, args, ctx), born)
    return changed.ok ? withOthersFollowed(world, ctx, id, changed, []) : changed
  }
  if (target === "library") {
    const library: Library = { pages: world.pages, folders: world.folders }
    const subjects = ctx.catalog.actions.get(id)?.readsSubjects?.(ctx.catalog)
    const read = subjects ? readerOf(ctx.catalog, sourceIn(ctx), subjects) : undefined
    const { numberOf, used } = numbering(world, ctx, id)
    const done = performById(library, id, args, {
      ...ctx,
      ...(read ? { record: read.record, find: read.find } : {}),
      ...numberOf,
    })
    const changed = changedLibrary(naming, world, done, born)
    if (!changed.ok || !done.ok) return changed
    const followed = withOthersFollowed(world, ctx, id, changed, done.others ?? [])
    return followed.ok && (done.others ?? []).length > 0 && Object.keys(used).length > 0
      ? { ...followed, counters: used }
      : followed
  }
  const done = performById(world.settings, id, args, ctx)
  if (!done.ok) return done
  const next = done.next as Settings
  const same = sameData(next, world.settings)
  if (same) return { ok: true, result: done.result }
  // 選んでいた言語を変えて、名前を設定の言語で引く物（システムフォルダ）の名前が、同じフォルダのほかの物と重なるなら断る（書庫の行は変えない）。
  // 言語を選んでいない所から初めて選ぶのは、変えるのでないので断らず、当たる物に、常駐が書庫を整えるときと同じ withFreeTitles で番号を付けて、同じバルクで書く
  const library: Library = { pages: world.pages, folders: world.folders }
  const nextNaming = namingOf(ctx.catalog, next)
  if (nextNaming.lang === naming.lang) return { ok: true, result: done.result, settings: next }
  if (langChosen(ctx.catalog, world.settings)) {
    const clashes = titleClashes(library, nextNaming)
    if (clashes.length > 0) return languageTitleTaken(library, clashes, nextNaming)
    return { ok: true, result: done.result, settings: next }
  }
  const freed = withFreeTitles(library, nextNaming).next
  const changes = rowChanges(library, freed)
  return { ok: true, result: done.result, settings: next, ...(noChanges(changes) ? {} : { changes }) }
}

// 書庫の変わりに、隠しページで生まれるタイプの新しいページを隠しページにして入れる関数（メディエーターの bornHiddenIn。世界 world に id が無かったページ）。
// アクション action の変わりと、フォローステップの変わりにかける。画面の履歴の置き直し（restores）は、段に記した hidden のまま入れるので、かけない
type BornHidden = (changes: TableChanges) => TableChanges
const bornOf =
  (catalog: CoreCatalog, world: World, action: ActionDef | undefined): BornHidden =>
  changes =>
    action?.restores === true ? changes : bornHiddenIn(catalog, world.pages, changes)

// 書庫を変えるアクション（書庫が対象か、ブックの外のバインダに行った、ブックが対象のアクション）の結果 done を、変わった物だけの形にする。
// 足したブックと無くなったブックの置き場所を書き、木の決まりと名前の重なりを確かめ、無くなったページと、ゴミ箱に入ったページ（ゴミ箱に入った物の中のページも）のアノテーションと、
// ブックのアノテーションを持てなくなったブック・バインダのアノテーションは消し、
// 変わったページでは、無くなった物をアノテーションのアンカーから外す（名前は naming で引く）。新しいページを隠しページで生まれさせるのは born（名前の重なりを見る前に）
function changedLibrary(
  naming: Naming,
  world: World,
  done: ReturnType<typeof performById>,
  born: BornHidden,
): PerformedIn {
  if (!done.ok) return done
  const library: Library = { pages: world.pages, folders: world.folders }
  const made = rowChanges(library, done.next as Library)
  // 木の決まりを守っていた世界は、行った後も守る
  const changes = born(placedChanges(world, made))
  const after = withChanges(world, changes)
  if (!treeHolds(after))
    return refusedWith(
      "it would break the library's tree (such as a folder put into itself or into a book, or a system folder moved out of the library home)",
    )
  const clashes = titleClashes(after, naming)
  if (clashes.length > 0) return titleTaken(after, clashes, naming)
  const changed: Record<string, readonly Annotation[]> = {}
  for (const [p, list] of Object.entries(world.annotations)) {
    if (list.length === 0) continue
    const page = changes.pages[p]
    if (page === REMOVED || (inTrash(after.folders, p) && !inTrash(world.folders, p))) changed[p] = []
    else if (page !== undefined) {
      const was = world.pages[p]
      const kept = prune(list, was?.kind === "page" ? was : page, page)
      if (kept !== list) changed[p] = kept
    }
  }
  // ブックのアノテーションは、持てなくなったブック・バインダ（無くなった・ゴミ箱に入った・ブックの中へ入った）の物を消す
  const books = Object.fromEntries(
    annotatableGone(world.folders, after.folders, changes).flatMap(id =>
      (world.bookAnnotations?.(id) ?? []).length > 0 ? [[id, []]] : [],
    ),
  )
  return {
    ok: true,
    result: done.result,
    ...(noChanges(changes) ? {} : { changes }),
    ...(Object.keys(changed).length === 0 ? {} : { annotations: changed }),
    ...(Object.keys(books).length === 0 ? {} : { bookAnnotations: books }),
    ...(done.aiEditTickets ? { aiEditTickets: done.aiEditTickets } : {}),
    ...(done.payloads ? { payloads: done.payloads } : {}),
    ...(done.refreshRequest ? { refreshRequest: done.refreshRequest } : {}),
  }
}

// 変わり changes が新しく足すページ・フォルダの id が、世界 world にもう在るか（行う前のブック before に無かった物を足すなら、その id は世界のどこにも無いこと。
// ページもフォルダも、ちょうど 1 つのフォルダに入り、id は世界の中で重ならない）
const collides = (world: Library, before: readonly Book[], changes: TableChanges): boolean =>
  createdIn(before, changes).some(id => id in world.pages || id in world.folders)

// ブックを変えるアクション id の結果 done を、変わった物だけの形にする（book は行う前のブック。残れなくなったほかのブックの参照エントリも外す）。
// ブックの id を変えていたら断り、変わったページでは無くなった物をアノテーションのアンカーから外し、無くなったページのアノテーションは消す（名前は naming で引く）
function changedBook(
  naming: Naming,
  world: World,
  book: Book,
  id: string,
  done: ReturnType<typeof performById>,
  born: BornHidden,
): PerformedIn {
  if (!done.ok) return done
  const next = done.next as Book
  if (next.id !== book.id) return brokenResult(id, "the rule that a book keeps its id")
  if (next === book) return { ok: true, result: done.result }
  const own = changesBetween([book], [next])
  if (collides(world, [book], own))
    return brokenResult(id, "the rule that a new page or binder takes an id not in the library")
  const after = withChanges(world, own)
  const unread = unreadTargets(after, book, next)
  if (unread.length > 0) return { ok: false, reason: "needs-rows", books: unread }
  if (!newReferencesHold(after, book, next))
    return refusedWith(
      "a reference entry can point only at a book, binder or page in sight (not in the trash, not in this book, not in a backyard; a page not in a binder)",
    )
  // ページやバインダを消して・入れ替えて、ほかのブックの参照エントリが残れなくなったら、同じ書き込みで外す
  // （残れなくなるのはフォルダの並びが変わったときだけなので、ページの中身だけの変わりでは確かめない）
  const dead = Object.keys(own.folders).length === 0 ? {} : deadReferences(after)
  const changes = born(Object.keys(dead).length === 0 ? own : { ...own, folders: { ...own.folders, ...dead } })
  if (next.title !== book.title) {
    const clashes = titleClashes(after, naming)
    if (clashes.length > 0) return titleTaken(after, clashes, naming)
  }
  const { annotations } = world
  const now = new Map(allPagesOf(next).map(p => [p.id, p]))
  const changed: Record<string, readonly Annotation[]> = {}
  for (const was of allPagesOf(book)) {
    const list = annotations[was.id]
    if (!list || list.length === 0) continue
    const page = now.get(was.id)
    const kept = !page ? [] : page === was ? list : prune(list, was, page)
    if (kept !== list) changed[was.id] = kept
  }
  return {
    ok: true,
    result: done.result,
    ...(noChanges(changes) ? {} : { changes }),
    ...(Object.keys(changed).length === 0 ? {} : { annotations: changed }),
    ...(done.refreshRequest ? { refreshRequest: done.refreshRequest } : {}),
  }
}

// ブックの外のページを変えるアクションの結果 done を、変わった物だけの形にする（at は行う前の宛先）。
// 入っているバインダの中の紙と向きがそろわなくなるなら断り、名前を変えて同じフォルダの中の名前と重なるなら名前が重なる断りにする（名前は naming で引く）。
// 無くなった物は、そのページのアノテーションのアンカーから外す
function changedPage(
  naming: Naming,
  world: World,
  at: PageOutsideBook,
  done: ReturnType<typeof performById>,
): PerformedIn {
  if (!done.ok) return done
  const next = done.next as ItemPage
  if (next === at.held) return { ok: true, result: done.result }
  const changes: TableChanges = { pages: { [next.id]: next as PageRow }, folders: {} }
  const binder = at.folders[0]?.folderRole === "binder" ? at.folders[0] : undefined
  const mates = (binder?.lineup ?? []).flatMap(r => {
    const row = r.id === next.id ? next : world.pages[r.id]
    return row?.kind === "page" ? [row] : []
  })
  if (mates.some(p => p.paper !== next.paper || p.orientation !== next.orientation))
    return refusedWith("the pages of a binder share one paper size and orientation; change them on the binder")
  if (next.title !== at.held.title) {
    const after = withChanges(world, changes)
    const clashes = titleClashes(after, naming)
    if (clashes.length > 0) return titleTaken(after, clashes, naming)
  }
  const list = world.annotations[next.id]
  const kept = list && list.length > 0 ? prune(list, at.held, next) : list
  return {
    ok: true,
    result: done.result,
    changes,
    ...(kept !== list && kept ? { annotations: { [next.id]: kept } } : {}),
  }
}

// アクション id が番号を受け取る口: 種類 subject の区切り scope の次の番号（numberIn）と、writes に書いた番号を振る種類が在れば ctx に足す numberOf、
// 進めた番号（used。種類の id → 区切り → 次の番号）。番号は世界 world の番号の表から進める
function numbering(world: World, ctx: ActionContext, id: string) {
  const written: readonly string[] = (ctx.catalog.actions.get(id)?.writes ?? []).filter(
    s => ctx.catalog.subjects.get(s)?.numbered,
  )
  const used: Record<string, Record<string, number>> = {}
  const numberIn = (subject: string, scope: string) => {
    const now = used[subject] ?? {}
    const n = now[scope] ?? world.counters[subject]?.[scope] ?? 1
    used[subject] = { ...now, [scope]: n + 1 }
    return n
  }
  const numberOf =
    written.length > 0
      ? {
          numberOf: (subject: string, scope: string) => {
            if (!written.includes(subject)) fail("E136", { id, subject })
            return numberIn(subject, scope)
          },
        }
      : {}
  return { numberIn, numberOf, used }
}

// レコードが対象のアクションを行う: on の record のレコード（無ければ新しく作る）を渡し、宛先と、run が返したほかのレコード（同じ種類か writes の種類）を変えた結果を返す。
// 作るレコードの id は今ある id と重ならない。readsBooks を書いたアクションには、引数が答えた id のブックだけを ctx.books に渡す
function performRecord(
  world: World,
  target: string,
  id: string,
  args: unknown,
  on: ActionOn | undefined,
  ctx: ActionContext,
): PerformedIn {
  const source = world.source ?? sourceOf(world.records)
  const def = ctx.catalog.subjects.get(target)
  const action = ctx.catalog.actions.get(id)
  const { numberIn, numberOf, used } = numbering(world, ctx, id)
  const wanted = on && "record" in on ? on.record : undefined
  const now = wanted === undefined ? NO_RECORD : source.byId(target, wanted)
  if (now === undefined) return noRecord(ctx.catalog, target, wanted as string)
  const referred = now === NO_RECORD ? [] : (def?.refers?.(now as never) ?? [])
  const read = action
    ? readFrom(ctx.catalog, source, action, args, ctx.actor, wanted, referred)
    : { records: {}, keys: {}, record: () => NO_RECORD }
  const withBase: ActionContext & WithSource = {
    ...ctx,
    [SOURCE]: source,
    records: read.records,
    keys: read.keys,
    record: read.record,
    ...(action?.readsBooks ? { books: booksRead(world, action, args) } : {}),
    ...(def?.numbered ? { number: (scope: string) => numberIn(target, scope) } : {}),
    ...numberOf,
  }
  const done = performById(now, id, args, withBase)
  if (!done.ok) return done
  const next = done.next as unknown
  const changes: RecordChange[] = []
  if (next === REMOVED) changes.push({ subject: target, id: wanted as string, record: REMOVED })
  else if (next !== now) {
    const made = (next as { id: string }).id
    if (now === NO_RECORD && source.byId(target, made) !== undefined)
      return {
        ok: false,
        reason: "refused",
        detail: `the ${target} record ${idInText(made)} is already there: change it with on.record set to ${idInText(made)}; leaving on out makes a new record`,
      }
    changes.push({ subject: target, id: made, record: next })
  }
  changes.push(...otherChanges(source, target, done.others ?? []))
  const followed = withFollowed(world, ctx, action, source, changes)
  if (!followed.ok) return followed
  return {
    ok: true,
    result: done.result,
    ...followedOut(followed),
    ...(followed.records.length > 0 && Object.keys(used).length > 0 ? { counters: used } : {}),
    ...ticketsAfter(done.aiEditTickets, followed.aiEditTickets),
    ...(done.payloads ? { payloads: done.payloads } : {}),
    ...(done.refreshRequest ? { refreshRequest: done.refreshRequest } : {}),
  }
}

// フォローステップが応じた結果（records は、アクションが変えたレコードと、応じて変えたレコード）
type FollowedIn = {
  ok: true
  records: readonly RecordChange[]
  followed: readonly { subject: string; id: string }[]
  hostMessages: readonly OwnedHostMessage[]
  aiEditTickets: readonly LibraryAIEditTicketChange[]
  changes?: TableChanges
  annotations: Annotations
  bookAnnotations: Annotations
  followedRows: readonly string[]
}

// アクションが返した AI 編集チケットの変え方 own と、フォローステップが返した物 followed を、当てる順（アクションの物が先）に並べた aiEditTickets（無ければ入れない）
const ticketsAfter = (
  own: readonly (AIEditTicketChange | LibraryAIEditTicketChange)[] | undefined,
  followed: readonly LibraryAIEditTicketChange[],
) => {
  const all = [...(own ?? []), ...followed]
  return all.length > 0 ? { aiEditTickets: all } : {}
}

// アクション action が変えたレコード changes とブック・ページの変わり entries と送ったアノテーション sent と待たなくなったアノテーション ended にフォローステップを当て、バックヤードの中に行う事を世界 world（アクションが変えた書庫を当てた後）に当てる。
// レコードが対象のアクションと書庫が対象のアクションで同じ決まりを使う
function withFollowed(
  world: World,
  ctx: ActionContext,
  action: ActionDef | undefined,
  source: RecordSource,
  changes: readonly RecordChange[],
  entries: readonly FollowedEntryChange[] = [],
  sent: readonly FollowedSentAnnotation[] = [],
  ended: readonly FollowedAwaitingEnded[] = [],
): FollowedIn | Exclude<PerformedIn, { ok: true }> {
  const followed = action
    ? followChanges(ctx, action, source, changes, entries, sent, ended)
    : { ok: true as const, records: changes, followed: [], backyard: [], hostMessages: [], aiEditTickets: [] }
  if (!followed.ok) return followed
  const yard = followedInBackyard(world, world.annotations, followed.backyard, world.bookAnnotations ?? NO_BOOK_NOTES)
  if (!yard.ok) return { ok: false, reason: "needs-rows", books: yard.needs }
  // フォローステップは、隠しページかを変えない（隠しページを作るのも。make で置くブックのページも）
  const hiding = yard.changes && hidingDeclined(world.pages, withChanges(world, yard.changes).pages, NO_HIDING)
  if (hiding) return { ok: false, reason: "refused", detail: `a follow step: ${hiding}` }
  if (action && yard.changes) {
    const kept = brokenIn(ctx, action, world, withChanges(world, yard.changes), "follow")
    if (kept) return { ok: false, reason: "denied", ...kept }
  }
  // 隠しページで生まれるタイプの、フォローステップが作ったページは、確かめの後に土台が隠しページにして入れる
  const tables = yard.changes && bornOf(ctx.catalog, world, undefined)(yard.changes)
  const removed = (rows: Readonly<Record<string, unknown>> = {}) =>
    Object.entries(rows).flatMap(([id, r]) => (r === REMOVED ? [id] : []))
  const retitled = (rows: TableChanges["folders"] = {}) =>
    Object.entries(rows).flatMap(([id, r]) => (r !== REMOVED && r.folderRole === "book" ? [id] : []))
  const followedRows = [
    ...new Set([
      ...Object.keys(yard.annotations),
      ...removed(tables?.pages),
      ...removed(tables?.folders),
      ...retitled(tables?.folders),
    ]),
  ]
  return {
    ok: true,
    records: followed.records,
    followed: followed.followed,
    hostMessages: followed.hostMessages,
    ...(tables ? { changes: tables } : {}),
    aiEditTickets: followed.aiEditTickets,
    annotations: yard.annotations,
    bookAnnotations: yard.bookAnnotations,
    followedRows,
  }
}

// フォローステップが名指す隠しページ（無い。フォローステップは隠しページかを変えない）
const NO_HIDING: ReadonlySet<string> = new Set()

// ブックのアノテーションの読み口を持たない世界の読み口（どのブックにも無い）
const NO_BOOK_NOTES: BookAnnotationsOf = () => []

// 書庫を変えないときの、ページとフォルダの変わり
const NO_TABLE_CHANGES: TableChanges = { pages: {}, folders: {} }

// フォローステップが応じた結果 f の、PerformedIn に入れる物（空の物は入れない）
const followedOut = (f: FollowedIn) => ({
  ...(f.changes
    ? {
        changes: f.changes,
        actionChanges: NO_TABLE_CHANGES,
        followedRowIds: [...Object.keys(f.changes.pages), ...Object.keys(f.changes.folders)],
      }
    : {}),
  ...(Object.keys(f.annotations).length > 0 ? { annotations: f.annotations } : {}),
  ...(Object.keys(f.bookAnnotations).length > 0 ? { bookAnnotations: f.bookAnnotations } : {}),
  ...(f.followedRows.length > 0 ? { followedRows: f.followedRows } : {}),
  ...(f.hostMessages.length > 0 ? { hostMessages: f.hostMessages } : {}),
  ...(f.records.length > 0 ? { records: f.records } : {}),
  ...(f.followed.length > 0 ? { followed: f.followed } : {}),
})

// 書庫・ブック・ページが対象のアクション id の結果 changed に、run が返したほかのレコード others の変わりと、それと変わったブック・ページと待たなくなったアノテーションに
// フォローステップが応じた変わりを足す（バックヤードの中に行う事は、アクションが変えた書庫に当てる）
function withOthersFollowed(
  world: World,
  ctx: ActionContext,
  id: string,
  changed: Extract<PerformedIn, { ok: true }>,
  others: readonly OtherRecord<never>[],
): PerformedIn {
  const source = world.source ?? sourceOf(world.records)
  const changes = otherChanges(source, undefined, others)
  const applied = changed.changes ? withChanges(world, changed.changes) : undefined
  // ブック・ページを見るフォローステップには、隠しページを無い物にした前と後を見せる（shownBetween。隠す・戻すのは見せない）
  const entries =
    changed.changes && applied ? entryChangesOf(ctx.catalog, ...shownBetween(world, applied), changed.changes) : []
  // ページの物が消えた・ページが無くなったときも、待っていたアノテーションが消える
  const ended = endedIn(ctx.catalog, world, changed, ctx.actor)
  if (changes.length === 0 && entries.length === 0 && ended.length === 0) return changed
  const after: World = {
    ...world,
    ...(applied ?? {}),
    annotations: { ...world.annotations, ...changed.annotations },
  }
  const followed = withFollowed(after, ctx, ctx.catalog.actions.get(id), source, changes, entries, [], ended)
  if (!followed.ok) return followed
  const out = followedOut(followed)
  // アクションが足した行を、応じたフォローステップが消したなら、その行は変わりに残さない（前も後も無い）
  const merged = <T>(
    was: Readonly<Record<string, T>>,
    a: Readonly<Record<string, T | typeof REMOVED>>,
    b: Readonly<Record<string, T | typeof REMOVED>>,
  ) => Object.fromEntries(Object.entries({ ...a, ...b }).filter(([id, r]) => r !== REMOVED || id in was))
  const tables =
    changed.changes && out.changes
      ? {
          pages: merged(world.pages, changed.changes.pages, out.changes.pages),
          folders: merged(world.folders, changed.changes.folders, out.changes.folders),
        }
      : (out.changes ?? changed.changes)
  const annotations = { ...changed.annotations, ...out.annotations }
  const bookAnnotations = { ...changed.bookAnnotations, ...out.bookAnnotations }
  return {
    ...changed,
    ...out,
    ...(tables ? { changes: tables } : {}),
    ...(out.changes ? { actionChanges: changed.changes ?? NO_TABLE_CHANGES } : {}),
    ...(Object.keys(annotations).length > 0 ? { annotations } : {}),
    ...(Object.keys(bookAnnotations).length > 0 ? { bookAnnotations } : {}),
    ...ticketsAfter(changed.aiEditTickets, followed.aiEditTickets),
  }
}

// アクション action が引数 args から答えた、読むだけのブック（world にあるブックだけ。引数が形に合わなければ無し）
function booksRead(world: World, action: ActionDef, args: unknown): Books {
  const parsed = action.args.safeParse(args)
  if (!parsed.success || !action.readsBooks) return {}
  const ids = (action.readsBooks as (args: unknown) => readonly string[])(parsed.data)
  return Object.fromEntries(
    ids.flatMap(id => {
      const book = bookOf(world, id)
      return book ? [[id, book]] : []
    }),
  )
}

// 認可ステップが読む、世界 world のレコードの読み口と書庫のフォルダ（アクションの文脈に、core の中だけで引く鍵で持たせる）
const inputsOf = (world: World): WithSource & WithFolders => ({
  [SOURCE]: world.source ?? sourceOf(world.records),
  [FOLDERS]: world.folders,
})

// アクション id が readsSettings に書いた利用者の設定の項目を、世界の利用者の設定 settings から読む口（書いていなければ無し）
function settingIn(catalog: CoreCatalog, settings: Settings, id: string): Pick<ActionContext, "setting"> {
  const reads = catalog.actions.get(id)?.readsSettings
  if (!reads) return {}
  return {
    setting: (setting: string) => (reads.includes(setting) ? userSetting(catalog, settings, setting) : undefined),
  }
}

// ブックが対象のアクション action（id）の宛先（on の book）: ブックか、ブックの外のバインダ（そのバインダの id と、それを持っている書庫）。
// 無いか、ゴミ箱の中の物か、ブックの中のバインダか、中が隠しページだけのブックの外のバインダか、ブックにだけ行えるアクション（takesBook）にバインダを名指したなら null。performIn と permittedIn で同じ決まりを使う
// built は targetPageIn と同じ
function targetLineupIn(
  catalog: CoreCatalog,
  world: World,
  action: string,
  on: ActionOn | undefined,
  built: (library: Library, id: string) => Book | BookMeta | undefined = bookOf,
): Book | BinderOutsideBook | null {
  const id = (on && "book" in on ? on.book : undefined) ?? ""
  const book = built(world, id) as Book | undefined
  if (book) return inTrash(world.folders, book.id) ? null : book
  const def = catalog.actions.get(action)
  const library: Library = { pages: world.pages, folders: world.folders }
  if (!def || takesBook(def) || !(built === bookOf ? outsideBinderIn : outsideBinderMetaIn)(library, id)) return null
  // 中が隠しページだけのバインダは、無い物
  if (hiddenOnlyBinder(library, id)) return null
  return { book: NOT_IN_BOOK, binder: id, library }
}

// world でアクション id を引数 args で行えるかを、行う前に問う（対象の選び方は performIn と同じ。run は回さない）。
// 問いはブックメタとページメタで組むので、中身を持っていないブックとページにも問える
export function permittedIn(
  world: World,
  id: string,
  args: unknown,
  on: ActionOn | undefined,
  given: PermitContext,
): Permitted | Refused | NoBook | ReturnType<typeof noRecord> {
  const ctx: PermitContext = { ...given, ...inputsOf(world) }
  const target: ActionTarget | undefined = ctx.catalog.actions.get(id)?.target
  const wrongOn = onRefusal(ctx.catalog, target, on)
  if (wrongOn) return wrongOn
  if (target === "book") {
    const at = targetLineupIn(ctx.catalog, world, id, on, bookMetaOf)
    return at ? permitted(at, id, args, ctx) : { ok: false, reason: "no-book" }
  }
  // レコードのアノテーションは、行うときと同じく、そのレコードのアノテーションに行う物として問う
  if (target === "annotations" && on && "record" in on) {
    const subject = ("subject" in on ? on.subject : undefined) ?? "" // onRefusal が確かめた
    const source = world.source ?? sourceOf(world.records)
    const record = source.byId(subject, on.record)
    if (record === undefined) return noRecord(ctx.catalog, subject, on.record)
    const annotations = world.recordAnnotations?.(subject, on.record) ?? []
    return permitted({ holder: { subject, id: on.record, record }, annotations }, id, args, {
      ...ctx,
      [SOURCE]: source,
      records: {},
    })
  }
  if (target === "annotations" && on && "book" in on) {
    const annotated = targetLineupIn(ctx.catalog, world, id, on, bookMetaOf)
    if (!annotated) return { ok: false, reason: "no-book" }
    return permitted({ annotated, annotations: world.bookAnnotations?.(on.book) ?? [] }, id, args, ctx)
  }
  if (target === "page" || target === "annotations") {
    const at = targetPageIn(world, on, bookMetaOf)
    if ("ok" in at) return at
    return permitted(target === "page" ? at : { ...at, annotations: world.annotations[at.page] ?? [] }, id, args, ctx)
  }
  if (target !== undefined && isRecordTarget(ctx.catalog, target)) {
    const wanted = on && "record" in on ? on.record : undefined
    const source = world.source ?? sourceOf(world.records)
    const now = wanted === undefined ? NO_RECORD : source.byId(target, wanted)
    return now === undefined
      ? noRecord(ctx.catalog, target, wanted as string)
      : permitted(now, id, args, { ...ctx, [SOURCE]: source, records: {} })
  }
  return permitted(
    target === "library" ? { pages: world.pages, folders: world.folders } : world.settings,
    id,
    args,
    ctx,
  )
}
