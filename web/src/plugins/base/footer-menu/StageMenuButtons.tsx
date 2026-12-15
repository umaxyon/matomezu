// ステージのメニューのボタン（ウィジェット stage-menu-buttons）: UI マッピングのメニュー stage-menu の項目を横に並べる。項目はコマンドを呼び、フッタメニューを下げる
import { menuCommands } from "../../../ui/layout"
import { useMenu } from "../../../ui/menu"
import styles from "../utils/FooterMenuButtons.module.css"
import { MenuEntry } from "./MenuButton"
import { STAGE_MENU } from "./menu"

export function StageMenuButtons() {
  const items = useMenu(STAGE_MENU)
  return (
    <div className={styles.buttons}>
      {items.map(item => (
        <MenuEntry key={menuCommands(item).join(" ")} item={item} />
      ))}
    </div>
  )
}
