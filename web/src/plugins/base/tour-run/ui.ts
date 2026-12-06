// ツアーの置き場のウィジェット: 根に置き、見せているツアーを描く。始めるフックと終わりを知るフックも出す
import { defineWidget } from "../../../ui/layout"
import { kit } from "../kit"
import { TourHost } from "./TourHost"

export const TOUR_HOST = defineWidget({ id: kit.name("tour-host"), slots: ["root"], view: TourHost })
export { useStartTour } from "./hooks"
