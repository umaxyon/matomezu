// アクションを行った結果に、フォローステップが応じた変わりを足す（変えたレコード・ブックとページの変わり・送ったアノテーション・待たなくなったアノテーションに応じる。バックヤードの中に行う事も）

import type { Actor } from "./actor"
import type { Annotation, Annotations } from "./annotation"
import type { BookAnnotationsOf } from "./book-annotation"
import type { CoreCatalog } from "./core-catalog"
import type { ActionContext, ActionDef, AIEditTicketChange, LibraryAIEditTicketChange, OtherRecord } from "./def/action"
import type {
  AnnotatedOn,
  FollowedAwaitingEnded,
  FollowedEntryChange,
  FollowedSentAnnotation,
  OwnedHostMessage,
} from "./def/follow-step"
import { placeOf } from "./entries"
import type { TableChanges } from "./folders"
import { withChanges } from "./folders-changes"
import { shownBetween } from "./hidden-library"
import {
  awaitingEnded,
  backyardRemovals,
  bornHiddenIn,
  entryChangesOf,
  followChanges,
  followedInBackyard,
  sentAnnotations,
} from "./mediator"
import { hidingDeclined } from "./perform-checks"
import { brokenIn } from "./perform-library"
import type { PerformedIn, World } from "./perform-world"
import { otherChanges } from "./record-changes"
import { type RecordSource, sourceOf } from "./record-source"
import { REMOVED, type RecordChange } from "./records"

// アノテーションの変わった結果 done の、変わった所ごとの付いている所 on と、行う前の並び was と後の並び now（状態 world は行う前）。ページ・レコード・ブックの物を同じ形にする
type AnnotationsDone = Pick<Extract<PerformedIn, { ok: true }>, "annotations" | "recordAnnotations" | "bookAnnotations">
export function changedPlaces(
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

// アクター by が行った結果 done のうち、送り先を持つアノテーション（ページ・レコード・ブックの物）を足した・送り直した・送り先を変えた物（状態 world は行う前）。
// keepsRecipient にかける物と、送ったアノテーションを見るフォローステップに渡す物は、これで同じ物にする
export function sentIn(catalog: CoreCatalog, world: World, done: AnnotationsDone, by: Actor): FollowedSentAnnotation[] {
  return changedPlaces(world, done).flatMap(({ on, was, now }) =>
    sentAnnotations(catalog, { at: was }, { at: now }).map(s => ({
      by,
      workroom: s.workroom,
      annotation: s.annotation,
      on,
    })),
  )
}

// アクター by が行った結果 done のうち、送り先の AI の応えを待っていたアノテーション（ページ・レコード・ブックの物）を、読んだ・消した・送り先を変えた物（状態 world は行う前）。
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

// アノテーションが対象のアクション id の結果 out に、送ったアノテーションと待たなくなったアノテーションにフォローステップを応じさせた変わりを足す（応じる物が無ければ out のまま）
export function withSentFollowed(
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
export const ticketsAfter = (
  own: readonly (AIEditTicketChange | LibraryAIEditTicketChange)[] | undefined,
  followed: readonly LibraryAIEditTicketChange[],
) => {
  const all = [...(own ?? []), ...followed]
  return all.length > 0 ? { aiEditTickets: all } : {}
}

// アクション action が変えたレコード changes とブック・ページの変わり entries と送ったアノテーション sent と待たなくなったアノテーション ended にフォローステップを当て、バックヤードの中に行う事を状態 world（アクションが変えた書庫を当てた後）に当てる。
// レコードが対象のアクションと書庫が対象のアクションで同じ決まりを使う
export function withFollowed(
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
  const bookNotes = world.bookAnnotations ?? NO_BOOK_NOTES
  const yard = followedInBackyard(world, world.annotations, followed.backyard, bookNotes)
  // 消えたレコードのバックヤードのブックを core が消す事は、フォローステップが行った後に当てる。編集ロックでは、アクションが自分で変えた物と同じに扱う
  // （利用者でも断る followedRows に入れない）
  const purges = backyardRemovals(ctx.catalog, source, world, followed.records)
  const purged =
    yard.ok && purges.length > 0
      ? followedInBackyard(
          yard.changes ? withChanges(world, yard.changes) : world,
          { ...world.annotations, ...yard.annotations },
          purges,
          id => yard.bookAnnotations[id] ?? bookNotes(id),
        )
      : undefined
  const needs = [...(yard.ok ? [] : yard.needs), ...(purged && !purged.ok ? purged.needs : [])]
  if (!yard.ok || (purged && !purged.ok)) return { ok: false, reason: "needs-rows", books: [...new Set(needs)] }
  // フォローステップは、隠しページかを変えない（隠しページを作るのも。make で置くブックのページも）
  const hiding = yard.changes && hidingDeclined(world.pages, withChanges(world, yard.changes).pages, NO_HIDING)
  if (hiding) return { ok: false, reason: "refused", detail: `a follow step: ${hiding}` }
  // 認可ステップは、core が消す物も、フォローステップが変えた物と同じに確かめる（followed を名乗った認可ステップが止められる）
  const checked = purged?.changes ? joined(yard.changes, purged.changes) : yard.changes
  if (action && checked) {
    const kept = brokenIn(ctx, action, world, withChanges(world, checked), "follow")
    if (kept) return { ok: false, reason: "denied", ...kept }
  }
  // 隠しページで生まれるタイプの、フォローステップが作ったページは、確かめの後に土台が隠しページにして入れる
  const tables = yard.changes && bornHiddenIn(ctx.catalog, world.pages, yard.changes)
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
  const all = purged?.changes ? joined(tables, purged.changes) : tables
  return {
    ok: true,
    records: followed.records,
    followed: followed.followed,
    hostMessages: followed.hostMessages,
    ...(all ? { changes: all } : {}),
    aiEditTickets: followed.aiEditTickets,
    annotations: { ...yard.annotations, ...purged?.annotations },
    bookAnnotations: { ...yard.bookAnnotations, ...purged?.bookAnnotations },
    followedRows,
  }
}

// 書庫の変わり first に、その後に当てた変わり then を重ねた物
const joined = (first: TableChanges | undefined, then: TableChanges): TableChanges => ({
  pages: { ...first?.pages, ...then.pages },
  folders: { ...first?.folders, ...then.folders },
})

// フォローステップが名指す隠しページ（無い。フォローステップは隠しページかを変えない）
const NO_HIDING: ReadonlySet<string> = new Set()

// ブックのアノテーションの読み口を持たない状態の読み口（どのブックにも無い）
const NO_BOOK_NOTES: BookAnnotationsOf = () => []

// 書庫を変えないときの、ページとフォルダの変わり
const NO_TABLE_CHANGES: TableChanges = { pages: {}, folders: {} }

// フォローステップが応じた結果 f の、PerformedIn に入れる物（空の物は入れない）
export const followedOut = (f: FollowedIn) => ({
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
export function withOthersFollowed(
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
