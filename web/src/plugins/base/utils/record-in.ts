// 読み口からレコードを種類の定義で読む

import type { z } from "zod"
import { parsedRecord, type RecordReader } from "../../../core/record-source"
import type { NO_RECORD } from "../../../core/records"

// 読み口 read から、種類 kind の id のレコード（無いか、定義の record に合わなければ NO_RECORD）
export const recordIn = <R extends z.ZodType>(
  read: Pick<RecordReader, "record">,
  kind: { id: string; record: R },
  id: string,
): z.output<R> | typeof NO_RECORD => parsedRecord(kind, read.record(kind.id, id))
