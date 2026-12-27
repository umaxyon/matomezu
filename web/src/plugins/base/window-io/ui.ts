// 画面がブラウザの窓に頼む物の見た目の口（base の ui が出す）

import { defineWidget } from "../../../ui/layout"
import { kit } from "../kit"
import { PaneLostBand } from "./PaneLostBand"

export const PANE_LOST_BAND = defineWidget({ id: kit.name("pane-lost-band"), slots: ["root"], view: PaneLostBand })
export { CopyButton } from "./CopyButton"
export { safeFileName } from "./file-name"
export {
  useCanSend,
  useCopied,
  useCopyText,
  useDownloadText,
  useFontsCss,
  useInPane,
  useMatomezuCommand,
  useOpenInNewTab,
  useWindowTitle,
} from "./hooks"
export { UsualBrowserOnly } from "./UsualBrowserOnly"
