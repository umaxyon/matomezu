// 開き方の案内と、ビジターの窓が多すぎるときの案内を、根に置くウィジェットに結ぶ
import { defineWidget } from "../../../ui/layout"
import { kit } from "../kit"
import { OpenGuide, TooManyWindows } from "./OpenGuide"

export const OPEN_GUIDE = defineWidget({ id: kit.name("open-guide"), slots: ["root"], view: OpenGuide })
export const TOO_MANY_WINDOWS = defineWidget({
  id: kit.name("too-many-windows"),
  slots: ["root"],
  view: TooManyWindows,
})
