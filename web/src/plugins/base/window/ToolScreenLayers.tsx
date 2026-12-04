// 道具を使うスクリーン（定義に tools を書いた物）の中身を、アンカーの表と物の角に出す物の表で包み、スクリーンのレイヤー（鳥の道具・スタンドなど）を重ねる
// （ステージのビューが開いたブックのレイヤーを包むのと同じ）。道具を使わないスクリーンは包まない
import { type ComponentType, type ReactNode, useMemo } from "react"
import { NO_STAGE } from "../../../core/stage"
import type { OpenedScreen } from "../../../core/window"
import { Slot } from "../../../ui/Slot"
import { useInstance, useMatomezuState } from "../../../ui/store-context"
import { CornersProvider } from "../corner-status/corner"
import { AnchorsProvider } from "../stand/anchors"
import { SCREEN_LAYERS } from "./slots"
import styles from "./ToolScreenLayers.module.css"

// 開いたスクリーン screen を描く ScreenView に渡す around（道具を使わなければ undefined。screen が同じ間は同じコンポーネント）。
// closed は、もう閉じたスクリーンを描き続けるときの閉じたときの値（閉じても包みを外さず、中身を描き直さない）
export function useToolScreenAround(
  screen: string,
  closed: OpenedScreen | undefined,
): ComponentType<{ children: ReactNode }> | undefined {
  const catalog = useInstance().catalog.core
  const usesTools = useMatomezuState(s => {
    const def = s.window.screens.find(x => x.id === screen)?.def ?? closed?.def
    return def !== undefined && catalog.screens.get(def)?.tools !== undefined
  })
  const around = useMemo(
    () =>
      function ToolScreen({ children }: { children: ReactNode }) {
        return (
          <AnchorsProvider place={{ stage: NO_STAGE, screen }}>
            <CornersProvider>
              <div className={styles.content}>{children}</div>
              <div className={styles.layers}>
                <Slot name={SCREEN_LAYERS} props={{}} />
              </div>
            </CornersProvider>
          </AnchorsProvider>
        )
      },
    [screen],
  )
  return usesTools ? around : undefined
}
