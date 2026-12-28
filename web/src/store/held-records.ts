// 中身を持っていないレコード（後読みフィールドを抜いた行）の中身を、一時に頼む所: 描いている間だけ持つ（holdRecords）と、
// 全部のレコードを持ってから行う事（withRecordsOf）。頼んだ物は state の askedRecords に並び、ホストクライアントが常駐に名乗る。
// createHeldContents（held-contents.ts）が、ページの物と合わせて窓のインスタンスに渡す
import { isUnheldRecord, type NeededRecord } from "../core/held-records"
import type { Actions } from "./actions"
import type { MatomezuState, ReadonlyStore } from "./state"

// レコード refs を、窓が全部持っているか（無いレコードは、待っても来ないので、持っているとみなす）
const holdsRecords = (state: Pick<MatomezuState, "records">, refs: readonly NeededRecord[]): boolean =>
  refs.every(r => !isUnheldRecord(state.records[r.subject]?.[r.id]))

export function createHeldRecords(deps: {
  getState: () => MatomezuState
  setState: (next: Partial<MatomezuState>) => void
  subscribe: ReadonlyStore["subscribe"]
}): Pick<Actions, "withRecordsOf" | "holdRecords"> {
  const { getState, setState } = deps
  let waits: { refs: readonly NeededRecord[]; run: () => void; release: () => void }[] = []
  // 頼んだ数だけ並べ、返した関数で 1 つずつ外す（二度呼んでも、外すのは一度）
  const ask = (refs: readonly NeededRecord[]) => {
    const mine = refs.map(r => ({ ...r }))
    setState({ askedRecords: [...getState().askedRecords, ...mine] })
    return () => setState({ askedRecords: getState().askedRecords.filter(r => !mine.includes(r)) })
  }
  deps.subscribe((now, was) => {
    if (waits.length === 0 || now.records === was.records) return
    const ready = waits.filter(w => holdsRecords(now, w.refs))
    waits = waits.filter(w => !ready.includes(w))
    // 1 つが投げても、残りは行う（投げた物は、表を変えた呼び手を止めないように、あとで投げ直す）
    for (const w of ready) {
      try {
        w.run()
      } catch (e) {
        queueMicrotask(() => {
          throw e
        })
      }
      w.release()
    }
  })
  return {
    holdRecords: ask,
    withRecordsOf: (refs, run) => {
      if (holdsRecords(getState(), refs)) return run()
      waits.push({ refs, run, release: ask(refs) })
    },
  }
}
