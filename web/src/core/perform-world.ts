// 状態（World）から対象を選んでアクションを行い、変わった物だけの形にする。行う前の問い（permittedIn）も同じ対象の選び方で

import type { Annotation, Annotations, BookAnnotations, PageAnnotations, RecordAnnotations } from "./annotation"
import { recordCarryFiles } from "./assets"
import type { BookAnnotationsOf } from "./book-annotation"
import type { CoreCatalog } from "./core-catalog"
import {
  type ActionContext,
  type ActionOn,
  type ActionTarget,
  type AIEditTicketChange,
  type LibraryAIEditTicketChange,
  type RefreshRequest,
  takesBook,
} from "./def/action"
import type { OwnedHostMessage } from "./def/follow-step"
import type { SentPayload } from "./def/payload"
import { shownToAI } from "./def/subject"
import { namingOf, titleClashes, withFreeTitles } from "./entry-titles"
import { fail } from "./errors"
import { isHeld, type Library, type PageRow, type TableChanges } from "./folders"
import { bookMetaOf, bookOf, unheldIn } from "./folders-books"
import { noChanges, rowChanges } from "./folders-changes"
import {
  bookIdOf,
  hiddenOnlyBinder,
  inTrash,
  isAbsent,
  outsideBinderIn,
  outsideBinderMetaIn,
  permissionFoldersOf,
} from "./folders-tree"
import { isUnheldRecord, type NeededRecord, stoppingSource } from "./held-records"
import { idInText } from "./id-in-text"
import { contentsRead, entryToRead, libraryRead, libraryReadOf } from "./library-read"
import { ARGS_BYTES_MAX, jsonOver, pageGrewPastLimits, recordGrewPastLimit } from "./limits"
import { brokenRecipient } from "./mediator"
import { stampVersions } from "./page-versions"
import { type BinderOutsideBook, type PageAt, performById, permitted } from "./perform"
import { isRecordTarget } from "./perform-checks"
import { followedOut, sentIn, ticketsAfter, withFollowed, withOthersFollowed, withSentFollowed } from "./perform-follow"
import { NOT_IN_BOOK, type PermitContext, type Permitted } from "./perform-permit"
import { languageTitleTaken, type NoPage, noPage, type Refused } from "./perform-refusals"
import { bornOf, changedBook, changedLibrary, changedPage } from "./perform-world-changes"
import { withBoundGone, withRecordAnchorsGone, withRecordsGone, withWorkroomGone } from "./perform-world-gone"
import { goneReferredIn, pageBefore, recordBefore } from "./perform-world-refs"
import { FOLDERS, type WithFolders } from "./permission-input"
import type { RecordAnnotationsChange, RecordAnnotationsOf } from "./record-annotation"
import { otherChanges } from "./record-changes"
import { type RecordSource, readerOf, readFrom, SOURCE, sourceIn, sourceOf, type WithSource } from "./record-source"
import { type Counters, NO_RECORD, REMOVED, type RecordChange, type Records, recordKeyOf } from "./records"
import { sameData } from "./same"
import type { Book, BookMeta } from "./schema/book"
import type { Page } from "./schema/page"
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
  // ページが書庫のどこか（ゴミ箱・読めない物のフォルダの中も）に在るかの読み口（無ければ pages で見る。常駐の pages は、アクションが要るブックの分だけ）
  hasPage?: (id: string) => boolean
  // アセットがこのホストに在るかの読み口（無ければ見ない。アセットを持つのは常駐だけで、画面は見ない）
  hasAsset?: (id: string) => boolean
  // 運搬ファイルがこのホストに在るかと、その中身の読み口（どちらも常駐だけが持つ。中身の無い窓は、読むアクションを常駐へ送る）
  hasCarryFile?: (id: string) => boolean
  carryFile?: (id: string) => string | undefined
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
      // records のうち、フォローステップが応じて変えたレコード（core/mediator/follow.ts。常駐は、アクターに関わらず、これが編集ロックに当たれば断る）
      followed?: readonly { subject: string; id: string }[]
      // フォローステップがバックヤードの中で消したページ・フォルダと、名前を変えたブックと、アノテーションを消したページ（常駐は、アクターに関わらず、これが編集ロックに当たれば断る）
      followedRows?: readonly string[]
      // フォローステップがバックヤードの中を変えたときの、アクションが自分で変えたページとフォルダ（応じた分を当てる前。画面の履歴の段と書庫の履歴の段には、これだけを入れる）
      actionChanges?: TableChanges
      // フォローステップがバックヤードの中で変えたページとフォルダの id（アクションも変えた物を含む）
      followedRowIds?: readonly string[]
      hostMessages?: readonly OwnedHostMessage[] // フォローステップが返した、送る常駐メッセージの並び（常駐がバルクの書き込みと一緒に送る）
    }
  | Refused
  // 要る行が状態に無いか、中身を持っていない（常駐は、その行を足して行い直す）。books は、フォローステップがバックヤードの中に行う事の先のブックか、
  // ブックが新しく置いた参照エントリの指す先か、中身を持っていないページの id
  | { ok: false; reason: "needs-rows"; books: readonly string[]; records?: readonly NeededRecord[] }
  | NoBook
  | { ok: false; reason: "no-record"; detail: string }

// 宛先のブックが無い。detail は、on の形が取り違えだったときの AI への説明
type NoBook = { ok: false; reason: "no-book"; detail?: string }

// ページかアノテーションが対象のアクションの宛先（on のページ）と、そのページを持っているブック（どのブックにも入っていなければ、そのページと、認可ステップに見せるフォルダの列）。
// performIn と permittedIn で同じ決まりを使う。無い物として扱うページ（isAbsent。ゴミ箱のブックのページも）は、無いものとする
// built はブックを組む関数（行うときは bookOf、行う前に問うだけなら、中身を持っていないブックも組む bookMetaOf）
export function targetPageIn(
  world: Library,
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

// アクション id（対象 target）が読む物のうち、状態 world が中身を持っていないページの id（持っていれば空）。
// 書庫が対象なら書庫の全部（readsPages でページメタだけを読むと名乗ったアクションなら無し、読むブックを答えるアクションならそのブック）、ブックが対象なら宛先のブックかバインダ、ページとアノテーションが対象なら宛先のページを持っているブック（ブックの外なら、そのページ）、
// レコードが対象なら readsLibrary が答えた読むだけの物
function unheldFor(
  catalog: CoreCatalog,
  world: World,
  target: ActionTarget | undefined,
  id: string,
  args: unknown,
  on: ActionOn | undefined,
): readonly string[] {
  const readsPages = target === "library" ? catalog.actions.get(id)?.readsPages : undefined
  if (readsPages === "meta") return []
  if (readsPages !== undefined) {
    const parsed = catalog.actions.get(id)?.args.safeParse(args)
    // 引数の形が合わなければ、行うときに断る
    return parsed?.success
      ? (readsPages as (args: unknown) => readonly string[])(parsed.data).flatMap(b => unheldIn(world, b))
      : []
  }
  if (target === "library") return Object.values(world.pages).flatMap(p => (isHeld(p) ? [] : [p.id]))
  if (target === "book") return unheldIn(world, (on && "book" in on ? on.book : undefined) ?? "")
  if (target === "annotations" && on && ("record" in on || "book" in on)) return []
  if (target === "page" || target === "annotations") {
    const page = (on && "page" in on ? on.page : undefined) ?? ""
    return unheldIn(world, bookIdOf(world.folders, page) ?? page)
  }
  if (target === undefined || !isRecordTarget(catalog, target)) return []
  const read = libraryReadOf(catalog, id, args)
  return read === undefined ? [] : contentsRead(read).flatMap(b => unheldIn(world, entryToRead(world, b)))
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
  if (jsonOver(args, ARGS_BYTES_MAX)) return { ok: false, reason: "refused", detail: ARGS_TOO_LARGE(id) }
  const source = world.source ?? sourceOf(world.records)
  if (!source.mayBeUnheld) return performedWhole(world, id, args, on, given)
  // 中身を持っていないレコードの後読みフィールドを読んだら、行わずに、足りないレコードを返す
  const needs = new Map<string, NeededRecord>()
  const lacking = (): PerformedIn => ({ ok: false, reason: "needs-rows", books: [], records: [...needs.values()] })
  try {
    const done = performedWhole(
      { ...world, source: stoppingSource(given.catalog, source, r => needs.set(recordKeyOf(r), r)) },
      id,
      args,
      on,
      given,
    )
    if (!done.ok) return needs.size > 0 ? lacking() : done
    for (const c of done.records ?? []) if (isUnheldRecord(c.record)) needs.set(recordKeyOf(c), c)
    return needs.size > 0 ? lacking() : done
  } catch (e) {
    if (needs.size > 0) return lacking()
    throw e
  }
}

// アクションを行い、またぐ決まりを当てた結果
function performedWhole(
  world: World,
  id: string,
  args: unknown,
  on: ActionOn | undefined,
  given: Omit<ActionContext, "naming">,
): PerformedIn {
  const done = performed(world, id, args, on, given)
  if (!done.ok) return done
  const refused = grownPastLimits(world, done) ?? goneReferredIn(given.catalog, world, done)
  if (refused) return { ok: false, reason: "refused", detail: refused }
  const bound = withRecordAnchorsGone(
    given.catalog,
    world,
    withRecordsGone(given.catalog, world, withBoundGone(given.catalog, world, done)),
  )
  return withVersionsStamped(
    given.catalog,
    withWorkroomGone(given.catalog, world, withRecipientsKept(given, world, id, bound)),
  )
}

const ARGS_TOO_LARGE = (id: string) => `the arguments of ${id} are larger than an action takes`
const PAGE_TOO_LARGE = (page: string) =>
  `${idInText(page)} would grow past what a page holds (its data or its items); make it smaller or split it into pages`
const RECORD_TOO_LARGE = (subject: string, record: string) =>
  `${subject} ${idInText(record)} would grow past what a record holds`

// 行った結果 done で、上限を超えて増えたページかレコードがあれば、その断りの文（無ければ undefined）。
// 上限を超えたままでも、増やさない書き込みは通す（前から在る大きな物を直せるように）。中身を持たない行（ページメタだけ）は見ない
function grownPastLimits(world: World, done: PerformedIn): string | undefined {
  if (!done.ok) return undefined
  for (const [id, row] of Object.entries(done.changes?.pages ?? {})) {
    if (row === REMOVED || !isHeld(row)) continue
    if (pageGrewPastLimits(pageBefore(world, id), row as Page)) return PAGE_TOO_LARGE(id)
  }
  for (const c of done.records ?? []) {
    if (c.record === REMOVED) continue
    if (recordGrewPastLimit(recordBefore(world, c.subject, c.id), c.record)) return RECORD_TOO_LARGE(c.subject, c.id)
  }
  return undefined
}

// 行った結果 done の変わったページに、今の定義の版を記す（アクションが書いたページは、今の定義が書いたデータ。書き込みの入口で版を記すのはここ 1 か所）
function withVersionsStamped(catalog: CoreCatalog, done: PerformedIn): PerformedIn {
  if (!done.ok || !done.changes) return done
  const changes = stampChanges(catalog, done.changes)
  const actionChanges = done.actionChanges && stampChanges(catalog, done.actionChanges)
  if (changes === done.changes && actionChanges === done.actionChanges) return done
  return { ...done, changes, ...(actionChanges ? { actionChanges } : {}) }
}

// 履歴に残す、フォローステップが応じる前のページにも保存時と同じ版を記す。
function stampChanges(catalog: CoreCatalog, changes: TableChanges): TableChanges {
  const pages = changes.pages
  let stamped: Record<string, PageRow | typeof REMOVED> | undefined
  for (const [id, row] of Object.entries(pages)) {
    // 中身を持たない行（ページメタだけ）は、中の物が分からないので記さない（中身は変わっていない）
    if (row === REMOVED || !isHeld(row)) continue
    const next = stampVersions(catalog, row)
    if (next === row) continue
    stamped ??= { ...pages }
    stamped[id] = next
  }
  return stamped ? { ...changes, pages: stamped } : changes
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
  return annotationsPerformed(
    world,
    ctx,
    id,
    args,
    { holder: { subject, id: recordId, record } },
    annotations,
    next => ({
      recordAnnotations: [{ subject, id: recordId, annotations: next }],
    }),
  )
}

// アノテーションが対象のアクション id を、on の book のブックか、ブックの外のバインダのアノテーションに行う（無い・ゴミ箱の中なら no-book）
function performOnBook(world: World, on: { book: string }, id: string, args: unknown, ctx: ActionContext): PerformedIn {
  const annotated = targetLineupIn(ctx.catalog, world, id, on, bookMetaOf)
  if (!annotated) return { ok: false, reason: "no-book" }
  const annotations = world.bookAnnotations?.(on.book) ?? []
  return annotationsPerformed(world, ctx, id, args, { annotated }, annotations, next => ({
    bookAnnotations: { [on.book]: next },
  }))
}

// アノテーションが対象のアクション id を、宛先 at（ページ・レコード・ブックかブックの外のバインダ）の今の並び annotations に行う。並びが変わったら、変わった並びを placed で結果に置き、
// 送ったアノテーションと待たなくなったアノテーションにフォローステップを応じさせる（変わらなければ、結果だけ）
function annotationsPerformed(
  world: World,
  ctx: ActionContext,
  id: string,
  args: unknown,
  at: object,
  annotations: readonly Annotation[],
  placed: (
    next: readonly Annotation[],
  ) => Pick<Extract<PerformedIn, { ok: true }>, "annotations" | "recordAnnotations" | "bookAnnotations">,
): PerformedIn {
  const done = performById({ ...at, annotations }, id, args, ctx)
  if (!done.ok) return done
  const next = (done.next as PageAnnotations | RecordAnnotations | BookAnnotations).annotations
  if (next === annotations) return { ok: true, result: done.result }
  return withSentFollowed(world, ctx, id, { ok: true, result: done.result, ...placed(next) })
}

// performIn の本体（結び付くレコードを足す前）
function performed(
  world: World,
  id: string,
  args: unknown,
  on: ActionOn | undefined,
  given: Omit<ActionContext, "naming">,
): PerformedIn {
  // 名前を引く決まりは、どの対象のアクションにも、状態の利用者の設定から入れる
  const naming = namingOf(given.catalog, world.settings)
  const { inWindowOnly, ...common } = given
  const windowOnly = given.catalog.actions.get(id)?.windowOnly
  const ctx: ActionContext = {
    ...common,
    ...(windowOnly && inWindowOnly ? { inWindowOnly } : {}),
    naming,
    ...settingIn(given.catalog, world.settings, id),
    ...inputsOf(world),
  }
  const target: ActionTarget | undefined = ctx.catalog.actions.get(id)?.target
  if (windowOnly && !inWindowOnly)
    return {
      ok: false,
      reason: "refused",
      detail: `${id} is done only in a window, while its writes stay in the window (during a usage tour)`,
    }
  const born = bornOf(ctx.catalog, world, ctx.catalog.actions.get(id))
  const wrongOn = onRefusal(ctx.catalog, target, on)
  if (wrongOn) return wrongOn
  if (target === "annotations" && on && "record" in on) return performOnRecord(world, on, id, args, ctx)
  if (target === "annotations" && on && "book" in on) return performOnBook(world, on, id, args, ctx)
  const unheld = unheldFor(ctx.catalog, world, target, id, args, on)
  if (unheld.length > 0) return { ok: false, reason: "needs-rows", books: unheld }
  if (ctx.catalog.actions.get(id)?.carryFiles === "reads" && !world.carryFile)
    return { ok: false, reason: "needs-rows", books: [] }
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
    return annotationsPerformed(world, ctx, id, args, at, world.annotations[at.page] ?? [], next => ({
      annotations: { [at.page]: next },
    }))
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
      ...(read && ctx.catalog.actions.get(id)?.carryFiles === "reads"
        ? { carryFile: carryFileOf(ctx.catalog, world, read.record) }
        : {}),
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

// 読み口 record で引いたレコードの指す運搬ファイル（種類の carryFilesOf が答えた 1 つ目）の中身を、状態 world から読む口（指していない・無ければ undefined）
const carryFileOf =
  (catalog: CoreCatalog, world: World, record: (subject: string, id: string) => unknown) =>
  (subject: string, id: string): string | undefined => {
    const now = record(subject, id)
    if (now === NO_RECORD || now === undefined) return undefined
    const [file] = recordCarryFiles(catalog, subject, now).ids
    return file === undefined ? undefined : world.carryFile?.(file)
  }

// アクション id が番号を受け取る口: 種類 subject の区切り scope の次の番号（numberIn）と、writes に書いた番号を振る種類が在れば ctx に足す numberOf、
// 進めた番号（used。種類の id → 区切り → 次の番号）。番号は状態 world の番号の表から進める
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
// 作るレコードの id は今ある id と重ならない。readsLibrary を書いたアクションには、答えた物だけを ctx.library に渡す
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
    ...(action?.readsLibrary ? { library: libraryRead(world, libraryReadOf(ctx.catalog, id, args) ?? []) } : {}),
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

// 認可ステップが読む、状態 world のレコードの読み口と書庫のフォルダ（アクションの文脈に、core の中だけで引く鍵で持たせる）
const inputsOf = (world: World): WithSource & WithFolders => ({
  [SOURCE]: world.source ?? sourceOf(world.records),
  [FOLDERS]: world.folders,
})

// アクション id が readsSettings に書いた利用者の設定の項目を、状態の利用者の設定 settings から読む口（書いていなければ無し）
function settingIn(catalog: CoreCatalog, settings: Settings, id: string): Pick<ActionContext, "setting"> {
  const named = catalog.actions.get(id)?.readsSettings
  if (!named) return {}
  const reads: readonly string[] = typeof named === "function" ? named(catalog) : named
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
