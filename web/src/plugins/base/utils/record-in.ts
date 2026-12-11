// レコードを種類の定義で読む

import type { z } from "zod"
import type { RecordReader } from "../../../core/record-source"
import { NO_RECORD } from "../../../core/records"

// 値 value を種類 kind（対象の定義）のレコードとして読む（無いか、定義の record に合わなければ NO_RECORD）。
// 合えば value をそのまま返す（書き戻すときに、定義に無いフィールドも落とさない）
export function parsedRecord<R extends z.ZodType>(kind: { record: R }, value: unknown): z.output<R> | typeof NO_RECORD {
  return value !== undefined && kind.record.safeParse(value).success ? (value as z.output<R>) : NO_RECORD
}

// 読み口 read から、種類 kind の id のレコード（無いか、定義の record に合わなければ NO_RECORD）
export const recordIn = <R extends z.ZodType>(
  read: Pick<RecordReader, "record">,
  kind: { id: string; record: R },
  id: string,
): z.output<R> | typeof NO_RECORD => parsedRecord(kind, read.record(kind.id, id))
