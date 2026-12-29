// 確かめた状態: 常駐が決めたページ・フォルダ・設定・アノテーション・レコード・参加者の様子など。画面は、この上に、まだ確かめられていない自分のアクションを
// 行い直したものを出す。常駐を読んだ物・知らせ・名乗りの答えを、届く順が入れ替わっても古い物で戻さずに当てる

import type { z } from "zod"
import { namesPageMetaRow, type PageRow, pageMetaRowOf } from "../core/folders"
import type { RecordAt } from "../core/held-records"
import type { UnreadableNotice } from "../core/library-settle"
import {
  type RecordAnnotationTable,
  recordAnnotationsList,
  restoreRecordAnnotationsChanges,
  withRecordAnnotations,
} from "../core/record-annotation"
import { recordKeyOf, recordOfKey, restoreCounters, withCounters } from "../core/records"
import type { Warning } from "../core/warnings"
import type { ParticipantLive } from "../store/state"
import type { DuringRead } from "./during-read"
import type { HoldAnswer } from "./hold"
import { createRecordRows } from "./record-rows"
import { type RecordedCalls, withCall, withoutCalls, withReadCalls } from "./recorded-calls"
import {
  type ChangedSchema,
  type DataSchema,
  ParticipantLiveFieldsSchema,
  type ParticipantLiveSchema,
  type RecordedCallSchema,
} from "./server-schemas"

// 参加者の様子のうち、空でない項目だけの物（どの項目も空なら undefined。participant-live の知らせの participant などの、様子でない物は落とす）
const liveOf = (v: z.output<typeof ParticipantLiveFieldsSchema>): ParticipantLive | undefined => {
  const kept = Object.fromEntries(
    Object.keys(ParticipantLiveFieldsSchema.shape).flatMap(k => {
      const value = v[k as keyof typeof v]
      return value ? [[k, value]] : []
    }),
  )
  return Object.keys(kept).length > 0 ? (kept as ParticipantLive) : undefined
}

// id → アノテーションの並びの all に、id の新しい並び list を当てた物（空の並びなら外す）
const withListOf = (all: Record<string, unknown>, id: string, list: unknown) => {
  const { [id]: _, ...rest } = all
  return Array.isArray(list) && list.length === 0 ? rest : { ...rest, [id]: list }
}

// 確かめた状態のページとフォルダ（id → 置き場所から読んだままの中身と版）
type Rows = Map<string, { row: unknown; version: number }>
// 届いた行 row（版 version）で、持っている行 have を置き換えるか: 版が新しいか、同じ版で、持っているのがページメタだけの行で、届いたのが中身を持つ行
// （中身を持つ物を名乗ったあとに、名乗る前に出たページメタだけの知らせが遅れて届いても、中身をページメタに戻さない）
const replaces = (have: { row: unknown; version: number } | undefined, row: unknown, version: number) =>
  !have || have.version < version || (have.version === version && namesPageMetaRow(have.row) && !namesPageMetaRow(row))

export interface ConfirmedStateDeps {
  during: DuringRead
  lighten: (subject: string, record: unknown) => unknown // 種類 subject のレコードから、後読みフィールドを抜いた行
  logLine: (text: string) => void
}

export type ConfirmedState = ReturnType<typeof createConfirmedState>

export function createConfirmedState({ during, lighten, logLine }: ConfirmedStateDeps) {
  const { changed, noticed } = during
  const confirmed: { pages: Rows; folders: Rows } = { pages: new Map(), folders: new Map() }
  // 中身を持つページの id（常駐が最後に決めた物。null なら、名乗りの答えをまだ受けていない: 届いた行をそのまま持つ。窓の id を添えて読んだ行は、常駐がもうページメタだけにしている）
  let heldPages: Set<string> | null = null
  // 名乗りを送ってから答えまでに、常駐が中身ごと知らせたページ（答えに無くても、ページメタに戻さない。知らせの方が答えより先に届くことがある。送っていなければ null）
  let heldWhileAsking: Set<string> | null = null
  // 置き場所から読んだページの行 row を、中身を持たないページならページメタだけの行にする
  const heldRowOf = (id: string, row: unknown): unknown =>
    heldPages === null || heldPages.has(id) || namesPageMetaRow(row) ? row : pageMetaRowOf(row as PageRow)
  let settings: unknown
  let unreadableBooks: readonly Warning[] | undefined // 常駐が読めないと決めたブック（読んだか知らされた物。行と組で store に渡す）
  let startMigrated: UnreadableNotice["migrated"] // 常駐が起動したときに版を移し替えたページの数（この窓が最初に読んだときだけ来る）
  let annotations: Record<string, unknown> = {} // ページの id → アノテーションの並び
  let recordAnnotations: RecordAnnotationTable = {} // 種類の id → レコードの id → アノテーションの並び
  let bookAnnotations: Record<string, unknown> = {} // ブック・ブックの外のバインダの id → アノテーションの並び
  // 対象の定義が足した種類のレコード（種類の id → id → レコード。中身を持たない物は、後読みフィールドを抜いた行）
  const recordRows = createRecordRows(lighten)
  let counters: unknown = {} // 番号を振る種類の、区切りごとの次の番号
  let participantCalls: Record<string, string> = {} // 参加者の id → 最後に呼ばれた時刻
  let participantReady: string[] = [] // 準備中でない参加者の id（増えるだけ）
  let participantLive: Record<string, ParticipantLive> = {} // 参加者の id → 様子（モデル・ブランチ・起こす知らせの通り道・コンテキストの量・会話を空にできるという名乗り。どれも無い参加者は持たない）
  let tendedRecords: readonly string[] = [] // どこかの窓が進めているレコードの id
  let recordedCalls: RecordedCalls = {} // 役 recorded-calls のレコードの id → 呼び出しの記録

  const applyRecordAnnotations = (changes: unknown) => {
    recordAnnotations = withRecordAnnotations(recordAnnotations, restoreRecordAnnotationsChanges(changes))
  }
  const applyBookAnnotations = (changes: Record<string, unknown> | undefined) => {
    for (const [id, list] of Object.entries(changes ?? {})) bookAnnotations = withListOf(bookAnnotations, id, list)
  }
  // 名乗ったステージエントリの中のページ held を、中身ごと確かめた状態に当て、持たなくなったページをページメタに戻す
  const holdPages = (held: NonNullable<HoldAnswer["pages"]>, current: boolean) => {
    heldPages = new Set([...held.map(p => p.id), ...(heldWhileAsking ?? [])])
    for (const p of held) {
      if (replaces(confirmed.pages.get(p.id), p.page, p.version))
        confirmed.pages.set(p.id, { row: p.page, version: p.version })
      changed(p.id)
    }
    // 答えを待つ間に窓が持つ物を変えた（URL の場所を当てはめたなど）なら、中身はページメタに戻さず、次の名乗りの答えで戻す
    // （戻すと、次の答えまで開いたステージが消える。戻さない間に常駐がページメタだけを知らせたページは、知らせで戻る）
    for (const [id, have] of confirmed.pages) {
      if (heldPages.has(id) || namesPageMetaRow(have.row)) continue
      if (current) confirmed.pages.set(id, { row: pageMetaRowOf(have.row as PageRow), version: have.version })
      else heldPages.add(id)
    }
  }
  // 残しておいたページとフォルダの行（形は store が確かめる）
  const libraryRows = () => ({
    pages: [...confirmed.pages.values()].map(e => e.row),
    folders: [...confirmed.folders.values()].map(e => e.row),
    ...(unreadableBooks ? { unreadableBooks } : {}),
  })

  return {
    libraryRows,
    settings: () => settings,
    // store に渡す、確かめた状態の全部
    world: () => ({
      ...libraryRows(),
      settings,
      annotations,
      recordAnnotations: recordAnnotationsList(recordAnnotations),
      bookAnnotations,
      records: recordRows.all(),
      counters,
      participantCalls,
      participantReady,
      participantLive,
      recordedCalls,
      tendedRecords,
    }),
    // 読んだ物 data に、常駐が起動したときに版を移し替えたページの数があれば残す（常駐は 1 度しか渡さないので、状態を入れずに捨てる読みからも残す）
    keepStartMigrated: (data: z.output<typeof DataSchema>) => {
      if (data.migrated) startMigrated = data.migrated
    },
    // 常駐が起動したときに版を移し替えたページの数を取り出す（1 度だけ知らせる）
    takeStartMigrated: () => {
      const migrated = startMigrated
      startMigrated = undefined
      return migrated
    },
    // 常駐に名乗るレコード: 一時に頼んだ物 asked のうち、常駐に在る物（窓の中だけで作った物の id は渡さない）。
    // まだ確かめられていないアクションバルクがある間（unsettled）は、前に名乗った物も持ち続ける（手放すと、行い直しが読む中身が無くなり、先に見せた変更が消える）
    recordsToHold: (asked: readonly RecordAt[], unsettled: boolean): readonly RecordAt[] => {
      const all = unsettled ? [...recordRows.named(), ...asked] : asked
      const keys = new Set(all.filter(r => recordRows.all()[r.subject]?.[r.id] !== undefined).map(recordKeyOf))
      return [...keys].sort().map(recordOfKey)
    },
    // 名乗りを送ったとき（true）と、答えを当て終えたか名乗れなかったとき（false）
    asking: (on: boolean) => {
      heldWhileAsking = on ? new Set() : null
    },
    // 名乗りの答え answer を当てる。current は、答えを待つ間に窓が持つ物を変えなかったか
    held: (asked: { records: readonly RecordAt[] }, answer: HoldAnswer, current: boolean) => {
      // 読んでいる間に来た答えは、読み終えたときにも当て直す（読みが名乗りより先に作られていれば、中身を抜いた行に戻るため）
      noticed(() => recordRows.held(asked.records, answer.records, current))
      if (answer.pages) holdPages(answer.pages, current)
    },
    // 読んだ状態 data を入れる。読んでいる間に変わったページとフォルダ（ids）は、知らせの方が新しければそちらを残す（ほかの知らせは、呼び手がこのあとで当て直す）
    take: (data: z.output<typeof DataSchema>, ids: ReadonlySet<string>) => {
      const takeRows = (what: string, rows: Rows, read: readonly { id: string; row: unknown; version: number }[]) => {
        const pages = rows === confirmed.pages
        const have = new Set(read.map(r => r.id))
        for (const id of [...rows.keys()])
          if (!have.has(id) && !ids.has(id)) {
            rows.delete(id)
            logLine(`removed ${what} ${id}; the server does not have it`)
          }
        for (const r of read) {
          const now = rows.get(r.id)
          if (ids.has(r.id) && !now) continue
          if (now && now.version < r.version)
            logLine(`took ${what} ${r.id} v${r.version}; the window had v${now.version}`)
          const row = pages ? heldRowOf(r.id, r.row) : r.row
          if (replaces(now, row, r.version)) rows.set(r.id, { row, version: r.version })
          else if (now && now.version > r.version)
            logLine(`kept ${what} ${r.id} v${now.version}; the server has v${r.version}`)
        }
      }
      takeRows(
        "page",
        confirmed.pages,
        data.pages.map(p => ({ id: p.id, row: p.page, version: p.version })),
      )
      takeRows(
        "folder",
        confirmed.folders,
        data.folders.map(f => ({ id: f.id, row: f.folder, version: f.version })),
      )
      settings = data.settings ?? undefined
      if (data.unreadableBooks) unreadableBooks = data.unreadableBooks
      annotations = data.annotations ?? {}
      recordAnnotations = withRecordAnnotations({}, restoreRecordAnnotationsChanges(data.recordAnnotations))
      bookAnnotations = data.bookAnnotations ?? {}
      recordRows.read(data.records)
      counters = data.counters ?? {}
      // 読んでいる間に届いた知らせの方が新しければ、そちらを残す
      for (const [id, at] of Object.entries(data.participantCalls ?? {}))
        if ((participantCalls[id] ?? "") < at) participantCalls = { ...participantCalls, [id]: at }
      for (const id of data.participantReady ?? [])
        if (!participantReady.includes(id)) participantReady = [...participantReady, id]
      // 参加者の様子は、読んだ物で全部を入れ替える
      participantLive = {}
      for (const [id, live] of Object.entries(data.participantLive ?? {})) {
        const l = liveOf(live)
        if (l) participantLive[id] = l
      }
      recordedCalls = withReadCalls(recordedCalls, data.recordedCalls ?? {})
      tendedRecords = data.tendedRecords ?? []
    },
    // 知らせ changed の、変わったページとフォルダ・設定・アノテーション・レコード・番号を当てる
    applyChanged: (e: z.output<typeof ChangedSchema>) => {
      const put = (
        what: string,
        rows: Rows,
        id: string,
        row: unknown,
        version: number | undefined,
        removed: boolean,
      ) => {
        const have = rows.get(id)
        if (removed) rows.delete(id)
        else if (version !== undefined && replaces(have, row, version)) rows.set(id, { row, version })
        else if (have && version !== undefined && have.version > version)
          logLine(`kept ${what} ${id} v${have.version}; the notice had v${version}`)
        changed(id)
      }
      for (const p of e.pages) {
        // 常駐が中身ごと知らせたページは、中身を持つ物に入れる（名乗ったステージエントリに足されたページなど）
        if (p.removed || namesPageMetaRow(p.page)) {
          heldPages?.delete(p.id)
          heldWhileAsking?.delete(p.id)
        } else {
          heldPages?.add(p.id)
          heldWhileAsking?.add(p.id)
        }
        put("page", confirmed.pages, p.id, p.page, p.version, p.removed === true)
      }
      for (const f of e.folders) put("folder", confirmed.folders, f.id, f.folder, f.version, f.removed === true)
      noticed(() => {
        if (e.unreadableBooks) unreadableBooks = e.unreadableBooks
        if (e.settings !== undefined) settings = e.settings
        for (const [page, list] of Object.entries(e.annotations ?? {}))
          annotations = withListOf(annotations, page, list)
        applyRecordAnnotations(e.recordAnnotations)
        applyBookAnnotations(e.bookAnnotations)
        if (e.records && e.records.length > 0) recordRows.changed(e.records)
        if (e.counters) counters = withCounters(restoreCounters(counters), e.counters)
      })
    },
    // ページ page のアノテーションを list にする（空の並びなら、そのページを持たない）
    applyPageAnnotations: (page: string, list: unknown) =>
      noticed(() => {
        annotations = withListOf(annotations, page, list)
      }),
    applyRecordAnnotations: (changes: unknown) => noticed(() => applyRecordAnnotations(changes)),
    applyBookAnnotations: (changes: Record<string, unknown> | undefined) =>
      noticed(() => applyBookAnnotations(changes)),
    // 参加者が呼ばれた時刻 at を入れ、変わったかを返す（同じか古い時刻は捨てる）
    applyParticipantCall: (participant: string, at: string): boolean => {
      if ((participantCalls[participant] ?? "") >= at) return false
      participantCalls = { ...participantCalls, [participant]: at }
      return true
    },
    // 参加者の準備が済んだことを入れ、変わったかを返す
    applyParticipantReady: (participant: string): boolean => {
      if (participantReady.includes(participant)) return false
      participantReady = [...participantReady, participant]
      return true
    },
    applyParticipantLive: (e: z.output<typeof ParticipantLiveSchema>) =>
      noticed(() => {
        const { [e.participant]: _, ...rest } = participantLive
        const l = liveOf(e)
        participantLive = l ? { ...rest, [e.participant]: l } : rest
      }),
    applyRecordedCall: (e: z.output<typeof RecordedCallSchema>) =>
      noticed(() => {
        recordedCalls = e.call ? withCall(recordedCalls, e.record, e.call) : withoutCalls(recordedCalls, e.record)
      }),
    applyTendedRecords: (records: readonly string[]) =>
      noticed(() => {
        tendedRecords = records
      }),
  }
}
