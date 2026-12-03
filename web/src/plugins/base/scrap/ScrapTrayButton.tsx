// スクラップトレイを開くボタン（フッタメニューのツールボックスの並びに置く）: 置けるブックを開いているときだけ出し（ツールボックスと同じく、物を置くコマンドを呼べない窓〈ビジターの窓〉では出さない）、
// 押すと、書庫をスクラップトレイ（書庫のシステムフォルダ）で開く（ブックスクリーンの下の行）
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import { useInstance } from "../../../ui/store-context"
import { kit } from "../kit"
import { LIBRARY_SYSTEM_FOLDER_OPEN } from "../library/screen"
import { placesHere } from "../toolbox/toolbox"
import footer from "../utils/FooterMenuButtons.module.css"
import { useScrapFrame } from "./frame"
import { SCRAP_TRAY } from "./scrap"

export function ScrapTrayButton() {
  const t = useMessages(kit)
  const places = placesHere(useInstance())
  const placeable = useScrapFrame() !== null && places
  const open = useCommand(LIBRARY_SYSTEM_FOLDER_OPEN.id, { systemFolder: SCRAP_TRAY.id })
  if (!placeable) return null
  return (
    <button
      type="button"
      className={footer.item}
      aria-label={t("Open the scrap tray")}
      title={t("Open the scrap tray")}
      data-scrap-tray-opener
      disabled={!open.enabled}
      onClick={() => open.run({ systemFolder: SCRAP_TRAY.id })}
    >
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path d="M4 14h4l1.5 2h5l1.5-2h4v5H4z" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <rect
          x="7"
          y="4"
          width="10"
          height="7"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeDasharray="2.5 1.5"
        />
      </svg>
    </button>
  )
}
