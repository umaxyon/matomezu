// ワークルームの作業: ワークルームが今なにかに取り組んでいるか（作業中。取り組んでいるレコードつき）、取り組んでいないか（空き）。
// 参加者リストの並びと、AI のセッション名（作業中なら作業のレコードの名前を添える）と、ワーカーブック（作業中なら作業のレコードの物）に使う。
// 作業のレコードの名前は、ワーカーブックの名前と書庫の検索の作業履歴にも使う
// base は自分では決めず、対象の定義に書いた workroomWork に答えさせる（カレントワークを持つプラグインなど）。答える種類が無ければ unknown。
// 作業のレコードの名前（番号と名前）は、そのレコードの種類の定義に書いた workRecordName に答えさせる
import type { CoreCatalog } from "../../../core/core-catalog"
import { backyardEntryOf } from "../../../core/entries"
import type { Folders, WorkKey } from "../../../core/folders"
import { idInText } from "../../../core/id-in-text"
import { type RecordReader, type RecordSource, readerOf, sourceOf } from "../../../core/record-source"
import type { Records } from "../../../core/records"
import { NO_RECORD } from "../../../core/records"
import { narrowed } from "../utils/record-readers"

// 作業が替わったあと、AI が待たずに始めるか（start）、利用者の指示を待つか（wait）
export const AFTER_SWITCH = ["start", "wait"] as const
export type AfterSwitch = (typeof AFTER_SWITCH)[number]

// 作業中なら、取り組んでいるレコード key（種類と id）と、その作業になったあと始めるか待つか（afterSwitch。決めるのは作業を答える種類）。
// 空きなら、取り組んでいるレコードは無い
export type WorkroomWork = { kind: "working"; key: WorkKey; afterSwitch: AfterSwitch } | { kind: "idle" }
export type WorkroomActivity = WorkroomWork["kind"]

declare module "../../../core/catalog" {
  interface SubjectExtras {
    // ワークルーム workroom の作業を答える（作業中なら、取り組んでいるレコード）。
    // read はレコードの読み口で、読めるのは workroomWorkReads に書いた種類だけ（ほかは none と空）
    workroomWork?(workroom: string, read: RecordReader): WorkroomWork
    // workroomWork が読む種類（読む id が読んだ中身で決まるので、種類ごと宣言する）
    workroomWorkReads?: readonly SubjectId[]
    // 作業のレコードが無いワークルーム workroom の AI に、参加の文と作業机（read_folder）で添える英語の文（次に取り組む物など。無ければ undefined）。
    // read はレコードの読み口で、読めるのは aiWorkroomIdleReads に書いた種類だけ（ほかは none と空）
    aiWorkroomIdle?(workroom: string, read: RecordReader): string | undefined
    // aiWorkroomIdle が読む種類
    aiWorkroomIdleReads?: readonly SubjectId[]
    // ワークルーム workroom の作業でなくなった作業のレコード key が、今どうなっているかを言う AI に見せる英語の句（頭に作業の名前を付けて 1 文になる。
    // 例「is completed (it is in the done lane).」「was removed.」）。called は句の中でそのワークルームを呼ぶ名前（例: ワークルームの名前、your workroom）。
    // 作業が替わった知らせに添える（work-change.ts）。key の種類が workroomWorkSubjects に無ければ呼ばない。
    // read はレコードの読み口で、読めるのは aiFormerWorkReads に書いた種類だけ（ほかは none と空）
    aiFormerWork?(key: WorkKey, workroom: string, called: string, read: RecordReader): string
    // aiFormerWork が読む種類
    aiFormerWorkReads?: readonly SubjectId[]
    // workroomWork が答える作業のレコードの種類（key の種類）。どれも workClosed と workRecordName を持つ（台帳アセンブルが確かめる。E133）。
    // ここに無い種類を答えたら、その作業のワーカーブックは作らず、ワークルーム自身のブックを使う
    workroomWorkSubjects?: readonly SubjectId[]
    // 作業のレコード record の名前（workroomWorkSubjects に書かれた種類が書く）。読めない物があって決まらなければ undefined。
    // read はレコードの読み口で、読めるのは workRecordNameReads に書いた種類だけ（ほかは none と空）
    workRecordName?(record: unknown, read: RecordReader): WorkRecordName | undefined
    // workRecordName が読む種類
    workRecordNameReads?: readonly SubjectId[]
    // 作業のレコード record を、管理者への知らせと引継ぎの対象にしないか（workroomWorkSubjects に書かれた種類が書く。無ければ、対象にする）。
    // read はレコードの読み口で、読めるのは workUnannouncedReads に書いた種類だけ（ほかは none と空）
    workUnannounced?(record: unknown, read: RecordReader): boolean
    // workUnannounced が読む種類
    workUnannouncedReads?: readonly SubjectId[]
  }
}

// 作業のレコードの名前: 短く呼ぶ名前 label（例: チケットの番号。ワーカーブックの名前になる）と、名前 name（例: チケットの名前）
export interface WorkRecordName {
  label: string
  name: string
}

// 作業のレコードの名前を一続きにした題名（例「P-0177 名前」）
export const workRecordTitleOf = (name: WorkRecordName): string => `${name.label} ${name.name}`

// 作業のレコード key を AI に呼ぶ名前（短く呼ぶ名前と名前。引けなければ id）
export const workTitleOf = (catalog: CoreCatalog, read: RecordReader, key: WorkKey): string => {
  const name = workRecordNameOf(catalog, read, key)
  return name ? workRecordTitleOf(name) : key.id
}

// 作業のレコード key の読み方を AI に言う文（作業が替わった知らせと、参加の文の作業机に添える）
export const readWorkRecordText = (key: WorkKey): string =>
  `Read it: read_records with kind "${key.subject}" and id "${idInText(key.id)}".`

// 機能台帳 catalog で、作業のレコードの名前を引くのに読む種類（workRecordName を持つ種類と、その workRecordNameReads）
export const workRecordNameReadsOf = (catalog: CoreCatalog): readonly string[] => [
  ...new Set(
    [...catalog.subjects.values()].flatMap(s => (s.workRecordName ? [s.id, ...(s.workRecordNameReads ?? [])] : [])),
  ),
]

// 読み口 read から、作業のレコード key の名前（種類が workRecordName を持たない・レコードが無い・決まらなければ undefined）。
// 種類には、その workRecordNameReads の種類だけを読ませる
export function workRecordNameOf(catalog: CoreCatalog, read: RecordReader, key: WorkKey): WorkRecordName | undefined {
  const def = catalog.subjects.get(key.subject)
  if (!def?.workRecordName) return undefined
  const record = read.record(key.subject, key.id)
  return record === NO_RECORD ? undefined : def.workRecordName(record, narrowed(read, def.workRecordNameReads ?? []))
}

// 機能台帳 catalog で、作業のレコードを管理者への知らせと引継ぎの対象にしないかを決めるのに読む種類
export const workUnannouncedReadsOf = (catalog: CoreCatalog): readonly string[] => [
  ...new Set(
    [...catalog.subjects.values()].flatMap(s => (s.workUnannounced ? [s.id, ...(s.workUnannouncedReads ?? [])] : [])),
  ),
]

// 読み口 read から、作業のレコード key を、管理者への知らせと引継ぎの対象にしないか（答えない種類と、無いレコードは、対象にする）
export function workUnannouncedIn(catalog: CoreCatalog, read: RecordReader, key: WorkKey): boolean {
  const def = catalog.subjects.get(key.subject)
  if (!def?.workUnannounced) return false
  const record = read.record(key.subject, key.id)
  return record !== NO_RECORD && def.workUnannounced(record, narrowed(read, def.workUnannouncedReads ?? []))
}

// 機能台帳 catalog で、ワークルームの作業を答えるのに読む種類（どの種類の workroomWorkReads も合わせた物）
export const workroomWorkReadsOf = (catalog: CoreCatalog): readonly string[] => [
  ...new Set([...catalog.subjects.values()].flatMap(s => (s.workroomWork ? (s.workroomWorkReads ?? []) : []))),
]

// レコードの読み口 read から、ワークルーム workroom の作業を答える: 答える種類のうち、機能台帳の並びで最初に作業中と答えた物。
// 答える種類があってどれも作業中でなければ空き、答える種類が無ければ unknown。どの種類にも、その workroomWorkReads の種類だけを読ませる
export function workroomWorkIn(catalog: CoreCatalog, read: RecordReader, workroom: string): WorkroomWork | "unknown" {
  let answered = false
  for (const s of catalog.subjects.values()) {
    if (!s.workroomWork) continue
    answered = true
    const work = s.workroomWork(workroom, narrowed(read, s.workroomWorkReads ?? []))
    if (work.kind === "working") return work
  }
  return answered ? { kind: "idle" } : "unknown"
}

// 機能台帳 catalog で、作業のレコードが無いワークルームの AI に添える文を答えるのに読む種類（どの種類の aiWorkroomIdleReads も合わせた物）
export const aiWorkroomIdleReadsOf = (catalog: CoreCatalog): readonly string[] => [
  ...new Set([...catalog.subjects.values()].flatMap(s => (s.aiWorkroomIdle ? (s.aiWorkroomIdleReads ?? []) : []))),
]

// 読み口 read から、作業のレコードが無いワークルーム workroom の AI に添える文: aiWorkroomIdle を書いた種類の答えを、機能台帳の並びの順につなぐ（無ければ空）。
// 作業中かは問わない（呼ぶ側が workroomWorkIn で空きと確かめてから呼ぶ）。どの種類にも、その aiWorkroomIdleReads の種類だけを読ませる
export const aiWorkroomIdleIn = (catalog: CoreCatalog, read: RecordReader, workroom: string): string =>
  [...catalog.subjects.values()]
    .flatMap(s => {
      const text = s.aiWorkroomIdle?.(workroom, narrowed(read, s.aiWorkroomIdleReads ?? []))
      return text ? [text] : []
    })
    .join(" ")

// 機能台帳 catalog で、作業でなくなった作業のレコードの今を言うのに読む種類（どの種類の aiFormerWorkReads も合わせた物）
export const aiFormerWorkReadsOf = (catalog: CoreCatalog): readonly string[] => [
  ...new Set([...catalog.subjects.values()].flatMap(s => (s.aiFormerWork ? (s.aiFormerWorkReads ?? []) : []))),
]

// 読み口 read から、ワークルーム workroom の作業でなくなった作業のレコード key の今を言う句: key の種類を workroomWorkSubjects に持つ種類の
// aiFormerWork の答え（機能台帳の並びで先の物。無ければ空）。called は句の中でワークルームを呼ぶ名前。その aiFormerWorkReads の種類だけを読ませる
export function aiFormerWorkIn(
  catalog: CoreCatalog,
  read: RecordReader,
  key: WorkKey,
  workroom: string,
  called: string,
): string {
  for (const s of catalog.subjects.values())
    if (s.aiFormerWork && (s.workroomWorkSubjects as readonly string[] | undefined)?.includes(key.subject))
      return s.aiFormerWork(key, workroom, called, narrowed(read, s.aiFormerWorkReads ?? []))
  return ""
}

// 読み口 source から、ワークルーム workroom の作業を答える（workroomWorkIn。読むのは workroomWorkReads に書いた種類だけ）
export const workroomWorkFrom = (
  catalog: CoreCatalog,
  source: RecordSource | undefined,
  workroom: string,
): WorkroomWork | "unknown" =>
  workroomWorkIn(catalog, readerOf(catalog, source, workroomWorkReadsOf(catalog)), workroom)

// 読み口 source から、ワークルーム workrooms それぞれの作業の様子（作業中か空き。答える種類が無ければ unknown）。
// 常駐が、ほかのホストに見せるワークルームの一覧に使う（読み口は 1 度だけ組む）
export function workroomActivitiesFrom(
  catalog: CoreCatalog,
  source: RecordSource | undefined,
  workrooms: readonly string[],
): Record<string, WorkroomActivity | "unknown"> {
  const read = readerOf(catalog, source, workroomWorkReadsOf(catalog))
  const out: Record<string, WorkroomActivity | "unknown"> = {}
  for (const id of workrooms) {
    const work = workroomWorkIn(catalog, read, id)
    out[id] = work === "unknown" ? work : work.kind
  }
  return out
}

// 画面が持つレコード records から、ワークルーム workroom の作業を答える
export const workroomWorkOf = (
  catalog: CoreCatalog,
  records: Readonly<Record<string, Readonly<Record<string, unknown>> | undefined>>,
  workroom: string,
): WorkroomWork | "unknown" => workroomWorkFrom(catalog, sourceOf(records as Records), workroom)

// ワークルーム workroom の作業の様子（作業中か空き。答える種類が無ければ unknown）
export function workroomActivityOf(
  catalog: CoreCatalog,
  records: Readonly<Record<string, Readonly<Record<string, unknown>> | undefined>>,
  workroom: string,
): WorkroomActivity | "unknown" {
  const work = workroomWorkOf(catalog, records, workroom)
  return work === "unknown" ? work : work.kind
}

// ブックの作業のレコード: ワーカーブックの作業のレコードの種類・id と、短く呼ぶ名前（例: チケットの番号の見せ方）・名前（例: チケットの題）
export type BookWork = {
  readonly subject: string
  readonly id: string
  readonly label: string
  readonly name: string
}
// ワーカーブックでない・作業のレコードの名前が引けないときの、ブックの作業のレコード
const NO_BOOK_WORK: BookWork = { subject: "", id: "", label: "", name: "" }

// ブック book が作業のレコードのワーカーブックなら、その作業のレコード（名前が引けなければ NO_BOOK_WORK）
export function bookWorkOf(catalog: CoreCatalog, folders: Folders, records: Records, book: string): BookWork {
  const entry = backyardEntryOf(folders, book)
  if (!entry) return NO_BOOK_WORK
  const read = readerOf(catalog, sourceOf(records), workRecordNameReadsOf(catalog))
  const name = workRecordNameOf(catalog, read, entry.workKey)
  return name
    ? { subject: entry.workKey.subject, id: entry.workKey.id, label: name.label, name: name.name }
    : NO_BOOK_WORK
}
