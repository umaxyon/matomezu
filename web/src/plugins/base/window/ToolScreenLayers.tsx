// 道具を使うスクリーン（定義に tools を書いた物）の中身を、アンカーの表と物の角に出す物の表で包み、スクリーンのレイヤー（鳥ツール・スタンドなど）を重ねる
// （ステージのビューが開いたブックのレイヤーを包むのと同じ）。道具を使わないスクリーンは包まない
import { type ComponentType, type ReactNode, type RefObject, useMemo, useRef } from "react"
import { NO_CONTENT } from "../../../core/annotation"
import { NO_STAGE } from "../../../core/stage"
import type { OpenedScreen } from "../../../core/window"
import { Slot } from "../../../ui/Slot"
import { useInstance, useMatomezuState } from "../../../ui/store-context"
import { CornersProvider } from "../corner-status/corner"
import { AnchorsProvider, useScreenRootRegionRef } from "../stand/anchor-context"
import { joinRefs } from "../utils/join-refs"
import { screenContentOf } from "./screen-content"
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
  const content = useRef<HTMLDivElement>(null)
  const around = useMemo(
    () =>
      function ToolScreen({ children }: { children: ReactNode }) {
        return (
          <AnchorsProvider place={{ stage: NO_STAGE, screen }} frame={content}>
            <CornersProvider>
              <ToolScreenContent screen={screen} box={content}>
                {children}
              </ToolScreenContent>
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

// 道具を使うスクリーンの中身: そのスクリーンの定義の画面を名乗る一番外の画面区画（囲んだ所を鳥レンジで持つ。
// 中身のビューが自分で画面を名乗れば、囲んだ所はそちらの画面になる）
// （閉じたあとも描き続ける間は、名乗りを外す）
function ToolScreenContent({
  screen,
  box,
  children,
}: {
  screen: string
  box: RefObject<HTMLDivElement | null> // 中身の箱（スタンドの表示領域）
  children: ReactNode
}) {
  const opened = useMatomezuState(s => s.window.screens.find(x => x.id === screen))
  const def = opened?.def ?? ""
  const catalog = useInstance().catalog.core
  // スクリーンはステージから開く物でないので、開いたステージの物は無し
  const folders = useMatomezuState(s => s.folders)
  const screenRef = useScreenRootRegionRef(
    { kind: "screen", id: def },
    { content: screenContentOf(catalog.screens.get(def), opened?.props, { folders, stage: NO_CONTENT }) },
  )
  const region = def === "" ? undefined : screenRef
  const ref = useMemo(() => {
    const hold = (el: HTMLDivElement | null) => {
      box.current = el
    }
    return joinRefs<HTMLDivElement>(hold, ...(region ? [region] : []))
  }, [box, region])
  return (
    <div className={styles.content} ref={ref}>
      {children}
    </div>
  )
}
