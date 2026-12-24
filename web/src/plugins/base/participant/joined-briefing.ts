// 参加した AI に、参加を伝える文に続けて渡す、ワークルーム自身のワーカーブックの中身（参加のときと、前の会話から移したときだけ常駐が引く。read_folder では引かない）:
// タイプの定義の aiJoinedPage を書いたページはその文を（上限を超えていれば id と字数だけ）、ほかのページとバインダは名前と id を。
// 対象の定義の aiJoinedWorkroom の文（そのワークルームが片付けた作業や、答えを待つ物など）も続ける。管理者のワークルームには、各ワークルームの作業と、
// aiJoinedPage を書いたページの id と字数の一覧も添え、バックヤードの定義が aiJoinedAdmin を名乗ったバックヤードのブックの、aiJoinedPage を書いたページも
// （whole なら中身ごと、listed なら名前・id・字数だけ）渡す（管理者ノートなど、管理者が替わっても渡る物）。
// 作業中のワークルームには、対象の定義の aiWorkLine が答えた作業の行も渡す（今の作業が替わった知らせにも同じ行を続ける）
import { pagesOf } from "../../../core/book"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { HostMessage } from "../../../core/def/follow-step"
import { backyardBookOf } from "../../../core/entries"
import type { Folders, WorkKey } from "../../../core/folders"
import { backyardIdOf } from "../../../core/folders"
import { translate } from "../../../core/i18n/i18n"
import { idInText } from "../../../core/id-in-text"
import type { ItemPage } from "../../../core/placed"
import { type RecordReader, type RecordSource, readerOf } from "../../../core/record-source"
import type { Book } from "../../../core/schema/book"
import type { Workroom } from "."
import { workRecordNameReadsOf, workroomWorkIn, workroomWorkReadsOf, workTitleOf } from "./activity"
import { markedLines } from "./notice-marks"
import { foundWorkerBookOf, NO_WORKER_BOOK } from "./worker-book"
import { WORKROOM } from "./workroom"

// 参加を伝える文に、ページを中身ごと入れるタイプが書く物
export interface AiJoinedPage {
  // このタイプのページの前に 1 度だけ添える英語の文（書き方の説明がどのアクションに在るか、など。無くてよい）
  hint?: string
  // textOf が読むレコードの種類と、利用者の設定の項目
  reads: readonly string[]
  readsSettings?: readonly string[]
  // ページ page（ページの JSON）の、AI に渡す英語の文と、その字数と上限（字数が上限を超えれば、文の代わりに id と字数だけを渡す）。
  // read は reads の種類だけを読める読み口、setting は readsSettings の項目だけを読む口、now は今の時点
  textOf(
    page: Readonly<Record<string, unknown>>,
    read: RecordReader,
    setting: (id: string) => unknown,
    now: Date,
  ): { text: string; characters: number; limit: number }
}

// 作業の行が読む書庫: バックヤード backyard の中の、workKey が key のブックのページ（バインダの中も。隠しページは除く。ブックが無ければ空）
export interface AiWorkLibrary {
  pagesIn(backyard: string, key: WorkKey): readonly ItemPage[]
}

declare module "../../../core/catalog" {
  interface PageTypeExtras {
    // 参加した AI に、ワークルーム自身のワーカーブックのこのタイプのページを中身ごと渡す（無ければ名前と id だけ）
    aiJoinedPage?: AiJoinedPage
  }
  interface BackyardExtras {
    // 管理者のワークルームの AI に、参加を伝える文で、中のブックの aiJoinedPage を書いたページを渡す形: 中身ごと（whole）か、ブックとページの名前・id・字数だけ（listed）
    aiJoinedAdmin?: "whole" | "listed"
  }
  interface SubjectExtras {
    // 参加した AI に、ワークルーム workroom について添える英語の文（そのワークルームが片付けた作業や、出して利用者の答えを待つ物など。無ければ undefined）。
    // read は aiJoinedWorkroomReads の種類だけを読める読み口
    aiJoinedWorkroom?(workroom: string, read: RecordReader): string | undefined
    aiJoinedWorkroomReads?: readonly SubjectId[]
    // 作業の行: ワークルームの AI に、今の作業 work について添える英語の 1 行（その作業で読む物がどこに在るか、など。無ければ undefined）。
    // 参加を伝える文と、今の作業が替わった知らせに続ける。read は aiWorkLineReads の種類だけを読める読み口、catalog は機能台帳
    aiWorkLine?(work: WorkKey, read: RecordReader, library: AiWorkLibrary, catalog: CoreCatalog): string | undefined
    aiWorkLineReads?: readonly SubjectId[]
  }
}

// 参加の文を組むのに読むレコードの種類と、書庫のブックを引く口
export interface JoinedInputs {
  source: RecordSource
  folders: Folders
  // 書庫のブック id の中身（隠しページは除く。無いか読めなければ undefined）
  bookOf: (id: string) => Book | undefined
  // 利用者の設定の項目 id の値
  setting: (id: string) => unknown
  now: Date
}

type PageJson = Readonly<Record<string, unknown>>

// ワークルーム room 自身のワーカーブック（無ければ undefined）
function ownBookOf(inputs: JoinedInputs, room: string): { id: string; book: Book } | undefined {
  const found = foundWorkerBookOf(inputs.folders, { subject: WORKROOM.id, id: room })
  if (found === NO_WORKER_BOOK) return undefined
  const book = inputs.bookOf(found.book)
  return book ? { id: found.book, book } : undefined
}

// ページ page を aiJoinedPage で描いた物（そのタイプが書いていなければ undefined）
function joinedPageOf(catalog: CoreCatalog, inputs: JoinedInputs, page: PageJson) {
  const def = typeof page.type === "string" ? catalog.pageTypes.get(page.type)?.aiJoinedPage : undefined
  if (!def) return undefined
  const settings = def.readsSettings ?? []
  const read = readerOf(catalog, inputs.source, def.reads)
  const setting = (id: string) => (settings.includes(id) ? inputs.setting(id) : undefined)
  return { def, ...def.textOf(page, read, setting, inputs.now) }
}

// 参加の文の 1 区切り: 全部の文 full と、字数が足りないときに代わりに渡す短い文 short（無ければ落とせない）。
// dropOrder は替える順（小さい物から替える）。読み直せる一覧は LISTED、引き継ぎの要の中身（ノートなど）は CONTENT
interface Unit {
  full: string
  short?: string
  dropOrder?: number
}

// 区切り unit の文のどの行にも、知らせの頭にならない印を付けた物（ほかの者の書いた名前や文が、行の頭にも来るため）
const markedUnit = (unit: Unit): Unit => ({
  ...unit,
  full: markedLines(unit.full),
  ...(unit.short === undefined ? {} : { short: markedLines(unit.short) }),
})

// 区切りを替える順: 一覧を先に替え、ページの中身は一覧を全部替えても足りないときだけ替える
const LISTED = 0
const CONTENT = 1

const lengthOf = (text: string) => [...text].length

// 区切り units を、改行でつないで字数 budget に収まるように、dropOrder の小さい物から、同じ dropOrder では長い物から短い文に替えた文
// （どれを替えても収まらなければ、替えられる物を全部替えた文）
function fitted(units: readonly Unit[], budget: number): string {
  const chosen = units.map(u => u.full)
  const total = () => lengthOf(chosen.join("\n"))
  const orderOf = (u: Unit | undefined) => u?.dropOrder ?? CONTENT
  const before = (i: number, at: number) =>
    orderOf(units[i]) < orderOf(units[at]) ||
    (orderOf(units[i]) === orderOf(units[at]) && lengthOf(chosen[i] ?? "") > lengthOf(chosen[at] ?? ""))
  while (total() > budget) {
    let at = -1
    units.forEach((u, i) => {
      if (u.short !== undefined && chosen[i] === u.full && (at < 0 || before(i, at))) at = i
    })
    if (at < 0) break
    chosen[at] = units[at]?.short ?? ""
  }
  return chosen.filter(t => t !== "").join("\n")
}

// 落とした区切りの代わりに置く文（what は何を落としたか、size はその字数）
const leftOut = (what: string, size: number) => `(${what}: ${size} characters, left out here for length.)`

// 参加の文のどこまでを組むか: all は全部、ほかは常駐メッセージの briefing に続ける部分だけ（role はワークルームの役で変わる管理者の部分、work は今の作業の行）
export type BriefingPart = "all" | NonNullable<HostMessage["briefing"]>

// ワークルーム room の AI に、参加を伝える文に続けて渡す英語の文（ワークルーム自身のワーカーブックが無く、添える文も無ければ空）。
// 字数 budget に収まるよう、読み直せる一覧から、それでも足りなければ長いページの中身から落とし、ページなら id と字数と「read_page で読む」だけにする。part はどこまでを組むか。
// all ならどの行にも印を付ける（字数にも数える）。ほかは、常駐が常駐メッセージの本文ごと JSON の文字列に包むので付けない
export function joinedBriefingIn(
  catalog: CoreCatalog,
  inputs: JoinedInputs,
  room: string,
  admin: boolean,
  budget: number = Number.POSITIVE_INFINITY,
  part: BriefingPart = "all",
): string {
  const lines = part === "role" ? [] : workLineUnits(catalog, inputs, room)
  const units: Unit[] = part === "all" ? workroomUnits(catalog, inputs, room) : []
  if (admin && part !== "work") units.push(...adminRoleUnits(catalog, inputs))
  if (units.length > 0)
    units.push({
      full: "All of this is already in your context: do not read it again, and do not repeat it to the user.",
    })
  const told = [...lines, ...units]
  return fitted(part === "all" ? told.map(markedUnit) : told, budget)
}

// ワークルーム room の今の作業の、種類が aiWorkLine で答えた行の区切り（作業中でなければ空）
function workLineUnits(catalog: CoreCatalog, inputs: JoinedInputs, room: string): Unit[] {
  const work = workroomWorkIn(catalog, readerOf(catalog, inputs.source, workroomWorkReadsOf(catalog)), room)
  if (work === "unknown" || work.kind !== "working") return []
  const library: AiWorkLibrary = {
    pagesIn: (backyard, key) => {
      const id = backyardBookOf(inputs, backyard, key)
      const book = id === undefined ? undefined : inputs.bookOf(id)
      return book ? pagesOf(book) : []
    },
  }
  return [...catalog.subjects.values()].flatMap(s => {
    const line = s.aiWorkLine?.(work.key, readerOf(catalog, inputs.source, s.aiWorkLineReads ?? []), library, catalog)
    return line ? [{ full: line }] : []
  })
}

// ワークルーム room の、役に依らない区切り: ワークルーム自身のワーカーブックの物と、種類が aiJoinedWorkroom で添える文
function workroomUnits(catalog: CoreCatalog, inputs: JoinedInputs, room: string): Unit[] {
  const units: Unit[] = []
  const own = ownBookOf(inputs, room)
  if (own) units.push(...ownBookUnits(catalog, inputs, own))
  for (const s of catalog.subjects.values()) {
    const text = s.aiJoinedWorkroom?.(room, readerOf(catalog, inputs.source, s.aiJoinedWorkroomReads ?? []))
    if (text)
      units.push({
        full: text,
        short: leftOut(`What ${translate(catalog.messages, "en", s.title)} tells`, lengthOf(text)),
        dropOrder: LISTED,
      })
  }
  return units
}

// 管理者のワークルームに渡す区切り: 管理者に渡すページの物と、各ワークルームの作業の一覧
function adminRoleUnits(catalog: CoreCatalog, inputs: JoinedInputs): Unit[] {
  const units = adminUnits(catalog, inputs)
  const rooms = workroomsText(catalog, inputs)
  if (rooms)
    units.push({
      full: rooms,
      short: leftOut("The list of the workrooms for you as the administrator", lengthOf(rooms)),
      dropOrder: LISTED,
    })
  return units
}

// ワークルーム自身のワーカーブック own の区切り: 中身ごと渡すページと、ほかのページ・バインダの名前と id
function ownBookUnits(catalog: CoreCatalog, inputs: JoinedInputs, own: { id: string; book: Book }): Unit[] {
  const units: Unit[] = [
    {
      full: `Your workroom's own book is ${idInText(own.id)} (always on your workdesk, below the book of your current work when you have one).`,
    },
  ]
  const hinted = new Set<AiJoinedPage>()
  const others: string[] = []
  for (const entry of own.book.lineup) {
    if (entry.kind === "binder") {
      others.push(`binder "${entry.title}" (${idInText(entry.id)})`)
      continue
    }
    if (entry.kind !== "page") continue
    const joined = joinedPageOf(catalog, inputs, entry)
    if (!joined) {
      others.push(`"${entry.title}" (${idInText(entry.id)})`)
      continue
    }
    if (joined.def.hint && !hinted.has(joined.def)) {
      hinted.add(joined.def)
      units.push({ full: joined.def.hint })
    }
    const bySize = (why: string) =>
      `${entry.title} (page ${idInText(entry.id)}) has ${joined.characters} characters${why}: read it with read_page.`
    units.push(
      joined.characters > joined.limit
        ? { full: bySize(`, over its limit of ${joined.limit}`) }
        : { full: joined.text, short: bySize("") },
    )
  }
  if (others.length > 0)
    units.push({
      full: `Its other pages: ${others.join(", ")}.`,
      short: `It has ${others.length} other pages and binders: read the book with read_book.`,
      dropOrder: LISTED,
    })
  return units
}

// 管理者のワークルームに渡す、aiJoinedAdmin を名乗ったバックヤードのブックのページの区切り（中身ごとの物と、名前・id・字数の一覧）
function adminUnits(catalog: CoreCatalog, inputs: JoinedInputs): Unit[] {
  const whole: Unit[] = []
  const listed: string[] = []
  for (const yard of catalog.backyards.values()) {
    if (yard.aiJoinedAdmin === undefined) continue
    const folder = inputs.folders[backyardIdOf(yard.id)]
    for (const ref of folder?.lineup ?? []) {
      const book = inputs.bookOf(ref.id)
      if (!book) continue
      for (const entry of book.lineup) {
        if (entry.kind !== "page") continue
        const joined = joinedPageOf(catalog, inputs, entry)
        if (!joined) continue
        const id = idInText(entry.id)
        if (yard.aiJoinedAdmin === "listed") {
          listed.push(`${book.title} / ${entry.title} ${id} (${joined.characters} characters)`)
          continue
        }
        const bySize = (why: string) =>
          `${entry.title} (page ${id}) has ${joined.characters} characters${why}: read it with read_page.`
        whole.push(
          joined.characters > joined.limit
            ? { full: bySize(`, over its limit of ${joined.limit}`) }
            : { full: joined.text, short: bySize("") },
        )
      }
    }
  }
  const units: Unit[] = whole.length > 0 ? [{ full: "Kept for whoever is the administrator:" }, ...whole] : []
  if (listed.length > 0)
    units.push({
      full: `Also kept for the administrator, as book / page (read one with read_page when you work on what its book is for): ${listed.join(", ")}.`,
      short: leftOut("The list of the pages kept for the administrator", lengthOf(listed.join(", "))),
      dropOrder: LISTED,
    })
  return units
}

// 管理者のワークルームに添える、各ワークルームの作業と、aiJoinedPage を書いたページの id と字数の一覧（ワークルームが無ければ空）
function workroomsText(catalog: CoreCatalog, inputs: JoinedInputs): string {
  const read = readerOf(catalog, inputs.source, [
    WORKROOM.id,
    ...workroomWorkReadsOf(catalog),
    ...workRecordNameReadsOf(catalog),
  ])
  const rooms = read.find(WORKROOM.id, []).flatMap(r => {
    const room = WORKROOM.record.safeParse(r)
    return room.success ? [room.data] : []
  })
  if (rooms.length === 0) return ""
  const lines = rooms
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(room => `- ${room.name}: ${workText(catalog, read, room)}${notesText(catalog, inputs, room)}`)
  return `The workrooms, for you as the administrator (read a workroom's pages with read_page when you need them):\n${lines.join("\n")}`
}

// ワークルーム room の作業の句
function workText(catalog: CoreCatalog, read: RecordReader, room: Workroom): string {
  const work = workroomWorkIn(catalog, read, room.id)
  if (work === "unknown") return "work unknown"
  return work.kind === "working" ? `working on ${workTitleOf(catalog, read, work.key)}` : "no current work"
}

// ワークルーム room 自身のワーカーブックの、aiJoinedPage を書いたページの名前・id・字数の句（無ければ空）
function notesText(catalog: CoreCatalog, inputs: JoinedInputs, room: Workroom): string {
  const own = ownBookOf(inputs, room.id)
  if (!own) return ""
  const pages = own.book.lineup.flatMap(entry => {
    if (entry.kind !== "page") return []
    const joined = joinedPageOf(catalog, inputs, entry)
    return joined ? [`${entry.title} ${idInText(entry.id)} (${joined.characters} characters)`] : []
  })
  return pages.length > 0 ? `; ${pages.join(", ")}` : ""
}
