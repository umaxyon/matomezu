// 常駐から読み直した値を窓の状態に入れる所と、窓の中だけの書き込みを始める・捨てる所。
// インスタンスごとに 1 つ作る（createMatomezuInstance）。組み直しで差し替わる機能台帳は、呼ぶたびに getter から読む

import { restoreAllAnnotations } from "../core/annotation"
import type { CoreCatalog } from "../core/core-catalog"
import type { Library } from "../core/folders"
import { settledOn } from "../core/folders-changes"
import type { Lang } from "../core/i18n/i18n"
import { restoreRecordAnnotationsChanges, withRecordAnnotations } from "../core/record-annotation"
import { restoreCounters, restoreRecords } from "../core/records"
import { sameData } from "../core/same"
import { restoreSettings, type Settings } from "../core/settings"
import { followLibraryIn } from "../core/window"
import type { MatomezuInstance } from "./instance"
import type { LibraryRowsHeld } from "./library-rows"
import type { LocalWrites } from "./local-writes"
import type { DataTables } from "./replay-local"
import type { BooksAndTrash, MatomezuState } from "./state"
import type { UnseenChanges } from "./unseen"

export function createReceive(deps: {
  getState: () => MatomezuState
  setState: (next: Partial<MatomezuState>) => void
  commit: (next: Partial<MatomezuState>) => void // 状態の差分を入れる（開けなくなったダイアログなどを閉じる。store.ts）
  together: (fn: () => boolean) => boolean // 中で何度書いても、購読には 1 回で知らせる
  catalog: () => CoreCatalog
  langNow: (settings: Settings) => Lang // 設定 settings のときの言語
  booksAndTrashOf: (tables: Library) => BooksAndTrash // インスタンスに 1 つの物を渡す（前に組んだブックを覚えている）
  rows: LibraryRowsHeld
  local: LocalWrites
  closeStep: () => void // 開いている画面の履歴の段を閉じる
  unseen: Pick<UnseenChanges, "addForeign" | "checkSeen">
}): Pick<MatomezuInstance, "receive" | "startWindowOnly" | "dropWindowOnly"> {
  const { getState, setState, commit, together, catalog, langNow, booksAndTrashOf, rows, local, closeStep } = deps
  const { addForeign, checkSeen } = deps.unseen
  // 読み直した・行い直した値 data を入れる（行い直した値と、ホストが知らせた値 also は、無いか変わっていなければ今の値のまま）
  const commitData = (
    data: DataTables,
    also: {
      warnings?: MatomezuState["unreadable"]
      partial?: MatomezuState["partial"]
      catalogHidden?: MatomezuState["catalogHidden"]
      unreadableFolder?: MatomezuState["unreadableFolder"]
      participantCalls?: MatomezuState["participantCalls"] | undefined
      participantReady?: MatomezuState["participantReady"] | undefined
      participantLive?: MatomezuState["participantLive"] | undefined
      recordedCalls?: MatomezuState["recordedCalls"] | undefined
      tendedRecords?: MatomezuState["tendedRecords"] | undefined
    },
  ) => {
    const now = getState()
    const tables = { pages: data.pages, folders: data.folders }
    const { books, trash } = booksAndTrashOf(tables)
    const kept = <T>(next: T | undefined, current: T): T =>
      next === undefined || sameData(next, current) ? current : next
    const settings = kept(data.settings, now.settings)
    const annotations = kept(data.annotations, now.annotations)
    const recordAnnotations = kept(data.recordAnnotations, now.recordAnnotations)
    const bookAnnotations = kept(data.bookAnnotations, now.bookAnnotations)
    const records = kept(data.records, now.records)
    const counters = kept(data.counters, now.counters)
    const unreadable = kept(also.warnings, now.unreadable)
    const partial = kept(also.partial, now.partial)
    const catalogHidden = kept(also.catalogHidden, now.catalogHidden)
    const unreadableFolder = kept(also.unreadableFolder, now.unreadableFolder)
    const participantCalls = kept(also.participantCalls, now.participantCalls)
    const participantReady = kept(also.participantReady, now.participantReady)
    const participantLive = kept(also.participantLive, now.participantLive)
    const recordedCalls = kept(also.recordedCalls, now.recordedCalls)
    const tendedRecords = kept(also.tendedRecords, now.tendedRecords)
    // 入れた値と、それで見えた変更の画面の履歴を、1 回で知らせる
    together(() => {
      commit({
        ...(participantCalls === now.participantCalls ? {} : { participantCalls }),
        ...(participantReady === now.participantReady ? {} : { participantReady }),
        ...(participantLive === now.participantLive ? {} : { participantLive }),
        ...(recordedCalls === now.recordedCalls ? {} : { recordedCalls }),
        ...(tendedRecords === now.tendedRecords ? {} : { tendedRecords }),
        ...(tables.pages === now.pages ? {} : { pages: tables.pages }),
        ...(tables.folders === now.folders ? {} : { folders: tables.folders }),
        ...(trash === now.trash ? {} : { trash }),
        ...(books === now.books ? {} : { books }),
        ...(tables.pages === now.pages && tables.folders === now.folders
          ? {}
          : { window: followLibraryIn(now.window, catalog(), { books, ...tables }, records, now) }),
        ...(settings === now.settings ? {} : { settings, lang: langNow(settings) }),
        ...(annotations === now.annotations ? {} : { annotations }),
        ...(recordAnnotations === now.recordAnnotations ? {} : { recordAnnotations }),
        ...(bookAnnotations === now.bookAnnotations ? {} : { bookAnnotations }),
        ...(records === now.records ? {} : { records }),
        ...(counters === now.counters ? {} : { counters }),
        ...(unreadable === now.unreadable ? {} : { unreadable }),
        ...(partial === now.partial ? {} : { partial }),
        ...(catalogHidden === now.catalogHidden ? {} : { catalogHidden }),
        ...(unreadableFolder === now.unreadableFolder ? {} : { unreadableFolder }),
      })
      checkSeen()
      return true
    })
  }
  return {
    receive: (world, replay, change) => {
      rows.put({
        pages: world.pages,
        folders: world.folders,
        ...(world.unreadableBooks ? { unreadableBooks: world.unreadableBooks } : {}),
      })
      const found = rows.load()
      const now = getState()
      // 知らせに無い物の今の値（窓の中だけの書き込みを始めていれば、それを除いた値）
      const was = local.without(now)
      // 確かめた状態の表（中身の同じページ・フォルダは、今の値に寄せる。組んだブックも同じ値のままになる）
      const tables = settledOn(found.library, now)
      // よその変更を、まだ見ていない変更に足す（確かめた状態の表から比べる）
      addForeign(change, tables)
      const read: DataTables = {
        pages: tables.pages,
        folders: tables.folders,
        settings: restoreSettings(world.settings),
        annotations: restoreAllAnnotations(world.annotations),
        recordAnnotations:
          world.recordAnnotations === undefined
            ? was.recordAnnotations
            : withRecordAnnotations({}, restoreRecordAnnotationsChanges(world.recordAnnotations)),
        bookAnnotations:
          world.bookAnnotations === undefined ? was.bookAnnotations : restoreAllAnnotations(world.bookAnnotations),
        records: world.records === undefined ? was.records : restoreRecords(world.records),
        counters: world.counters === undefined ? was.counters : restoreCounters(world.counters),
      }
      const data = local.replay(read, replay, now)
      commitData(data, {
        warnings: found.warnings,
        partial: found.partial,
        catalogHidden: found.catalogHidden,
        unreadableFolder: found.unreadableFolder,
        participantCalls: world.participantCalls,
        participantReady: world.participantReady,
        participantLive: world.participantLive,
        recordedCalls: world.recordedCalls,
        tendedRecords: world.tendedRecords,
      })
    },
    startWindowOnly: () => {
      if (getState().windowOnly) return
      // 開いているアクションバルクは、始める前の物なので本物として送る
      closeStep()
      local.begin()
    },
    dropWindowOnly: () => {
      if (!getState().windowOnly) return
      // 開いているアクションバルクは、始めてから行った物なので窓の中に溜めてから捨てる
      closeStep()
      const base = local.drop()
      // 始めていない値と、捨てた値を、1 回で知らせる
      together(() => {
        setState({ windowOnly: false, windowOnlyDone: [] })
        // settledOn は、表が変わらなければ今の状態を丸ごと返すので、表だけを取る
        const { pages, folders } = settledOn(base, getState())
        commitData({ ...base, pages, folders }, {})
        return true
      })
    },
  }
}
