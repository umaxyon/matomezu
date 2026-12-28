import { type CoreCatalog, ofDisabledPlugin } from "./core-catalog"
import { copyToMigrate, migrated } from "./def/migrate"
import { fitsRecord } from "./held-records"
import { splitId } from "./names"
import { matchVersions, olderIn, versionsDiffer } from "./page-versions"
import { type Warning, warning } from "./warnings"

// レコード: 対象の定義（core/def/subject.ts）が足した種類のデータ。種類ごとに id → レコード 1 件（中は種類の形。core は読まない）。
// アクション 1 回は 1 つのトランザクションで、宛先の 1 件（新しく作る〈on の record が無い。受け取るのは none〉か、直すか、消す〈返すのは removed〉）のほかに、
// 同じ種類のレコードをいくつも変えられる（RECORDS_MAX 件まで。全部が通るか、全部を断る）
export type Records = Readonly<Record<string, Readonly<Record<string, unknown>>>>

// アクションが変えたレコード 1 件（record は新しいレコードか、消したなら removed）
export interface RecordChange {
  subject: string
  id: string
  record: unknown
}

// レコード 1 件を指す鍵（種類と id を 1 つの文字にした物。Map と Set で引く）と、その逆。種類の id に改行は無い
export const recordKeyOf = (r: { subject: string; id: string }): string => `${r.subject}\n${r.id}`
export function recordOfKey(key: string): { subject: string; id: string } {
  const at = key.indexOf("\n")
  return { subject: key.slice(0, at), id: key.slice(at + 1) }
}

// 番号を振る種類ごとの、区切り → 次の番号（種類の id → 区切り → 次の番号。使い回さないので、レコードを消しても戻さない）。
// アクションの結果では、そのアクションが進めた区切りだけを持つ（レコードを書くのと同じ 1 回の書き込みで進める）
export type Counters = Readonly<Record<string, Readonly<Record<string, number>>>>

export const NO_RECORD = "none"
export const REMOVED = "removed" as const

// アクション 1 回が変えられるレコードの、いちばん多い数（宛先の 1 件も数える）
export const RECORDS_MAX = 250

// 残しておいた番号の表（外から来る値。種類 → 区切り → 次の番号の形でなければ空）
export function restoreCounters(saved: unknown): Counters {
  if (typeof saved !== "object" || saved === null || Array.isArray(saved)) return {}
  return Object.fromEntries(
    Object.entries(saved).filter(
      (e): e is [string, Record<string, number>] => typeof e[1] === "object" && e[1] !== null,
    ),
  )
}

// 残しておいたレコード（外から来る値。種類ごとの id → レコードの形でなければ空とし、中の 1 件ずつは確かめずに持つ）
export function restoreRecords(saved: unknown): Records {
  if (typeof saved !== "object" || saved === null || Array.isArray(saved)) return {}
  return Object.fromEntries(
    Object.entries(saved).filter(
      (e): e is [string, Record<string, unknown>] => typeof e[1] === "object" && e[1] !== null && !Array.isArray(e[1]),
    ),
  )
}

// 進めた番号 advanced（種類 → 区切り → 次の番号）を当てた、新しい番号の表
export function withCounters(counters: Counters, advanced: Counters | undefined): Counters {
  if (advanced === undefined) return counters
  let next = counters
  for (const [subject, scopes] of Object.entries(advanced))
    next = { ...next, [subject]: { ...(next[subject] ?? {}), ...scopes } }
  return next
}

// レコードの変更 changes を順に当てた、新しいレコード（消したなら、その種類の中から外す。種類のレコードが 1 件も無くなれば、種類も外す）
export function withRecords(records: Records, changes: readonly RecordChange[]): Records {
  let next = records
  for (const change of changes) {
    const table = { ...(next[change.subject] ?? {}) }
    if (change.record === REMOVED) delete table[change.id]
    else table[change.id] = change.record
    const { [change.subject]: _, ...rest } = next
    next = Object.keys(table).length === 0 ? rest : { ...rest, [change.subject]: table }
  }
  return next
}

// 今の対象の定義と違う版で書いたレコードの行（常駐の置き場所が、読む口から外している物。defVersion はその行を書いた定義の版）
export type OtherVersionRow = { subject: string; id: string; record: unknown; defVersion: number }

// 版を合わせたレコード: 今の版に移し替えて形に合った物 migrated（置き場所に今の版で書き直す）と、
// 合わせられず使わない物の warning（定義より新しい版の W042・移し替えても形に合わないか移し替えが投げた W025）と、移し替えた数（種類のプラグインごと、多い順）
export type RecordsMatched = {
  migrated: { subject: string; id: string; record: unknown }[]
  warnings: Warning[]
  counts: { plugin: string; records: number }[]
}

// 今の定義と違う版で書いたレコードの行 rows を、今の定義の版に合わせる（種類が機能台帳に無い行は何もしない。W024 はほかで出す）
export function matchRecordVersions(catalog: CoreCatalog, rows: readonly OtherVersionRow[]): RecordsMatched {
  const out: RecordsMatched = { migrated: [], warnings: [], counts: [] }
  const counts = new Map<string, number>()
  for (const row of rows) {
    const def = catalog.subjects.get(row.subject)
    if (!def) continue
    const owner = splitId(row.subject).owner ?? ""
    const params = { id: row.id, subject: row.subject }
    const version = def.version ?? 1
    if (row.defVersion > version) {
      out.warnings.push(warning("W042", owner, params))
      continue
    }
    let record: unknown
    let unfit = false
    try {
      record = migrated(
        { id: def.id, version, ...(def.migrate ? { migrate: def.migrate } : {}) },
        row.defVersion,
        row.record,
      )
      unfit = !def.record.safeParse(record).success
    } catch {
      unfit = true
    }
    if (unfit) {
      out.warnings.push(warning("W025", owner, params))
      continue
    }
    out.migrated.push({ subject: row.subject, id: row.id, record })
    counts.set(owner, (counts.get(owner) ?? 0) + 1)
  }
  out.counts = [...counts].sort((a, b) => b[1] - a[1]).map(([plugin, records]) => ({ plugin, records }))
  return out
}

// 写しを移し替えたレコード: 書き直す物 migrated と、移し替えられない写しを持つレコードの warning（W043）と、移し替えた写しの数（写しの中の古い版の物の定義のプラグインごと、多い順）
export type PageCopiesMatched = {
  migrated: { subject: string; id: string; record: unknown }[]
  warnings: Warning[]
  counts: { plugin: string; pages: number }[]
}

// ページの写しを持つ種類 subject（対象の定義の pageCopies）のレコード records（id → レコード）の写しを、ページと同じに今の定義の版に合わせる。
// 定義より新しい版の物を持つ写しと、移し替えられない写しは書き換えず、移し替えたレコードが形（record と check）に合わなければ書き直さない（どちらも W043）。写しが 1 枚も動かなかったレコードは返さない
export function matchPageCopies(
  catalog: CoreCatalog,
  subject: string,
  records: Readonly<Record<string, unknown>>,
): PageCopiesMatched {
  const out: PageCopiesMatched = { migrated: [], warnings: [], counts: [] }
  const def = catalog.subjects.get(subject)
  if (!def?.pageCopies) return out
  const counts = new Map<string, number>()
  // 形を確かめるのは重いので、確かめる前の写しがどれも今の版なら確かめない（写しを取り出せない形なら、下の確かめに任せる）
  const current = (raw: unknown) => {
    try {
      return def.pageCopies?.of(raw as never).every(page => !isRaw(page) || !versionsDiffer(catalog, page)) ?? false
    } catch {
      return false
    }
  }
  for (const [id, raw] of Object.entries(records)) {
    if (current(raw)) continue
    // 形の確かめは写さない所がある（z.unknown など）ので、種類の pageCopies.with が受けた物を書き換えても元のレコードが変わらないよう、先に写す
    const parsed = def.record.safeParse(copyToMigrate(raw))
    if (!parsed.success) continue
    const owners: string[] = []
    let stuck = 0
    const pages = def.pageCopies.of(parsed.data).map(page => {
      if (!isRaw(page) || !versionsDiffer(catalog, page)) return page
      const matched = matchVersions(catalog, page)
      if (typeof matched === "string" || !matched.moved) {
        stuck++
        return page
      }
      owners.push(...new Set(olderIn(catalog, page).flatMap(d => splitId(d).owner ?? [])))
      return matched.page
    })
    const owner = splitId(subject).owner ?? ""
    if (owners.length === 0) {
      if (stuck > 0) out.warnings.push(warning("W043", owner, { id, subject, pages: `${stuck}` }))
      continue
    }
    let record: unknown
    try {
      record = def.pageCopies.with(parsed.data, pages, catalog)
    } catch {
      record = undefined
    }
    if (
      record === undefined ||
      !def.record.safeParse(record).success ||
      (def.check?.(record, catalog).length ?? 0) > 0
    ) {
      out.warnings.push(warning("W043", owner, { id, subject, pages: `${stuck + owners.length}` }))
      continue
    }
    if (stuck > 0) out.warnings.push(warning("W043", owner, { id, subject, pages: `${stuck}` }))
    out.migrated.push({ subject, id, record })
    for (const plugin of owners) counts.set(plugin, (counts.get(plugin) ?? 0) + 1)
  }
  out.counts = [...counts].sort((a, b) => b[1] - a[1]).map(([plugin, pages]) => ({ plugin, pages }))
  return out
}

const isRaw = (v: unknown): v is Readonly<Record<string, unknown>> =>
  typeof v === "object" && v !== null && !Array.isArray(v)

// 残したレコードを今の機能台帳で確かめ、効かないレコード（種類が機能台帳に無い W024・形が合わない W025）の warning を返す。データには手を付けない。
// 形のほかの確かめ（対象の定義の check）を書いた種類は、その warning を返す（郵便は W022・W023）。無効のプラグインの種類のレコードには出さない
export function checkRecords(catalog: CoreCatalog, records: Records): Warning[] {
  return Object.entries(records).flatMap(([subject, table]) => {
    const owner = splitId(subject).owner ?? ""
    const def = catalog.subjects.get(subject)
    if (!def && ofDisabledPlugin(catalog, subject)) return []
    return Object.entries(table).flatMap(([id, record]) => {
      if (!def) return [warning("W024", owner, { id, subject })]
      if (def.check) return def.check(record, catalog)
      return fitsRecord(def, record) ? [] : [warning("W025", owner, { id, subject })]
    })
  })
}
