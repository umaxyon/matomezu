// 新しく書く伝言の、初めの送り先が決まっている所: レコードなら、種類が拡張ポイントに書き足したメソッド noteRecipient で答え、
// 答えを待っているクエスチョンのページなら、問うたワークルーム（アンサーシートから base が決める）。ワーカーブックなら、それを今のワーカーブックにしているワークルーム。
// 決まっていれば、スタンドは個別指示のタブでその送り先を選んで開き、空室でも消えていてもほかに替えない（利用者は選び直せる）
import { readerOf, sourceOf } from "../../../core/record-source"
import type { Records } from "../../../core/records"
import { useMatomezuState } from "../../../ui/store-context"
import { useCoreCatalog } from "../../../ui/view-hooks"
import { ANSWER_SHEET, sheetAwaits } from "../answer-sheet/sheet"
import { workerBookReadsOf, workroomOfWorkerBook } from "../participant/worker-book"
import { isBookOn, isRecordOn, isScreenOn, type NoteOn } from "./note-on"
import { type NoteTab, shownRecipient, shownTab } from "./note-stand"

// 付く所 on に新しく書く伝言の、初めの送り先（決まっていなければ undefined）
export function useFirstRecipient(on: NoteOn): string | undefined {
  const catalog = useCoreCatalog()
  return useMatomezuState(s => {
    if (isRecordOn(on)) {
      const record = s.records[on.subject]?.[on.record]
      return record === undefined ? undefined : catalog.subjects.get(on.subject)?.noteRecipient?.(record)
    }
    if (isScreenOn(on)) return undefined
    if (isBookOn(on)) {
      const read = readerOf(catalog, sourceOf(s.records as Records), workerBookReadsOf(catalog))
      return workroomOfWorkerBook(catalog, read, s.folders, on.book)
    }
    for (const record of Object.values(s.records[ANSWER_SHEET.id] ?? {})) {
      const sheet = ANSWER_SHEET.record.safeParse(record).data
      if (!sheet || !sheetAwaits(sheet)) continue
      const binder = s.folders[sheet.binder]
      if (binder && "lineup" in binder && binder.lineup.some(e => e.id === on.page)) return sheet.workroom
    }
    return undefined
  })
}

// 新しく書く伝言のスタンドが選んでいるものとして出す、タブと個別指示の送り先。stand はスタンドの今の値（開いたばかりなら tab が無い）、first は初めの送り先、
// opening は開いたときか（覚えた送り先が空室なら選ばない）、rooms はワークルームの id（並べる順）、occupied はそのうち空室でない物
export function directChoice(
  stand: { tab?: NoteTab; workroom: string },
  now: {
    first: string | undefined
    hasAdmin: boolean
    opening: boolean
    rooms: readonly string[]
    occupied: readonly string[]
  },
): { tab: NoteTab; workroom: string } {
  const { first, rooms, occupied } = now
  const fresh = stand.tab === undefined && first !== undefined
  const tab = fresh ? "direct" : shownTab(stand.tab, now.hasAdmin)
  const workroom = fresh ? first : stand.workroom
  if (workroom === first) return { tab, workroom }
  return { tab, workroom: shownRecipient(now.opening && !occupied.includes(workroom) ? "" : workroom, rooms, occupied) }
}
