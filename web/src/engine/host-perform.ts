// 常駐が受けたアクションバルクを、台帳アセンブルの結果（Assembled）の機能台帳で状態（ブックと設定）に行い、変わったものを返す。
// 台帳アセンブルの結果は、呼ぶたびに引数で受ける。振る id と時点は、受けた物が無ければここで決める

import { actorOfWire, isAI, type WireActor } from "../core/actor"
import { type Annotations, restoreAnnotations } from "../core/annotation"
import { isBinderBackgroundIn } from "../core/binder-background"
import { findPage, foundPage, pageById, pagesOf } from "../core/book"
import { readablePage, readLibrary } from "../core/book-read"
import { type BulkFill, bulkActionOf, type LibraryRows, performBulk } from "../core/bulk"
import type { CoreCatalog } from "../core/core-catalog"
import { type ActionOn, type AIEditTicketChange, type RefreshRequest, stopsOnEditLock } from "../core/def/action"
import type { AnnotatedOn, OwnedHostMessage } from "../core/def/follow-step"
import { slideIsBackground } from "../core/def/page-type"
import type { Received, SentPayload } from "../core/def/payload"
import { binnedBetween } from "../core/entries"
import { type Library, NO_CHANGES, pageIn, type TableChanges } from "../core/folders"
import { bookOf, libraryOf } from "../core/folders-books"
import { createdOn, withChanges } from "../core/folders-changes"
import { atOutsideBinderPlace, atOutsidePagePlace, bookIdOf, outsideBinderIn } from "../core/folders-tree"
import { detectLang } from "../core/i18n/i18n"
import { idInText } from "../core/id-in-text"
import { changedIn } from "../core/ids"
import { type Awaited, type AwaitedAt, awaitingEnded, newlyAwaiting, refusalOf } from "../core/mediator"
import { changedPlaces } from "../core/perform-follow"
import type { PerformedIn, World } from "../core/perform-world"
import type { ItemPage } from "../core/placed"
import type { RecordAnnotationsChange } from "../core/record-annotation"
import { type Counters, REMOVED, type RecordChange, restoreCounters, restoreRecords } from "../core/records"
import type { Book } from "../core/schema/book"
import { langOf, restoreSettings } from "../core/settings"
import {
  type AiBrokenWord,
  type AiOverlap,
  type AiTruncated,
  aiBrokenWordsOfPage,
  aiOverlapsOfPage,
  aiTruncatedOfPage,
  NO_AI_BROKEN_WORDS,
  NO_AI_OVERLAPS,
  NO_AI_TRUNCATED,
  PROPOSAL_ASK,
  pageBackgroundTextsOf,
  pageTextOf,
} from "../plugins/base"
import type { Assembled } from "../store/plugin"
import { aiSchema, badArgsText } from "./ai-schema"
import { KEPT, rowsOfKeys } from "./kept-rows"
import {
  hostAllBookAnnotations,
  hostAllRecordAnnotations,
  hostAnnotations,
  hostBookAnnotations,
  hostCarryFiles,
  hostHasAsset,
  hostHasPage,
  hostRecordAnnotations,
  hostSource,
  withKeys,
} from "./records"
import { userLangIn } from "./texts"
import { type RowChange, rowChanges } from "./wire"

// 受けるもの。pages と folders は対象のアクションが要るブックのページとフォルダ（置き場所から読んだまま。一覧のアクションなら全部、レコードが対象のアクションなら readsLibrary が答えた物の分。matomezuActionNeeds の entries）、
// ids は振る id のもと（画面で先に行ったときの値。尽きたら randomUUID）
// アクションバルクの中のアクション 1 つ
interface WireBulkAction {
  action: string
  args: unknown
  on?: ActionOn
  fill?: BulkFill[] // 前の結果を入れる fill（AI が並べたときだけ）
  lang?: string // 画面で先に行ったときの言語。無ければ（AI が頼んだときなど）設定の言語の項目で決める（選んでいなければ userLang）
  ids?: string[]
  now?: string // 画面で先に行った時点。無ければ（AI が頼んだときなど）ホストが決めて渡す。それも無ければここで決める
  today?: string // now と同じ所が決めた日付（YYYY-MM-DD）。無ければ now の時点のここの暦の日付
}

export interface Input {
  actions: readonly WireBulkAction[] // アクションバルク（順に行い、全部通るか全部断る。AI の頼みは 1 つ）
  pages?: unknown[]
  folders?: unknown[]
  pageKeys?: readonly string[] // pages と同じ順の、行の鍵（常駐が本文から作る指紋。同じ鍵の行は前に受けた物を使い回す）
  folderKeys?: readonly string[] // folders と同じ順の、行の鍵
  // 名前を見るためだけに渡す行: ページメタだけの行と、それらを持つブック・バインダの行（書庫から名前だけを読むアクションだけのバルクの書庫の全部と、宛先の隣のブック・バインダ）。
  // 画面の窓と同じに、中身を持たない行として書庫に入れる（鍵が無いので覚えない）
  metaPages?: readonly unknown[]
  metaFolders?: readonly unknown[]
  settings: unknown
  userLang?: string // 利用者の窓の今の言語（常駐が覚えた物）。設定で言語を選んでいないときの、画面で先に行っていないアクションの言語（無ければ英語）
  annotations?: Readonly<Record<string, unknown>> // 要るブックのページのアノテーション（ページの id → 並び）
  counters?: unknown // 番号を振る種類の、区切りごとの次の番号（種類の id → 区切り → 次の番号。対象がその種類か、writes にその種類を書いたアクションのとき）
  records?: unknown // 対象の定義が足した種類のレコード（種類の id → id → レコード。レコードが対象のアクションのとき、宛先と読むだけの種類）
  catalogValue?: string
  actor?: WireActor // 頼んだ者（無ければ利用者。AI は入っているワークルームの id を持つ）
  talkedWorkroom?: string // 利用者トリガートークで行うときの、話した AI のワークルームの id（常駐が入れる。NO_WORKROOM なら入っていない）
  received?: Received // レシーバーを、届いた 1 通から行うときの、その 1 通（常駐が入れる。バルクはそのレシーバー 1 つ）
  watched?: Readonly<Record<string, readonly string[]>> // 利用者が直している物（ページかブックの id → その中の物の id。編集ロック）
  watchedRecords?: Readonly<Record<string, readonly string[]>> // 利用者が直しているレコード（対象の種類の id → レコードの id。編集ロック）
  // 利用者が直しているレコードのアノテーション（対象の種類の id → レコードの id → アノテーションの id。編集ロック）
  watchedRecordNotes?: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>
  // 利用者が直しているブックのアノテーション（ブックかブックの外のバインダの id → アノテーションの id。編集ロック）
  watchedBookNotes?: Readonly<Record<string, readonly string[]>>
  // AI が添えた、読んだページの版（ページの id → AI が読んだ版 read と、常駐が持つ今の版 now）。AI のアクションが、バルクの前から在るページを自分で変えるとき、
  // 添えたページは read が now と違えば page-changed で断り、添えていないページは文字が変わるなら version-needed で断る（消すだけなら断らない）
  versions?: Readonly<Record<string, { read: number; now: number }>>
}

// 返すもの。aiEditTickets はレコードが対象のアクションが返した AI 編集チケットの変え方の並び、pages と folders は変わった・足した・無くなったページとフォルダ（無くなった物は removed）、
// created はそのうち新しく足した物の id（常駐が、状態のどこにも無い id かを確かめる）、books は変わったブックの id（変わったページ・フォルダを持つブック。無くなったブックと、ゴミ箱に出入りしたブックも）、trashing は新しくゴミ箱に入るステージエントリ（ブックと、ブックの外のページ・バインダ）の id、annotations はアノテーションが変わったページの id → 新しい並び（空なら全部無くなった）、
// records は変わったレコードの並び（1 つのトランザクションで書く）、counters は進めた番号（種類の id → 区切り → 次の番号。進めた区切りだけ）。
// AI のアクションと lockedForUser のアクションが、受けた watched の物（ページの中の物・そのページのアノテーション・ページそのもの、ブックのバインダ・ブックそのもの）か watchedRecords のレコードか
// watchedRecordNotes のレコードのアノテーションか watchedBookNotes のブックのアノテーションを変えるか消すなら、何も変えずに being-edited で断る。
// 断ったら、detail に AI への説明（MCP 公開ツールが理由に添えて AI に返す）。認可ステップが止めたら（denied）、permission にそのステップの id
type Output =
  | {
      ok: true
      result: unknown // 最後のアクションの結果
      results: readonly unknown[] // アクションごとの結果（バルクの順）
      pages: readonly RowChange[]
      folders: readonly RowChange[]
      created: readonly string[]
      books: readonly string[]
      library?: LibraryRows // 書庫の履歴に入るアクションが変えたページとフォルダごとの、前と後（無ければ none）
      actionRows?: LibraryRows // フォローステップがバックヤードの中で変えたページとフォルダごとの、バルクの前と、アクションが自分で変えた分だけを当てた後
      followOnly?: readonly string[] // そのうち、アクションが自分では変えなかった物の id
      trashing: readonly string[]
      settings?: unknown
      annotations?: Annotations
      recordAnnotations?: readonly RecordAnnotationsChange[] // アノテーションが変わったレコードの新しい並び（空なら全部無くなった）
      bookAnnotations?: Annotations // アノテーションが変わったブック・ブックの外のバインダの id → 新しい並び（空なら全部無くなった）
      records?: readonly RecordChange[] // 変わったレコード（消したなら record は removed）
      counters?: Counters
      notice?: string
      aiEditTickets?: readonly (AIEditTicketChange & { subject: string })[] // subject は、その変え方を返したアクションの対象の種類
      payloads?: readonly SentPayload[] // 送る matomezu ペイロード（常駐が、送り先に参加の確定した参加者がいるかを確かめ、書き込みと一緒に送る）
      refreshRequest?: RefreshRequest // リフレッシュリクエスト（常駐が、書き込みが通ったら行った参加者に覚える）
      hostMessages?: readonly OwnedHostMessage[] // 送る常駐メッセージ（常駐が、送り先に参加の確定した参加者がいて、行った参加者のワークルームでなければ送る）
      awaited?: readonly Awaited[] // 送り先の AI の応えを新しく待つようになったアノテーション（常駐が、窓のアクションなら送り先の AI を起こす）
      awaitingEnded?: readonly (AwaitedAt & { id: string })[] // 送り先の AI の応えを待たなくなったアノテーションの、付いている所と id（常駐が、待つ間の知らせから外す）
    }
  | {
      ok: false
      reason: string
      permission?: string
      kind?: string
      message?: string // run が添えた、画面に出す断りの文言の鍵（窓が、画面で行ったときと同じ文言を出す）
      systemFolder?: string // 名前が重なる断り（title-taken）で、重なった相手がシステムフォルダのときの、その印
      detail?: string
      at?: number
      needs?: readonly string[] // needs-rows のとき、常駐が行を足して行い直す物の id（ブックか、参照エントリの指す先）
    } // at は断られたアクションが何番目か

declare const crypto: { randomUUID(): string }

// 理由ごとの AI への説明（規則の断り refused は、core がいつも何が当たらなかったかの文を添える）
const AI_REFUSALS: Record<Exclude<Exclude<PerformedIn, { ok: true }>["reason"], "refused">, string> = {
  unknown: "there is no action with that id (see actions)",
  "bad-args": "the args do not match the action's args (see actions)",
  "not-allowed":
    "the page's type (or, for an action on the whole book, the action itself; or, for the library, the settings and the records, the control center) does not allow it",
  denied: "a permission step stopped it",
  "no-book":
    "there is no book with that id, nor a binder that is not in a book (see list_books and read_folder); an action that needs the book itself (its name, its settings, its lock) is not done on such a binder",
  "no-page": "there is no page with that id (on.page is the id of a page; read_book and read_folder list pages)",
  "no-record": "there is no record with that id (on.record is the id of a record of the action's subject)",
  "needs-rows": "matomezu could not read what the action changes; try again",
}

const ASK_TO_ALLOW = `ask the user to allow it once with ${PROPOSAL_ASK.id}`

// 断りに、AI への説明を添える（action は断られたアクションの id）
function refusal(
  catalog: CoreCatalog,
  done: Exclude<PerformedIn, { ok: true }>,
  action: string | undefined,
): Extract<Output, { ok: false }> {
  if (done.reason === "needs-rows") return { ok: false, reason: done.reason, needs: done.books }
  const def = action === undefined ? undefined : catalog.actions.get(action)
  if (done.reason === "bad-args" && def)
    return {
      ok: false,
      reason: done.reason,
      detail: badArgsText(aiSchema(def.describeArgs?.(catalog) ?? def.args, catalog), done.issues),
    }
  if ("permission" in done)
    return {
      ...done,
      detail: `by ${done.permission}: ${refusalOf(catalog, done.permission) ?? AI_REFUSALS.denied}`,
    }
  if ("because" in done && done.because === "not-joined")
    return {
      ok: false,
      reason: done.reason,
      detail:
        "not-joined: you have not joined matomezu, or are no longer a participant (not accepted by the user yet, not told by the hook yet, or removed): until you join, you can only read, and every action is refused; ask the user in the chat",
    }
  if ("setting" in done && done.setting !== undefined) {
    const detail =
      done.because === "user-only"
        ? `the setting ${done.setting} is changed only by the user; ${catalog.userSettings.get(done.setting)?.proposable ? ASK_TO_ALLOW : "ask the user in the chat"}`
        : `the control center keeps the setting ${done.setting} fixed`
    return { ok: false, reason: done.reason, detail }
  }
  // AI が利用者に頼めるアクション（利用者だけの物）を直に行おうとしたら、頼み方を言う
  if (done.reason === "not-allowed" && def?.proposable)
    return { ok: false, reason: done.reason, detail: `${def.id} is only for the user; ${ASK_TO_ALLOW}` }
  // 断りの種類（run が添えた名前か、土台の種類）は、そのまま添える
  const kind = "kind" in done && done.kind !== undefined ? { kind: done.kind } : {}
  // 画面に出す断りの文言の鍵も、そのまま添える
  const message = "message" in done && done.message !== undefined ? { message: done.message } : {}
  // 名前が重なった相手のシステムフォルダの印も、そのまま添える
  const mark = "systemFolder" in done && done.systemFolder !== undefined ? { systemFolder: done.systemFolder } : {}
  if (done.reason === "refused" || ("detail" in done && done.detail !== undefined))
    return { ok: false, reason: done.reason, ...kind, ...message, ...mark, detail: done.detail }
  return { ok: false, reason: done.reason, ...kind, ...message, detail: AI_REFUSALS[done.reason] }
}

export function perform(of: Assembled, input: Input): Output {
  const { controlCenter } = of
  const catalog = of.catalog.core
  const settings = restoreSettings(input.settings)
  const fallback = userLangIn(catalog, input.userLang)
  const langFor = (l: string | undefined) =>
    l ? detectLang([l], catalog.langTags) : langOf(catalog, settings, fallback)
  const metaGiven = (input.metaPages?.length ?? 0) + (input.metaFolders?.length ?? 0) > 0
  const read = readLibrary(
    catalog,
    [...rowsOfKeys(KEPT.pages, input.pages ?? [], input.pageKeys), ...(input.metaPages ?? [])],
    [...rowsOfKeys(KEPT.folders, input.folders ?? [], input.folderKeys), ...(input.metaFolders ?? [])],
    metaGiven ? { metaRows: true } : {},
  )
  const books = Object.fromEntries(read.books.map(b => [b.id, b]))
  const annotations = Object.fromEntries(
    Object.entries(input.annotations ?? {}).map(([page, list]) => [page, restoreAnnotations(list)]),
  )
  const records = restoreRecords(input.records)
  const counters = restoreCounters(input.counters)
  const actor = actorOfWire(input.actor)
  if (!actor) return { ok: false, reason: "refused", detail: "the actor is of a kind this host does not know" }
  const source = hostSource(records)
  const tables = read.library
  const allAnnotations = hostAnnotations()
  const recordAnnotations = hostRecordAnnotations()
  const allRecordAnnotations = hostAllRecordAnnotations()
  const bookAnnotations = hostBookAnnotations()
  const allBookAnnotations = hostAllBookAnnotations()
  const hasAsset = hostHasAsset()
  const hasPage = hostHasPage()
  const world = {
    ...tables,
    settings,
    annotations,
    records,
    counters,
    ...(source ? { source } : {}),
    ...(allAnnotations ? { allAnnotations } : {}),
    ...(recordAnnotations ? { recordAnnotations } : {}),
    ...(allRecordAnnotations ? { allRecordAnnotations } : {}),
    ...(bookAnnotations ? { bookAnnotations } : {}),
    ...(allBookAnnotations ? { allBookAnnotations } : {}),
    ...(hasAsset ? { hasAsset } : {}),
    ...(hasPage ? { hasPage } : {}),
    ...hostCarryFiles(),
  }
  // 時点が渡されなかったアクションの時点（その日付も、bulkActionOf がこの同じ時点から決める）
  const at = new Date().toISOString()
  const steps = input.actions.map(a => bulkActionOf(a, () => crypto.randomUUID(), at, langFor(a.lang)))
  // AI のアクションと、利用者でも編集ロックで断るアクションは、利用者が直している物を変えも消しもしない（あとでやり直す）。バルクの中のアクションごとに見る。
  // レコードか書庫が対象のアクションは、変えるレコードのどれかを直しているなら、同じように断る（作るレコードは新しい id なので、直してはいない）。
  // フォローステップが応じて変えたレコードは、利用者のアクションでも断る（消えた先の片付けと boundEntry の消去は、アクションが自分で変えたレコードと同じ）
  const done = performBulk(
    world,
    steps,
    {
      catalog,
      controlCenter,
      lang: langFor(input.actions[0]?.lang),
      actor,
      ...(input.catalogValue ? { catalogValue: input.catalogValue } : {}),
      ...(input.received ? { received: input.received } : {}),
      ...(input.talkedWorkroom ? { talkedWorkroom: input.talkedWorkroom } : {}),
    },
    (i, before, after, one) => {
      const edited = (c: { subject: string; id: string }) => (input.watchedRecords?.[c.subject] ?? []).includes(c.id)
      if ((one.followed ?? []).some(edited)) return { ok: false as const, reason: "being-edited" as const }
      if ((one.followedRows ?? []).some(id => id in (input.watched ?? {})))
        return { ok: false as const, reason: "being-edited" as const }
      // 編集ロックに当たるなら being-edited が先（読み直しても、利用者が直し終えるまで書けない）
      const stale = () =>
        isAI(actor) ? versionRefusal(catalog, tables, before, after, one, input.versions) : undefined
      if (!stopsOnEditLock(catalog.actions.get(input.actions[i]?.action ?? ""), actor)) return stale()
      const editedRecord = (one.records ?? []).some(edited)
      const editedNotes = (one.recordAnnotations ?? []).some(c => {
        const list = input.watchedRecordNotes?.[c.subject]?.[c.id] ?? []
        return (
          list.length > 0 &&
          changedIn(before.recordAnnotations?.(c.subject, c.id) ?? [], c.annotations, list).length > 0
        )
      })
      const editedBookNotes = Object.entries(one.bookAnnotations ?? {}).some(([book, now]) => {
        const list = input.watchedBookNotes?.[book] ?? []
        return list.length > 0 && changedIn(before.bookAnnotations?.(book) ?? [], now, list).length > 0
      })
      return editedRecord ||
        editedNotes ||
        editedBookNotes ||
        touchedIn(before, after, one.annotations, input.watched).length > 0
        ? { ok: false as const, reason: "being-edited" as const }
        : stale()
    },
  )
  if (!done.ok)
    return {
      ...(done.reason === "being-edited"
        ? { ok: false, reason: done.reason }
        : isVersionRefusal(done)
          ? { ok: false, reason: done.reason, detail: done.detail }
          : refusal(catalog, done, input.actions[done.at]?.action)),
      at: done.at,
    }
  // 変わったブック（組み直した値）と、無くなったブック
  const after = done.changes ? withChanges(tables, done.changes) : tables
  const next = done.changes ? libraryOf(after) : books
  const changed = Object.values(next).filter(b => books[b.id] !== b)
  const removed = Object.keys(books).filter(id => !(id in next))
  // ゴミ箱に入ったブックと、ゴミ箱から出たブック（ブックを中に持つフォルダごと出入りしたときの、中のブックも。ブックの値は変わらない）
  // フォルダの行が変わらなければ、置き場所は変わらない
  const moved = Object.keys(done.changes?.folders ?? {}).length > 0
  const binned = moved ? binnedBetween(tables, after) : { trashed: [], restored: [] }
  const trashingBooks = binned.trashed.filter(id => id in next)
  // ゴミ箱に入った、ブックの外のページとバインダ（入る前の置き場所で見る。中に持つフォルダごと入ったときも）
  const trashingPages = binned.trashed.filter(
    id => atOutsidePagePlace(tables.folders, id) || atOutsideBinderPlace(tables.folders, id),
  )
  const restoring = binned.restored.filter(id => id in next)
  // ページメタだけの行で渡したブックは組めない（changed に入らない）ので、変わった行を持つブックを、行の置き場所からも引く
  const unbuilt = metaGiven ? booksHolding(after, done.changes) : []
  const pages = changedPages(books, changed, tables, after)
  const notice = [
    shiftNotice(pages),
    isAI(actor) ? truncatedNotice(catalog, pages) : null, // 知らせは AI にだけ届くので、人の操作では測らない
    isAI(actor) ? brokenWordsNotice(catalog, pages) : null,
    isAI(actor) ? overlapsNotice(catalog, pages) : null,
    followedNotice(done.followed ?? []),
  ]
    .filter(n => n !== null)
    .join(" ")
  const changes = done.changes ?? NO_CHANGES
  // バルク全体の前後で、待つようになった物と待たなくなった物を分ける
  const places = changedPlaces(world, done).map(({ on, was, now }) => ({
    at: awaitedAt(on),
    was: { at: was },
    now: { at: now },
  }))
  const awaited: Awaited[] = places.flatMap(({ at, was, now }) =>
    newlyAwaiting(catalog, was, now).map(({ workroom, annotation }) => ({ workroom, annotation, ...at })),
  )
  const ended = places.flatMap(({ at, was, now }) =>
    awaitingEnded(catalog, was, now).map(e => ({ ...at, id: e.before.id })),
  )
  return {
    ok: true,
    result: done.results.at(-1),
    results: done.results,
    pages: rowChanges(changes.pages),
    folders: rowChanges(changes.folders),
    created: createdOn(tables, changes),
    books: [...new Set([...changed.map(b => b.id), ...unbuilt, ...removed, ...trashingBooks, ...restoring])],
    trashing: [...trashingBooks, ...trashingPages],
    ...(done.library ? { library: done.library } : {}),
    ...(done.actionRows ? { actionRows: done.actionRows } : {}),
    ...(done.followOnly ? { followOnly: done.followOnly } : {}),
    ...(done.settings ? { settings: done.settings } : {}),
    ...(done.annotations ? { annotations: done.annotations } : {}),
    ...(done.recordAnnotations ? { recordAnnotations: done.recordAnnotations } : {}),
    ...(done.bookAnnotations ? { bookAnnotations: done.bookAnnotations } : {}),
    ...(awaited.length > 0 ? { awaited } : {}),
    ...(ended.length > 0 ? { awaitingEnded: ended } : {}),
    ...(done.records ? { records: done.records.map(c => withKeys(catalog, c)) } : {}),
    ...(done.counters ? { counters: done.counters } : {}),
    ...(notice ? { notice } : {}),
    ...(done.aiEditTickets
      ? { aiEditTickets: done.aiEditTickets.map(t => ({ ...t.change, subject: t.subject })) }
      : {}),
    ...(done.payloads ? { payloads: done.payloads } : {}),
    ...(done.refreshRequest ? { refreshRequest: done.refreshRequest } : {}),
    ...(done.hostMessages ? { hostMessages: done.hostMessages } : {}),
  }
}

// 読んだ版の断り（Input の versions）
type VersionRefusal = { ok: false; reason: "page-changed" | "version-needed"; detail: string }

// 付いている所 on の、常駐に返す形
function awaitedAt(on: AnnotatedOn): AwaitedAt {
  if ("page" in on) return { page: on.page }
  if ("book" in on) return { page: "", book: on.book }
  return { page: "", record: { subject: on.subject, id: on.record } }
}

const isVersionRefusal = (r: { reason: string }): r is VersionRefusal =>
  r.reason === "page-changed" || r.reason === "version-needed"

// アクション one が自分で変えた、バルクの前の表 was に在るページのうち、AI が添えた版 versions で断る物の断り（無ければ undefined）。
// before と after はそのアクションの前と後の状態
function versionRefusal(
  catalog: CoreCatalog,
  was: Library,
  before: World,
  after: World,
  one: Extract<PerformedIn, { ok: true }>,
  versions: Input["versions"],
): VersionRefusal | undefined {
  for (const [id, row] of Object.entries((one.actionChanges ?? one.changes)?.pages ?? {})) {
    if (!(id in was.pages)) continue
    const given = versions?.[id]
    const old = pageIn(before.pages, id)
    const next = pageIn(after.pages, id)
    const binderBackground = isBinderBackgroundIn(was, id)
    // 背景の形を変えたなら、AI が読み直すのは read_background
    const reader = binderBackground || backgroundChanged(catalog, old, next) ? "read_background" : "read_page"
    if (given) {
      if (given.read === given.now) continue
      return {
        ok: false,
        reason: "page-changed",
        detail: `the ${binderBackground ? "background" : "page"} ${idInText(id)} changed after you read it (you read version ${given.read}; it is now version ${given.now}), so nothing was changed: read it again with ${reader} and do it on what it is now, with that version in versions`,
      }
    }
    if (row === REMOVED) continue
    if (textChanged(catalog, old, next))
      return {
        ok: false,
        reason: "version-needed",
        detail: binderBackground
          ? `this changes the text of the background ${idInText(id)}, so nothing was changed: give in versions the version of the background you read (read_background answers it), and it is done only when nobody changed it after you read it`
          : `this changes the text of the page ${idInText(id)}, so nothing was changed: give in versions the version of the page you read (read_page answers it), and it is done only when nobody changed the page after you read it`,
      }
    // ページの背景の形の文字を変えるときも版が要る（利用者が書いた字を黙って上書きしない）
    if (backgroundTextChanged(catalog, old, next))
      return {
        ok: false,
        reason: "version-needed",
        detail: `this changes the text of the background of the page ${idInText(id)}, so nothing was changed: give in versions the version of the page you read (read_background answers it), and it is done only when nobody changed the page after you read it`,
      }
  }
  return undefined
}

// ページの背景（背景を持つタイプの slide）が was から now に変わったか（背景を持たないタイプのページは変わらないとみなす）
function backgroundChanged(catalog: CoreCatalog, was: ItemPage | undefined, now: ItemPage | undefined): boolean {
  const type = catalog.pageTypes.get((now ?? was)?.type ?? "")
  return type !== undefined && slideIsBackground(type) && slideChanged(was, now)
}

// ページの背景の形が持つ名前（base の pageBackgroundTextsOf）が was から now に変わったか
function backgroundTextChanged(catalog: CoreCatalog, was: ItemPage | undefined, now: ItemPage | undefined): boolean {
  const a = pageBackgroundTextsOf(catalog, was)
  const b = pageBackgroundTextsOf(catalog, now)
  return a.length !== b.length || a.some((t, i) => t !== b[i])
}

// ページの形だけの並び（slide）が was から now に変わったか
const slideChanged = (was: ItemPage | undefined, now: ItemPage | undefined): boolean =>
  JSON.stringify(was?.slide ?? []) !== JSON.stringify(now?.slide ?? [])

// ページの文字が was から now に変わったか（中身を持っていない・探せないタイプで文字が分からなければ、変わったとみなす）
function textChanged(catalog: CoreCatalog, was: ItemPage | undefined, now: ItemPage | undefined): boolean {
  if (!was || !now) return true
  const a = pageTextOf(catalog, was)
  const b = pageTextOf(catalog, now)
  if (a === "unknown" || b === "unknown") return true
  return a.length !== b.length || a.some((t, i) => t !== b[i])
}

// アクション 1 つが、利用者が直している物 watched（ブックの中の物・ブックの外のバインダ・ページの中の物とそのページのアノテーション。ページはブックの中でも外でも）を変えたか消した所（before と after はそのアクションの前と後の状態、changedAnnotations はそのアクションが変えたアノテーション）
function touchedIn(
  before: World,
  after: World,
  changedAnnotations: Annotations | undefined,
  watched: Input["watched"],
): readonly unknown[] {
  if (!watched || Object.keys(watched).length === 0) return []
  return Object.entries(watched).flatMap(([id, list]) => {
    // ブックの中の物（バインダ・ブックそのもの）
    const was = bookOf(before, id)
    if (was) return changedIn(was, bookOf(after, id), list)
    // ブックの外のバインダの中の物（バインダそのもの）
    const binder = outsideBinderIn(before, id)
    if (binder) return changedIn(binder, outsideBinderIn(after, id), list)
    // ページの中の物と、そのページのアノテーション（ブックの中のページなら、そのページを持っているブックだけを組む）
    const holder = bookIdOf(before.folders, id)
    const held = holder ? bookOf(before, holder) : undefined
    const at = held ? pageById({ [held.id]: held }, id) : undefined
    const page = holder === undefined ? pageIn(before.pages, id) : at?.page
    if (!page) return []
    const book = at ? bookOf(after, at.book.id) : undefined
    const pageNow = at ? book && foundPage(findPage(book, id)) : pageIn(after.pages, id)
    const annotationsNow =
      changedAnnotations && id in changedAnnotations ? changedAnnotations[id] : before.annotations[id]
    return changedIn(
      { page, annotations: before.annotations[id] },
      { page: pageNow, annotations: annotationsNow },
      list,
    )
  })
}

// アクションで変わったページの、前 from（無かったページは undefined）と後 to と、知らせに書く場所 at。
// ブックの中のページは、前のブック before と変わったブック changed から、ブックの外のページは、前の表 was と後の表 now から見る（変わらなかったページと隠しページは入れない）
function changedPages(
  before: Readonly<Record<string, Book>>,
  changed: readonly Book[],
  was: Library,
  now: Library,
): { from: ItemPage | undefined; to: ItemPage; at: string }[] {
  const inBooks = changed.flatMap(b => {
    const old = before[b.id]
    return pagesOf(b).flatMap(to => {
      const from = old ? foundPage(findPage(old, to.id)) : undefined
      return from === to ? [] : [{ from, to, at: `page ${idInText(to.id)} of book ${idInText(b.id)}` }]
    })
  })
  const outside = Object.keys(now.pages).flatMap(id => {
    const to = now.pages[id]
    if (to === was.pages[id] || to?.kind !== "page" || bookIdOf(now.folders, id) !== undefined) return []
    return [{ from: pageIn(was.pages, id), to, at: `page ${idInText(id)}` }]
  })
  return [...inBooks, ...outside].filter(({ to }) => !to.hidden)
}

// 中身をずらした可変ページ（ページの shift が変わった）があれば、AI への知らせ（位置が変わったので読み直す）
function shiftNotice(pages: ReturnType<typeof changedPages>): string | null {
  const NO_SHIFT = { x: 0, y: 0 }
  const moved = pages.flatMap(({ from, to, at }) => {
    const a = from?.shift ?? NO_SHIFT
    const b = to.shift ?? NO_SHIFT
    const dx = b.x - a.x
    const dy = b.y - a.y
    return dx || dy ? [`${at} by ${dx} paper(s) right and ${dy} down`] : []
  })
  return moved.length
    ? `The contents of a variable page were shifted by whole papers, so every position there changed (${moved.join("; ")}); read_page before using positions.`
    : null
}

// 変えたページで、新しく文字が全部は出なくなった物（前は切れていなかった物か、切れた所が増えた物）。直すアクションも添える（read_page の truncated と同じ形）。
// 読めないページ（知らないタイプなど）は測らない（知らせを作れなくても、アクションは失敗させない）
function truncatedNotice(catalog: CoreCatalog, pages: ReturnType<typeof changedPages>): string | null {
  const truncatedIn = (page: ItemPage | undefined): readonly AiTruncated[] => {
    const read = page && readablePage(catalog, page, true)
    if (!read) return []
    const truncated = aiTruncatedOfPage(catalog, read as ItemPage)
    return truncated === NO_AI_TRUNCATED ? [] : truncated
  }
  const lines = pages.flatMap(({ from, to, at }) => {
    const old = new Map(truncatedIn(from).map(t => [t.id, t.parts]))
    const fresh = truncatedIn(to).filter(t => t.parts.some(p => !(old.get(t.id) ?? []).includes(p)))
    return fresh.length > 0 ? [`${at}: ${JSON.stringify(fresh)}`] : []
  })
  return lines.length
    ? `Some text is no longer shown whole (… or left out), with the actions that show it all (fixes): ${lines.join("; ")}.`
    : null
}

// 前に測ったページの、重なった物と語の途中で折り返した所（台帳ごと、ページの id ごとに、測ったページの JSON と答え）。知らせは変える前と後の両方を測るので、
// 続けて同じページを変えるとき、前の後をこの次の前に使う。2 つは同じページのオブジェクトから測り、線の道筋の計算を 1 回で済ませる（base の drawnOf が覚える）。
// 覚えるのは台帳ごとに LOOKS_KEPT ページまで
const LOOKS_KEPT = 16
interface KeptLook {
  json: string
  overlaps: readonly AiOverlap[]
  brokenWords: readonly AiBrokenWord[]
}
const keptLooksOf = new WeakMap<CoreCatalog, Map<string, KeptLook>>()
const NO_LOOK: KeptLook = { json: "", overlaps: [], brokenWords: [] }

// ページ page の重なった物と語の途中で折り返した所（読めないページと、プレゼンテーションが答えないページは無し）
function lookIn(catalog: CoreCatalog, page: ItemPage | undefined): KeptLook {
  const read = page && readablePage(catalog, page, true)
  if (!read) return NO_LOOK
  const json = JSON.stringify(read)
  const keptLooks = keptLooksOf.get(catalog) ?? new Map<string, KeptLook>()
  keptLooksOf.set(catalog, keptLooks)
  const kept = keptLooks.get(page.id)
  if (kept?.json === json) return kept
  const overlaps = aiOverlapsOfPage(catalog, read as ItemPage)
  const brokenWords = aiBrokenWordsOfPage(catalog, read as ItemPage)
  const look = {
    json,
    overlaps: overlaps === NO_AI_OVERLAPS ? [] : overlaps,
    brokenWords: brokenWords === NO_AI_BROKEN_WORDS ? [] : brokenWords,
  }
  keptLooks.delete(page.id)
  keptLooks.set(page.id, look)
  if (keptLooks.size > LOOKS_KEPT) keptLooks.delete(keptLooks.keys().next().value as string)
  return look
}

// 語の途中の折り目 1 つ（物とその中の所と、折った前後の字）
const brokenWordKey = (b: AiBrokenWord): string => JSON.stringify([b.id, b.part, b.before, b.after])

// 変えたページで、新しく描いた結果に出た物（前の look の答えに無かった物。key で比べ、read_page の同じ項目と同じ形）を、ページごとに並べた行（無ければ空）
function freshLooks<T>(
  catalog: CoreCatalog,
  pages: ReturnType<typeof changedPages>,
  of: (look: KeptLook) => readonly T[],
  key: (t: T) => string,
): string {
  return pages
    .flatMap(({ from, to, at }) => {
      const old = new Set(of(lookIn(catalog, from)).map(key))
      const fresh = of(lookIn(catalog, to)).filter(t => !old.has(key(t)))
      return fresh.length > 0 ? [`${at}: ${JSON.stringify(fresh)}`] : []
    })
    .join("; ")
}

// 変えたページで、新しく語の途中で折り返した所（前には無かった物。read_page の brokenWords と同じ形）
function brokenWordsNotice(catalog: CoreCatalog, pages: ReturnType<typeof changedPages>): string | null {
  const lines = freshLooks(catalog, pages, l => l.brokenWords, brokenWordKey)
  return lines ? `Some text now wraps in the middle of a word (as read_page answers brokenWords): ${lines}.` : null
}

// 重なりの組（種類、物とその中の所、かぶる物とその中の所）
const overlapKey = (o: AiOverlap): string => JSON.stringify([o.kind, o.id, o.part ?? "", o.over, o.overPart ?? ""])

// 変えたページで、新しく重なった物（前には無かった組。read_page の overlaps と同じ形）
function overlapsNotice(catalog: CoreCatalog, pages: ReturnType<typeof changedPages>): string | null {
  const lines = freshLooks(catalog, pages, l => l.overlaps, overlapKey)
  return lines ? `Some things now overlap (as read_page answers overlaps): ${lines}.` : null
}

// フォローステップが応じて変えたレコードがあれば、AI への知らせ（アクションのほかに変わった物）
function followedNotice(followed: readonly { subject: string; id: string }[]): string | null {
  return followed.length
    ? `Follow steps changed these records along with it: ${followed.map(f => `${f.subject} ${idInText(f.id)}`).join(", ")}.`
    : null
}

// 変わった行 changes（ページとフォルダ）を持つブックの id（行がブックそのものなら、そのブック）。置き場所は、行った後の書庫 after で見る
function booksHolding(after: Library, changes: TableChanges | undefined): string[] {
  const ids = [...Object.keys(changes?.folders ?? {}), ...Object.keys(changes?.pages ?? {})]
  return ids.flatMap(id => {
    const book = after.folders[id]?.folderRole === "book" ? id : bookIdOf(after.folders, id)
    return book === undefined ? [] : [book]
  })
}
