// フォローステップを当てる所（core/def/follow-step.ts）。アクションが変えたブック・ページとレコードに、台帳の並び（依る順）でフォローステップを応じさせ、
// 応じた変わりを、アクションの変わりに重ねる（同じ種類と id は、あとの物）。バックヤードの中に行う事と常駐メッセージは、応じた順に集める
import type { ActionContext, ActionDef, LibraryAIEditTicketChange, RecordRead } from "../def/action"
import type {
  BackyardFollow,
  FollowContext,
  FollowedAwaitingEnded,
  FollowedChange,
  FollowedEntryChange,
  FollowedSentAnnotation,
  FollowOut,
  OwnedHostMessage,
} from "../def/follow-step"
import { recordSettles } from "../perform-checks"
import { overlaid, type RecordSource, readsFrom, SOURCE } from "../record-source"
import { NO_RECORD, RECORDS_MAX, REMOVED, type RecordChange } from "../records"
import { sameData } from "../same"
import { entryWatched } from "./follow-entries"
import { brokenRecord } from "./permission"

// 応じた結果: アクションの変わりと応じた変わりを合わせた並び（アクションの物が先）と、そのうち応じた変わりの種類と id と、
// バックヤードの中に行う事 backyard と、送る常駐メッセージ hostMessages（どちらも応じた順）
export type Followed =
  | {
      ok: true
      records: readonly RecordChange[]
      followed: readonly { subject: string; id: string }[]
      backyard: readonly BackyardFollow[]
      hostMessages: readonly OwnedHostMessage[]
      aiEditTickets: readonly LibraryAIEditTicketChange[]
    }
  | { ok: false; reason: "refused"; detail: string }
  | { ok: false; reason: "denied"; permission: string }

const keyOf = (subject: string, id: string) => `${subject}\n${id}`

// アクション action が変えたレコード changes（source はアクションの前の読み口）と、ブック・ページの変わり entries に、フォローステップを応じさせる。
// ブック・ページを見るステップが先に応じ、次に送ったアノテーション sent を見るステップ、待たなくなったアノテーション ended を見るステップが応じ、レコードを見るステップは、アクションと、それまでに応じた変わりのレコードに応じる。
// 応じる側は、アクションのあとと、それまでに応じた変わりのあとの値を読む。応じた変わりは、きっかけのアクションの認可ステップのうち followed を持つ物だけで確かめる
export function followChanges(
  ctx: ActionContext,
  action: ActionDef,
  source: RecordSource,
  changes: readonly RecordChange[],
  entries: readonly FollowedEntryChange[] = [],
  sent: readonly FollowedSentAnnotation[] = [],
  ended: readonly FollowedAwaitingEnded[] = [],
): Followed {
  const { followSteps: steps, entryFollowSteps, sentFollowSteps, endedFollowSteps } = ctx.catalog
  const watchedEntries = entryFollowSteps.map(({ step }) => entries.filter(e => entryWatched(step.watches, e)))
  const sentWatched =
    (sentFollowSteps.length > 0 && sent.length > 0) || (endedFollowSteps.length > 0 && ended.length > 0)
  if ((steps.length === 0 || changes.length === 0) && watchedEntries.every(w => w.length === 0) && !sentWatched)
    return { ok: true, records: changes, followed: [], backyard: [], hostMessages: [], aiEditTickets: [] }
  // 種類と id → いちばん新しい変わり（並びは初めて変わった順）
  const latest = new Map<string, RecordChange>(changes.map(c => [keyOf(c.subject, c.id), c]))
  const followed = new Set<string>()
  const backyard: BackyardFollow[] = []
  const hostMessages: OwnedHostMessage[] = []
  const aiEditTickets: LibraryAIEditTicketChange[] = []
  const written = () => {
    const out: Record<string, Record<string, unknown>> = {}
    for (const c of latest.values()) out[c.subject] = { ...(out[c.subject] ?? {}), [c.id]: c.record }
    return out
  }
  const contextOf = (reads: readonly RecordRead[]): { now: RecordSource; fctx: FollowContext } => {
    const now = overlaid(ctx.catalog, source, written())
    const read = readsFrom(ctx.catalog, now, reads)
    return {
      now,
      fctx: {
        catalog: ctx.catalog,
        ...(ctx.catalogValue ? { catalogValue: ctx.catalogValue } : {}),
        lang: ctx.lang,
        naming: ctx.naming,
        now: ctx.now,
        today: ctx.today,
        newId: ctx.newId,
        records: read.records,
        keys: read.keys,
        record: read.record,
      },
    }
  }
  // ステップ step（プラグイン plugin の。on は何に応じたか）が返した done を、応じた変わりに重ねる。断るなら、その答え
  const take = (
    plugin: string,
    step: { writes: readonly string[]; backyards?: readonly string[] },
    on: string,
    now: RecordSource,
    done: FollowOut,
    count: { returned: number },
  ): Exclude<Followed, { ok: true }> | null => {
    const refused = (why: string) => ({
      ok: false as const,
      reason: "refused" as const,
      detail: `the follow step of ${plugin} (on ${on}) ${why}`,
    })
    const out = done.records ?? []
    for (const b of done.backyard ?? []) {
      if (!(step.backyards ?? []).includes(b.backyard))
        return refused(`writes in the backyard ${b.backyard}, which it does not write in`)
      if ((b.does === "retitle" && b.title === "") || (b.does === "make" && b.book.title === ""))
        return refused(`names a book in the backyard ${b.backyard} with an empty name`)
      if (b.does === "make" && b.book.lineup.length === 0)
        return refused(`makes an empty book in the backyard ${b.backyard}`)
      backyard.push(b)
    }
    // 出どころは土台が付ける（プラグインが返した物に plugin があっても使わない）
    hostMessages.push(
      ...(done.hostMessages ?? []).map(m => ({
        workroom: m.workroom,
        text: m.text,
        ...(m.briefing ? { briefing: m.briefing } : {}),
        ...(m.request ? { request: m.request } : {}),
        ...(m.ifReplaced ? { ifReplaced: m.ifReplaced } : {}),
        plugin,
      })),
    )
    for (const t of done.aiEditTickets ?? [])
      if (!step.writes.includes(t.subject))
        return refused(`returns an AI edit ticket of ${t.subject}, which it does not write`)
    aiEditTickets.push(...(done.aiEditTickets ?? []))
    count.returned += out.length
    if (count.returned > RECORDS_MAX) return refused(`changes more than ${RECORDS_MAX} records`)
    const seen = new Set<string>()
    for (const o of out) {
      const key = keyOf(o.subject, o.id)
      if (!step.writes.includes(o.subject)) return refused(`changes ${o.subject}, which it does not write`)
      if (seen.has(key)) return refused(`changes ${o.subject} ${o.id} twice`)
      seen.add(key)
      const had = now.byId(o.subject, o.id)
      // 今と同じ値なら変えない（応じる側は値を作り直して返すので、値で比べる）
      if (o.record === REMOVED ? had === undefined : sameData(o.record, had)) continue
      const was = had ?? NO_RECORD
      // 作るレコードは、変更の id と record の id が同じ
      if (was === NO_RECORD && (o.record as { id?: unknown }).id !== o.id)
        return refused(`makes ${o.subject} ${o.id} with another id in the record`)
      // 番号を振る種類は、作れない（番号はアクションが振る。直す・消すはできる）
      if (was === NO_RECORD && ctx.catalog.subjects.get(o.subject)?.numbered)
        return refused(`makes ${o.subject} ${o.id}, a numbered kind, which only an action makes`)
      if (!recordSettles(ctx.catalog, o.subject, was, o.record))
        return refused(`gives ${o.subject} ${o.id} that does not fit the kind`)
      // 認可ステップの守らせることは、アクションの前の値から見る（応じる前の変わりを、アクションが変えていても）。指す先は、応じる前の状態で引く
      const kept = brokenRecord(
        { ...ctx, [SOURCE]: now } as ActionContext,
        action,
        o.subject,
        source.byId(o.subject, o.id) ?? NO_RECORD,
        o.record,
        "follow",
      )
      if (kept === "unreadable") return refused(`changes ${o.subject} ${o.id}, which refers to what cannot be read`)
      if (kept) return { ok: false, reason: "denied", permission: kept }
      latest.set(key, { subject: o.subject, id: o.id, record: o.record })
      followed.add(key)
    }
    return null
  }
  // RECORDS_MAX は、応じる側 1 つごとに、このアクションの中で返した数を合わせて数える
  for (const [i, { plugin, step }] of entryFollowSteps.entries()) {
    const count = { returned: 0 }
    for (const change of watchedEntries[i] ?? []) {
      const { now, fctx } = contextOf(step.reads?.(change, ctx.catalog) ?? [])
      const no = take(plugin, step, `${change.entry} ${change.id}`, now, step.follow(change, fctx), count)
      if (no) return no
    }
  }
  for (const { plugin, step } of sentFollowSteps) {
    const count = { returned: 0 }
    for (const change of sent) {
      const { now, fctx } = contextOf(step.reads?.(change, ctx.catalog) ?? [])
      const no = take(plugin, step, `annotation ${change.annotation.id}`, now, step.follow(change, fctx), count)
      if (no) return no
    }
  }
  for (const { plugin, step } of endedFollowSteps) {
    const count = { returned: 0 }
    for (const change of ended) {
      const { now, fctx } = contextOf(step.reads?.(change, ctx.catalog) ?? [])
      const no = take(plugin, step, `annotation ${change.before.id}`, now, step.follow(change, fctx), count)
      if (no) return no
    }
  }
  for (const { plugin, step, watched: kinds } of steps) {
    const watched = [...latest.values()].filter(c => kinds.includes(c.subject))
    const count = { returned: 0 }
    for (const c of watched) {
      const change = {
        subject: c.subject,
        id: c.id,
        before: source.byId(c.subject, c.id) ?? NO_RECORD,
        after: c.record,
      } as FollowedChange
      const { now, fctx } = contextOf(step.reads?.(change, ctx.catalog) ?? [])
      const no = take(plugin, step, c.subject, now, step.follow(change, fctx), count)
      if (no) return no
    }
  }
  // 応じた変わりのうち、アクションの前と同じ値に戻った物は、変わりから外す（作って消した物も。アクションの変わりはアクションのとおりに残す）
  const records = [...latest.values()].filter(c => {
    if (!followed.has(keyOf(c.subject, c.id))) return true
    const had = source.byId(c.subject, c.id)
    return c.record === REMOVED ? had !== undefined : !sameData(c.record, had)
  })
  return {
    ok: true,
    records,
    followed: records.filter(c => followed.has(keyOf(c.subject, c.id))).map(c => ({ subject: c.subject, id: c.id })),
    backyard,
    hostMessages,
    aiEditTickets,
  }
}
