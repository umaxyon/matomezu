// 常駐に送らず、窓の中だけに溜めるアクションバルク: ビジターの窓で行った物と、窓の中だけの書き込みの間に行った物。常駐から読み直すたびに、読んだ物の上に行い直す。
// インスタンスごとに 1 つ作る（createMatomezuInstance）。組み直しで差し替わる機能台帳は、呼ぶたびに getter から読む

import type { Defs } from "./commands"
import type { StoreOptions } from "./options"
import { type DataTables, dataOf, replayedOn } from "./replay-local"
import type { DoneBulk, MatomezuState } from "./state"

export interface LocalWrites {
  localOnly(): boolean // 行ったアクションを常駐に送らず窓の中に溜めるか（ビジターの窓と、窓の中だけの書き込みを始めている間）
  observe: NonNullable<StoreOptions["observe"]> // 閉じたアクションバルクを、窓の中に溜めるか、常駐に送る
  without(now: MatomezuState): DataTables // 今の状態 now の値。窓の中だけの書き込みを始めていれば、それを除いた値
  replay(read: DataTables, sending: readonly DoneBulk[], now: MatomezuState): DataTables // 読み直した値 read の上に、送り途中の物 sending と溜めた物を行い直した値
  begin(): void // 窓の中だけの書き込みを始める
  keep(release: () => void): void // 窓の中だけの書き込みを捨てるときに呼ぶ関数を足す（行い直すために持つレコードを手放す）
  drop(): DataTables // 窓の中だけの書き込みを捨てて、それを除いた値を返す
}

export function createLocalWrites(deps: {
  getState: () => MatomezuState
  setState: (next: Partial<MatomezuState>) => void
  defs: () => Defs
  visitorWindow: boolean
  newId: () => string
  options: Pick<StoreOptions, "observe">
}): LocalWrites {
  const { getState, setState, defs, visitorWindow, newId, options } = deps
  // ビジターの窓は、行ったアクション（その窓の中だけで行えるアクション）を常駐に送らず、ここに溜めて、常駐から読み直すたびに行い直す（窓を閉じるまで。
  // 行い直しで断られた物は捨てる）。画面の履歴にも入れない（元に戻すを持たない）
  let localBulks: DoneBulk[] = []
  // 窓の中だけの書き込みの間（状態の windowOnly が true の間）に溜める物: その間に行ったアクションバルク bulks（常駐に送らず、読み直すたびに本物の上に行い直す）と、
  // それを除いた値 base（始めたときの値。常駐から読み直したら、読んだ物に送り途中の本物の書き込みとビジターの窓の物を行い直した値）。捨てたら base に戻す
  let windowWrites: { bulks: DoneBulk[]; base: DataTables } = { bulks: [], base: dataOf(getState()) }
  const kept: (() => void)[] = []
  return {
    localOnly: () => visitorWindow || getState().windowOnly,
    observe: (bulk, answered) => {
      if (getState().windowOnly) {
        windowWrites.bulks.push(bulk)
        setState({ windowOnlyDone: [...getState().windowOnlyDone, ...bulk.map(done => done.action)] })
        return undefined
      }
      if (visitorWindow) {
        localBulks.push(bulk)
        return undefined
      }
      return options.observe?.(bulk, answered)
    },
    without: now => (now.windowOnly ? windowWrites.base : now),
    replay: (read, sending, now) => {
      // 読み直した状態の上で、送り途中の本物の書き込みを先に、ビジターの窓の物をその上に行い直す。投げるアクションバルクは、断られたものと同じに落とし、あとの行い直しを続ける。
      // 送り途中の物は、ここでは知らせない（送る列には残り、常駐が断れば、その答えで列が知らせる。常駐が行えば、次の状態に戻ってくる）。ビジターの窓の物で断られた物は捨てる
      const { catalog, controlCenter, actor } = defs()
      const replayDeps = { catalog: catalog.core, controlCenter, lang: getState().lang, actor, newId }
      const real = replayedOn(read, [...sending, ...localBulks], now, replayDeps)
      if (real.refused.size > 0) localBulks = localBulks.filter(b => !real.refused.has(b))
      // 窓の中だけの書き込みは、その上に行い直す（断られた物も捨てずに持ち、次に読み直したときにまた行う）
      if (!getState().windowOnly) return real.data
      windowWrites.base = real.data
      return replayedOn(real.data, windowWrites.bulks, now, { ...replayDeps, inWindowOnly: true }).data
    },
    begin: () => {
      windowWrites = { bulks: [], base: dataOf(getState()) }
      setState({ windowOnly: true, windowOnlyDone: [] })
    },
    keep: release => {
      kept.push(release)
    },
    drop: () => {
      for (const release of kept.splice(0)) release()
      const { base } = windowWrites
      windowWrites = { bulks: [], base }
      return base
    },
  }
}
