// 用語の道具: 開いている所の字のうち、そのプロジェクトの用語集の用語に点線を引き、押すと意味を吹き出しで見せる（点線と押したのは view/TermToolLayer.tsx が受ける）。
// どの組にも入る（joins）。開いている所のプロジェクトは、ブックならバックヤードの workKey（チケットならそのプロジェクト、プロジェクトならそれ）、
// ステージを並べないスクリーンなら、用語提案は渡された値の project、ほかは toolsOn が答えるチケットのプロジェクト。プロジェクトが分からない所には無く（道具の切り替えなどに出さない）、用語集が Off なら使えない
import {
  type BackyardEntry,
  type CoreCatalog,
  EVERY_TOOL_SET,
  type Library,
  NO_BACKYARD_ENTRY,
  NO_BOOK,
  NO_RECORD,
  type RecordReader,
  TOOL_ABSENT,
  TOOL_UNUSABLE,
  TOOL_USABLE,
  type ToolPlace,
  type WorkKey,
} from "../../../plugin-api"
import { backyardEntryIn, backyardPageMetasIn } from "../../base"
import { isGlossaryPage, PROJECT_INFO_BACKYARD, PROJECT_SUBJECT } from "./glossary"
import { kit } from "./kit"
import { projectOfWork, TICKET_SUBJECT } from "./proposal"
import { TERM_PROPOSALS_SCREEN } from "./screen"

// レコード work（バックヤードの workKey か、スクリーンが答えるレコード）の属するプロジェクト
function projectOfKey(
  catalog: CoreCatalog,
  read: Pick<RecordReader, "record">,
  work: WorkKey | undefined,
): string | undefined {
  if (work?.subject === PROJECT_SUBJECT) return work.id
  return projectOfWork(catalog, read, work)
}

// 問う所 place のプロジェクト（分からなければ undefined）。entryOf は、ブックがバックヤードに直に在れば、そのバックヤードの印と workKey
export function projectAt(
  catalog: CoreCatalog,
  entryOf: (book: string) => BackyardEntry | typeof NO_BACKYARD_ENTRY,
  read: Pick<RecordReader, "record">,
  place: ToolPlace,
): string | undefined {
  if (place.in === "stage") {
    const entry = place.book === NO_BOOK ? NO_BACKYARD_ENTRY : entryOf(place.book)
    return entry === NO_BACKYARD_ENTRY ? undefined : projectOfKey(catalog, read, entry.workKey)
  }
  if (place.screen === TERM_PROPOSALS_SCREEN.id) return (place.props as { project?: string } | undefined)?.project
  return place.record === NO_RECORD
    ? undefined
    : projectOfKey(catalog, read, { subject: place.record.kind, id: place.record.id })
}

// プロジェクト project の用語集が見えている（On）か。library は隠しページ抜きの書庫
const glossaryShown = (library: Library, project: string): boolean =>
  backyardPageMetasIn(library, PROJECT_INFO_BACKYARD, { subject: PROJECT_SUBJECT, id: project }).some(isGlossaryPage)

// 開いた所のプロジェクトを引くのに読むレコードの種類（チケットの workKey からプロジェクトを引く）
export const TERM_TOOL_READS = [TICKET_SUBJECT]

export const TERM_TOOL = kit.defineTool({
  id: "term-lookup",
  title: "Term tool",
  joins: EVERY_TOOL_SET,
  readsSubjects: catalog => TERM_TOOL_READS.filter(s => catalog.subjects.has(s)),
  usable: (place, { library, read, catalog }) => {
    const project = projectAt(catalog, book => backyardEntryIn(library, book), read, place)
    if (project === undefined) return TOOL_ABSENT
    return glossaryShown(library, project) ? TOOL_USABLE : TOOL_UNUSABLE
  },
})
