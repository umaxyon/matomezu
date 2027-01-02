// デスクトップ版に共通の打ち方: 画面（tool/screen.ts）に開いたアプリの窓に打つ。違う所は Window に書く
import { join } from "node:path"
import type { OS } from "../tool/place"
import type { Screen } from "../tool/screen"
import type { Hands, Place } from "./program"

export interface Window {
  on: (typeof OS)[] // 押す場所を用意した OS
  title?: string // 窓の題（exe とともに Input の arrange に渡す）
  exe?(): string
  // 起動してから文を打てるまでの操作。again は、開き直した窓か
  opened(screen: Screen, place: Place, again: boolean): Promise<void>
  stays?: boolean // Windows で、窓を閉じても裏に残るか
  // 窓を閉じる知らせのあとに出る問いに答える
  closing?(screen: Screen): Promise<void>
  permit?(screen: Screen): Promise<void> // 許可の問いに許すと答える。無ければ Enter
  compact?: string[] // Hands の compact
}

export function handsIn(screen: Screen, w: Window): Hands {
  let ready = false
  let again = false
  let shots = 0
  return {
    type: async (place, text) => {
      if (!ready) {
        if (w.title && w.exe) await screen.arrange?.(w.title, w.exe())
        await w.opened(screen, place, again)
      }
      ready = true
      await screen.settled()
      await screen.type(text)
      await screen.key("enter")
    },
    // 窓の字は読めないので、返事が出て落ち着いた所の写しを残す（人があとで見る）
    shows: async place => {
      await screen.settled()
      screen.save(join(place.dir, "window.png"))
    },
    quit: async () => {
      await screen.settled()
      await screen.close(w.stays)
      await w.closing?.(screen)
      ready = false
      again = true
    },
    permit: async place => {
      // 印は、問いが窓に出るより先に付く
      await Bun.sleep(3_000)
      await screen.settled()
      screen.save(join(place.dir, "window-permit.png"))
      await (w.permit ? w.permit(screen) : screen.key("enter"))
    },
    dismiss: () => screen.key("escape"),
    ...(w.compact ? { compact: w.compact } : {}),
    screen: async place => {
      const file = join(place.dir, `window-${++shots}.png`)
      screen.save(file)
      return `画面の写し: ${file}\n`
    },
  }
}
