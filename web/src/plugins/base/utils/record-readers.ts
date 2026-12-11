// レコードを読む口の組み立て: アクションの ctx から作る読み口（readerIn）と、種類を絞った読み口（narrowed）。base のいくつもの機能が使う
import type { RecordReader } from "../../../core/record-source"
import { NO_RECORD } from "../../../core/records"

// アクションの ctx が持つ、宣言した種類のレコードを読む口（ctx.record・ctx.find）。無ければ、どの種類も none と空
export const readerIn = (ctx: { record?: RecordReader["record"]; find?: RecordReader["find"] }): RecordReader => ({
  record: ctx.record ?? (() => NO_RECORD),
  find: ctx.find ?? (() => []),
})

// 読み口 reader を、種類 subjects だけに絞った読み口（ほかの種類は none と空）
export function narrowed(reader: RecordReader, subjects: Iterable<string>): RecordReader {
  const allowed = new Set(subjects)
  return {
    record: (subject, id) => (allowed.has(subject) ? reader.record(subject, id) : NO_RECORD),
    find: (subject, where) => (allowed.has(subject) ? reader.find(subject, where) : []),
  }
}
