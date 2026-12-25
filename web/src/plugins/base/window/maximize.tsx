// コントロールセンターの枠を退かせる（左の列などを画面の外へ出し、画面いっぱいを使う）ことの、中身と枠の受け渡し。
// 中身（タスクボードなど。枠を読めない別のプラグイン）は、画面いっぱいを使っている間 useControlCenterMaximize(true) で名乗り、枠は useControlCenterMaximized() で読む。
// 名乗った物が消えれば（外れた・プラグインを外した）、自然に解ける。名乗りの持ち方は maximize-state.ts。
// 枠は、中身を ControlCenterMaximizeScope で包み、描いたまま隠している物は shown を false にする。隠れた中身の名乗りは数えない（隠れた中身の最大化で枠が退き、戻れなくなるのを防ぐ）。
// 枠が包んでいない所（ブックの画面に出した部品など）の名乗りも数えない。
// コンテンツエリアの全部を覆う名乗り（useControlCenterCover）も同じ形で、枠は useControlCenterCovered() で読み、フッタフレームを暗くして押せなくする
import { createContext, type ReactNode, useContext, useEffect, useId } from "react"
import { usePluginState, useUpdatePluginState } from "../../../ui/plugin-state-hooks"
import { NO_SCREEN } from "../../../ui/screen-context"
import { useScreenHere } from "../../../ui/screen-hooks"
import { kit } from "../kit"
import { COVERERS, MAXIMIZERS } from "./maximize-state"

// 中身が見えているか（包まなければ見えている）
const Shown = createContext(true)
// コントロールセンターの枠が包んだ中身か（包まなければ違う）
const InControlCenter = createContext(false)

// 枠が中身を包み、見えているか（shown）を知らせる。見えていない中身の名乗りは数えない
export function ControlCenterMaximizeScope({ shown, children }: { shown: boolean; children: ReactNode }) {
  return (
    <InControlCenter.Provider value={true}>
      <Shown.Provider value={shown}>{children}</Shown.Provider>
    </InControlCenter.Provider>
  )
}

// 描いたまま隠す所（重ねて下に隠すペイン・畳んだ所など）を包み、見えているか（shown）を知らせる。外の枠が隠していれば、shown が true でも隠れている。
// 隠れた中身は、アンカーも画面区画も名乗らない（操作と読み上げは、使う側が inert で止める）
export function HiddenPaneScope({ shown, children }: { shown: boolean; children: ReactNode }) {
  const outer = useContext(Shown)
  return <Shown.Provider value={outer && shown}>{children}</Shown.Provider>
}

// 画面いっぱいを使っている間 active を true にする（枠が退く）。
// 見えていない中身と、コントロールセンターの枠の外の名乗りは数えない
export function useControlCenterMaximize(active: boolean): void {
  useClaim(MAXIMIZERS, active)
}

// コンテンツエリアの全部を覆っている間 active を true にする（枠がフッタフレームを暗くして押せなくする）。
// 見えていない中身と、コントロールセンターの枠の外の名乗りは数えない
export function useControlCenterCover(active: boolean): void {
  useClaim(COVERERS, active)
}

// 名乗りの並び state に、枠の中で見えていて active の間だけ自分の id を入れておく
function useClaim(state: typeof MAXIMIZERS | typeof COVERERS, active: boolean): void {
  const shown = useContext(Shown)
  const inside = useContext(InControlCenter)
  const on = active && shown && inside
  const id = useId()
  const update = useUpdatePluginState(kit, state)
  useEffect(() => {
    if (!on) return
    update(now => [...now.filter(x => x !== id), id])
    return () => update(now => now.filter(x => x !== id))
  }, [on, id, update])
}

// コンテンツエリアの中身が今見えているか（コントロールセンターが見えていて、コンテンツエリアにこの中身を出している。
// 描いたまま隠している中身は false。コンテンツエリアの外で呼べば、描かれているスクリーンが見えているか。
// 外のプラグインが、自分の画面が隠れている時だけ知らせを出すのに使う）
export function useContentAreaShown(): boolean {
  const here = useScreenHere()
  const shown = useContext(Shown)
  return shown && here !== NO_SCREEN && here.shown
}

// 枠や HiddenPaneScope が描いたまま隠している中身の中でないか（包まれていなければ true）。隠した中身の物にスタンド（伝言の吹き出しなど）を立てないのに使う
// （隠した中身も大きさを持ったまま後ろに描かれているので、測ると見えている中身の上に立ってしまう）
export const useFrameShown = (): boolean => useContext(Shown)

// 画面いっぱいを使っている物があるか（枠が退くか）
export const useControlCenterMaximized = (): boolean => usePluginState(kit, MAXIMIZERS).length > 0
// コンテンツエリアの全部を覆っている物があるか（フッタフレームを暗くして押せなくするか）
export const useControlCenterCovered = (): boolean => usePluginState(kit, COVERERS).length > 0
