// 認可ステップ（core/def/permission.ts）を当てる所: 行う前に問う（止めるか）と、行った後に確かめる（守らせること keeps）。
// 断った訳を AI に見せる所も、ここを通す
import { lineupWithoutHiddenOf } from "../book"
import { changesOf, type LibraryPageRows } from "../changes"
import type { CoreCatalog } from "../core-catalog"
import type { ActionContext, ActionDef } from "../def/action"
import type {
  BackyardEntries,
  PagePermissionCheck,
  PermissionDef,
  PermissionInput,
  PermissionQuery,
  PlaceChange,
  PlacePermissionCheck,
  RecipientCheck,
} from "../def/permission"
import type { SubjectDef } from "../def/subject"
import type { Step } from "../inspect"
import { afterSourceIn, readerOf, sourceIn } from "../record-source"
import { referredRecordsOf } from "../refs"
import type { Book } from "../schema/book"

// 認可ステップ p に渡す物: 機能台帳と、文脈 ctx の読み口から p が宣言した種類だけを読む読み口
const inputFor = (catalog: CoreCatalog, ctx: object, p: PermissionDef): PermissionInput => {
  const subjects = p.readsSubjects?.(catalog) ?? []
  return {
    catalog,
    read: readerOf(catalog, sourceIn(ctx), subjects),
    readAfter: readerOf(catalog, afterSourceIn(ctx), subjects),
  }
}

// ページの変化（PagePermissionCheck の、アクションとアクターを除いた物）
export type PageCheck = Omit<PagePermissionCheck, "kind" | "action" | "actor">

// 認可ステップ: 表の並びで、止めるなら false（許すことはしないので、ほかは null）
export function permissionSteps(catalog: CoreCatalog, q: PermissionQuery, ctx: object): Step<boolean>[] {
  return [...catalog.permissions.values()].map(p => ({
    from: { source: "permission", id: p.id },
    value: p.denies(q, inputFor(catalog, ctx, p)) ? false : null,
  }))
}

// 認可ステップ permission が断ったときの、AI への説明（ステップが書いていなければ undefined）
export const refusalOf = (catalog: CoreCatalog, permission: string): string | undefined =>
  catalog.permissions.get(permission)?.aiDescription

// フォローステップが応じた変わりを確かめる文脈: 認可ステップを、followed を持つ物だけにした ctx
export const followedOnly = (ctx: ActionContext): ActionContext => ({
  ...ctx,
  catalog: { ...ctx.catalog, permissions: new Map([...ctx.catalog.permissions].filter(([, p]) => p.followed)) },
})

// アクションの結果が、認可ステップの守らせること（keeps）を守っているか。守っていなければ、守らせたステップの id
// backyardEntry は、前と後のブックのバックヤードの印と workKey。認可ステップには、隠しページを除いたブック（lineupWithoutHiddenOf）を見せる
export function broken(
  ctx: ActionContext,
  action: ActionDef,
  wholeBefore: Book | undefined,
  wholeAfter: Book | undefined,
  backyardEntry: BackyardEntries,
  place: PlaceChange = "same",
  rows?: LibraryPageRows,
): string | null {
  const before = wholeBefore && lineupWithoutHiddenOf(wholeBefore)
  const after = wholeAfter && lineupWithoutHiddenOf(wholeAfter)
  const changes = changesOf(before, after, { place, ...(rows ? { rows } : {}) })
  for (const p of ctx.catalog.permissions.values())
    if (
      p.keeps &&
      !p.keeps(
        { kind: "folder", action, before, after, changes, backyardEntry, actor: ctx.actor },
        inputFor(ctx.catalog, ctx, p),
      )
    )
      return p.id
  return null
}

// ページの変化 page（PagePermissionCheck の、アクションとアクターを除いた物）が、認可ステップの守らせること（keeps）を守っているか。守っていなければ、守らせたステップの id
export function brokenPage(ctx: ActionContext, action: ActionDef, page: PageCheck): string | null {
  for (const p of ctx.catalog.permissions.values())
    if (p.keeps && !p.keeps({ kind: "page", action, ...page, actor: ctx.actor }, inputFor(ctx.catalog, ctx, p)))
      return p.id
  return null
}

// レコードが対象のアクションの結果が、認可ステップの守らせること（keeps）を守っているか。前後のレコードが指すほかのレコードを、読み口から引いて渡す。
// 守っていなければ、守らせたステップの id。引けなければ "unreadable"。by が "follow" なら、フォローステップが応じた変わりで、followed を持つステップだけをかける
export function brokenRecord(
  ctx: ActionContext,
  action: ActionDef,
  subject: string,
  before: unknown,
  after: unknown,
  by: "action" | "follow" = "action",
): string | "unreadable" | null {
  const reads = ctx.records ?? {}
  const source = sourceIn(ctx)
  const was = referredRecordsOf(ctx.catalog, subject, before, reads, source)
  const now = referredRecordsOf(ctx.catalog, subject, after, reads, source)
  if (was === "unreadable" || now === "unreadable") return "unreadable"
  const refs = [...was, ...now.filter(n => !was.some(w => w.subject === n.subject && w.id === n.id))]
  for (const p of ctx.catalog.permissions.values())
    if (
      p.keeps &&
      (by === "action" || p.followed) &&
      !p.keeps(
        {
          kind: "record",
          action,
          subject,
          def: ctx.catalog.subjects.get(subject) as SubjectDef,
          before,
          after,
          refs,
          actor: ctx.actor,
        },
        inputFor(ctx.catalog, ctx, p),
      )
    )
      return p.id
  return null
}

// 置き場所の確かめ c（PlacePermissionCheck の、アクションとアクターを除いた物）が、認可ステップの守らせること（keeps）を守っているか。守っていなければ、守らせたステップの id
export function brokenPlace(
  ctx: ActionContext,
  action: ActionDef,
  c: Omit<PlacePermissionCheck, "kind" | "action" | "actor">,
): string | null {
  for (const p of ctx.catalog.permissions.values())
    if (p.keeps && !p.keeps({ kind: "place", action, ...c, actor: ctx.actor }, inputFor(ctx.catalog, ctx, p)))
      return p.id
  return null
}

// keepsRecipient の確かめ c（RecipientCheck の、アクションとアクターを除いた物）が、keepsRecipient を書いた認可ステップの許しを守っているか。守っていなければ、守らせたステップの id
export function brokenRecipient(
  ctx: Pick<ActionContext, "catalog" | "actor">,
  action: ActionDef,
  c: Omit<RecipientCheck, "action" | "actor">,
): string | null {
  for (const p of ctx.catalog.permissions.values())
    if (p.keepsRecipient && !p.keepsRecipient({ action, ...c, actor: ctx.actor }, inputFor(ctx.catalog, ctx, p)))
      return p.id
  return null
}
