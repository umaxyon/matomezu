// 使い方のツアーの絵: コントロールセンターが足した列挙 tour-picture の値に結ぶ絵（開いた右プレスメニューのスクリーンショット。スキンの明暗で描き分ける）
import { useMessages } from "../../../plugin-api/ui"
import { TourPicture } from "../../base/ui"
import { kit } from "../kit"
import { RIGHT_PRESS_PICTURE } from "../usage-tour"
import rightPressDark from "./images/tour-right-press-dark.png"
import rightPressLight from "./images/tour-right-press-light.png"

function RightPressPicture() {
  const t = useMessages(kit)
  return <TourPicture light={rightPressLight} dark={rightPressDark} alt={t(RIGHT_PRESS_PICTURE.title)} />
}

export const TOUR_PICTURES = { [RIGHT_PRESS_PICTURE.id]: <RightPressPicture /> }
