// 常駐から受けたレコードの表: 知らせ（changed）・読み直し（/api/data）・名乗りの答え（/api/hold）を、届く順が入れ替わっても古い物で戻さずに当てる。
// 知らせどうしは順に届くが、読みと名乗りの答えは、ほかの知らせの前にも後にも届く
import { isUnheldRecord, type RecordAt, UNHELD } from "../core/held-records"
import { REMOVED, type RecordChange, type Records, recordKeyOf, restoreRecords, withRecords } from "../core/records"
import { sameData } from "../core/same"

type RecordNotice = RecordChange & { version?: number }

export function createRecordRows(lighten: (subject: string, record: unknown) => unknown) {
  let rows: Records = {}
  // レコードごとの、知らせと名乗りの答えで見た一番新しい版（消えた物は GONE。あとから届いた古い答えで戻さない）
  const seen = new Map<string, number>()
  const GONE = Number.POSITIVE_INFINITY
  let named: readonly RecordAt[] = [] // 答えを受けた名乗りの、中身を持つレコード
  const rowOf = (r: RecordAt): unknown => rows[r.subject]?.[r.id]
  const isWhole = (row: unknown): boolean => row !== undefined && !isUnheldRecord(row)
  return {
    all: (): Records => rows,
    named: () => named,
    // 知らせ changes を当てる。名乗りの答えで先に受けた中身を、同じか古い版の、中身を抜いた行で戻さない
    changed(changes: readonly RecordNotice[]) {
      const fresh = changes.filter(c => {
        const key = recordKeyOf(c)
        const known = seen.get(key) ?? 0
        const late = known !== GONE && (c.version ?? GONE) <= known
        if (c.record !== REMOVED && late && isUnheldRecord(c.record) && isWhole(rowOf(c))) return false
        if (c.record === REMOVED) seen.set(key, GONE)
        else if (c.version !== undefined) seen.set(key, c.version)
        return true
      })
      rows = withRecords(rows, fresh)
    },
    // 読み直した表 saved に替える。読みが名乗りより先に作られていれば、持っている中身は抜いた行で戻さない（抜いた行のフィールドが今の行と同じ間だけ）
    read(saved: unknown) {
      const before = rows
      const next = restoreRecords(saved)
      const kept: RecordChange[] = []
      for (const [subject, table] of Object.entries(next))
        for (const [id, row] of Object.entries(table)) {
          const now = before[subject]?.[id]
          if (!isUnheldRecord(row) || !isWhole(now)) continue
          const whole = now as Readonly<Record<string, unknown>>
          if (Object.entries(row).every(([k, v]) => k === UNHELD || sameData(v, whole[k])))
            kept.push({ subject, id, record: now })
        }
      rows = kept.length === 0 ? next : withRecords(next, kept)
      // 読んだ表からは、版を比べ直す（切れている間に消えて作り直されたレコードは、版が 1 から始まる）
      seen.clear()
    },
    // 名乗り asked の答え answer を当てる。やめた名乗りのレコードは、release なら中身を抜いた行に戻す
    held(
      asked: readonly RecordAt[],
      answer: readonly (RecordAt & { record: unknown; version: number })[],
      release: boolean,
    ) {
      const changes: RecordChange[] = []
      for (const a of answer) {
        const key = recordKeyOf(a)
        if (a.version < (seen.get(key) ?? 0)) continue
        seen.set(key, a.version)
        changes.push({ subject: a.subject, id: a.id, record: a.record })
      }
      const still = new Set(asked.map(recordKeyOf))
      const left = named.filter(r => !still.has(recordKeyOf(r)))
      if (release)
        for (const r of left) {
          const row = rowOf(r)
          if (isWhole(row)) changes.push({ ...r, record: lighten(r.subject, row) })
        }
      named = release ? asked : [...asked, ...left]
      if (changes.length > 0) rows = withRecords(rows, changes)
    },
  }
}
