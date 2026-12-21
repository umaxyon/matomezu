// 同梱画像の形の見た目
import { definePluginUi } from "../../../plugin-api/ui"
import { BUNDLED_IMAGE_PLUGIN, PICTURE } from "."
import { PictureView } from "./PictureView"

export const BUNDLED_IMAGE_UI = definePluginUi(BUNDLED_IMAGE_PLUGIN, {
  items: {
    [PICTURE.id]: {
      view: PictureView,
      icon: (
        <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor">
          <rect x="2" y="3" width="20" height="18" rx="2" />
          <path d="M2 17l6-6 4 4 4-6 6 8" />
        </svg>
      ),
    },
  },
})
