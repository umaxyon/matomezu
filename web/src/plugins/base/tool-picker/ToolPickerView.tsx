// 右プレスメニューのビュー（ウィジェット tool-picker）: 右プレスメニューを開ける所（ステージか、ステージを並べないスクリーン。store/picker.ts）で右ボタンを押し続けると、押している間はポインタの周りに輪が満ちていき、
// 利用者の設定の長押しの時間（hold.ts）で、その所の道具の組の道具（その所には無い道具を除く）のアイコンを、ポインタを真ん中にした輪に並べて出す（store/picker.ts）。
// 押し続けている間に MOVE_SLOP より動いたら取り消す。長押しで出したら、右クリックのメニューは出さない（右クリックのメニューと右プレスメニューは、片方を開くともう片方を閉じる）。Space（コマンド tool-picker）でも開く。
// 出ている間は画面に薄い幕を掛けてほかの操作を止める。アイコンを押すとその道具にして閉じる。
// 輪の下側には、UI マッピングの pickerMenu の右プレスボタンを同じ丸で並べる（押すと閉じてからそのコマンドを行う。置き方は layout.ts）。
// 道具を並べない所（郵便・書庫の画面、ページを開いていないステージ、印刷プレビューのステージ）でも、右プレスボタンが出ていれば、ボタンだけをポインタの下に並べて開く。
// アイコンの外を押す・閉じるキー（tool-picker-close。既定は Escape と Space）・並びから離れる・窓の大きさが変わる・窓から焦点が外れると、何もせずに閉じる。
// アイコンはポインタの位置から回りながら広がり、乗ると輪の外側に名前を出す（tipSide）。輪の上（入らなければ下）には、ミニマップ（base/minimap の MinimapView）と、
// その下に拡大縮小の帯（base/zoom の ZoomBar）を一緒に出し、少し遅れて浮かび上がらせる（紙が収まっていても出す。ミニマップを出さないステージ（base/minimap の minimapShown）と、入らないときは出さない。置き方は layout.ts）。
// 離れたかはアイコンとミニマップを合わせた枠から測る（ボタンを押している間は、離れても閉じない。四角をドラッグするため）。押し続けの途中の様子と最後のポインタの位置だけはビューに持つ
import type { ReactNode } from "react"
import { createPortal } from "react-dom"
import { openedAt } from "../../../store/dialogs"
import { ActsOnScope } from "../../../ui/scope"
import { useMatomezuState } from "../../../ui/store-context"
import { dialogOpen, Ring, useLongPress } from "./LongPress"
import { Picker } from "./OpenedPicker"

export function ToolPickerView() {
  const { last, ring, holdMs } = useLongPress()
  return (
    <>
      {ring && <InDialog>{<Ring at={ring} holdMs={holdMs} />}</InDialog>}
      <PickerScope>
        <InDialog>
          <Picker last={last} />
        </InDialog>
      </PickerScope>
    </>
  )
}

// ダイアログが開いていれば、その枠の中に描く（モーダルのダイアログの外は、その下になって押せない）
function InDialog({ children }: { children: ReactNode }) {
  const open = useMatomezuState(s => s.dialog !== null)
  const host = open ? dialogOpen() : null
  return host ? createPortal(children, host) : children
}

// 右プレスメニューを開いた所（ステージか、ステージを並べないスクリーン）を、中の物の操作の向け先にする（開いていなければ、窓のまま）
function PickerScope({ children }: { children: ReactNode }) {
  const opened = useMatomezuState(s => (s.picker ? openedAt(s.picker) : undefined))
  return opened === undefined ? children : <ActsOnScope at={opened}>{children}</ActsOnScope>
}
