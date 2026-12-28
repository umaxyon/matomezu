// 中身を持つ物を待つ所: ステージが開いた物の中身を持ったら行う事（whenContentsHeld）、一時に頼んだ中身を全部持ったら行う事（withContentsOf）、
// 一時に中身を持つ（holdContents）と、窓が中身を持つステージエントリ（heldEntries。ホストクライアントが常駐に名乗る）。
// インスタンスごとに 1 つ作る（createMatomezuInstance）。組み直しで差し替わる機能台帳は、呼ぶたびに getter から読む

import type { CoreCatalog } from "../core/core-catalog"
import { holdsContents } from "../core/folders-books"
import { heldEntriesIn } from "../core/held"
import { openablePage } from "../core/library"
import type { ItemPage } from "../core/placed"
import { NO_PAGE, openedEntry } from "../core/stage"
import { stageIn } from "../core/window"
import type { Actions } from "./actions"
import { createHeldRecords } from "./held-records"
import type { MatomezuState, ReadonlyStore } from "./state"

type HeldActions = Pick<
  Actions,
  "whenContentsHeld" | "withContentsOf" | "holdContents" | "withRecordsOf" | "holdRecords"
>

export function createHeldContents(deps: {
  catalog: () => CoreCatalog
  getState: () => MatomezuState
  setState: (next: Partial<MatomezuState>) => void
  subscribe: ReadonlyStore["subscribe"]
}): {
  heldEntries: () => readonly string[]
  actions: HeldActions
} {
  const { getState, setState } = deps
  // 中身を持ったら行う事（ステージの id ごと。entry は頼んだときにそのステージが開いていた物）。窓か表が替わるたびに確かめる
  const heldWaits = new Map<string, { entry: string; run: () => void }>()
  const runHeldWaits = () => {
    for (const [stage, wait] of [...heldWaits]) {
      const entry = openedEntry(stageIn(getState().window, stage)?.opened)?.id
      if (entry !== wait.entry) heldWaits.delete(stage)
      else if (holdsContents(getState(), entry)) {
        heldWaits.delete(stage)
        wait.run()
      }
    }
  }
  // 一時に中身を頼んで、全部持ったら行う事（entries は頼んだステージエントリ。行う前に askedContents から外す）
  let askedWaits: { entries: readonly string[]; run: (pageOf: (page: string) => ItemPage | typeof NO_PAGE) => void }[] =
    []
  const heldPageOf = (page: string) => openablePage(getState(), page)?.page ?? NO_PAGE
  const runAskedWaits = () => {
    const ready = askedWaits.filter(w => w.entries.every(id => holdsContents(getState(), id)))
    if (ready.length === 0) return
    askedWaits = askedWaits.filter(w => !ready.includes(w))
    releaseAsked(ready.flatMap(w => w.entries))
    // 1 つが投げても、残りは行う（投げた物は、表を変えた呼び手を止めないように、あとで投げ直す）
    for (const w of ready) {
      try {
        w.run(heldPageOf)
      } catch (e) {
        queueMicrotask(() => {
          throw e
        })
      }
    }
  }
  // 頼んだ数だけ並べた askedContents から、entries を 1 つずつ外す
  const releaseAsked = (entries: readonly string[]) => {
    const left = [...getState().askedContents]
    for (const id of entries) {
      const at = left.indexOf(id)
      if (at >= 0) left.splice(at, 1)
    }
    setState({ askedContents: left })
  }
  deps.subscribe((now, was) => {
    const tables = now.pages !== was.pages || now.folders !== was.folders
    if (heldWaits.size > 0 && (now.window !== was.window || tables)) runHeldWaits()
    if (askedWaits.length > 0 && tables) runAskedWaits()
  })
  // 窓が中身を持つステージエントリ（core/held.ts）。窓と表と機能台帳が替わったときだけ決め直す
  let heldWas: { key: readonly unknown[]; entries: readonly string[] } | undefined
  const heldEntries = (): readonly string[] => {
    const now = getState()
    const catalog = deps.catalog()
    const key = [catalog, now.window, now.pages, now.folders, now.books, now.askedContents]
    if (!heldWas || key.some((k, i) => k !== heldWas?.key[i])) {
      const opened = heldEntriesIn(catalog, now, now.window)
      const asked = [...new Set(now.askedContents)].filter(id => !opened.includes(id))
      heldWas = { key, entries: asked.length === 0 ? opened : [...opened, ...asked] }
    }
    return heldWas.entries
  }
  const actions: HeldActions = {
    ...createHeldRecords(deps),
    whenContentsHeld: (stage, run) => {
      const entry = openedEntry(stageIn(getState().window, stage)?.opened)?.id
      if (entry === undefined) return
      if (holdsContents(getState(), entry)) {
        heldWaits.delete(stage)
        run()
        return
      }
      heldWaits.set(stage, { entry, run })
    },
    withContentsOf: (entries, run) => {
      if (entries.every(id => holdsContents(getState(), id))) return run(heldPageOf)
      askedWaits.push({ entries, run })
      setState({ askedContents: [...getState().askedContents, ...entries] })
    },
    holdContents: entries => {
      setState({ askedContents: [...getState().askedContents, ...entries] })
      let held = true
      return () => {
        if (held) releaseAsked(entries)
        held = false
      }
    },
  }
  return { heldEntries, actions }
}
