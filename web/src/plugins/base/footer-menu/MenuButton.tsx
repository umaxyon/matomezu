// フッタメニューの、コマンド 1 つのボタン: アイコンが無ければ名前を出し、押されている状態はコマンドの active、押せるかは enabled。
// 項目を選んだらフッタメニューを下げる（続けて押す物は keepsOpen を書く）
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import { type MenuCommandId, type MenuItem, menuCommands } from "../../../ui/layout"
import { NO_MENU_COMMAND, useMenuCommand } from "../../../ui/menu"
import { useUiCatalog } from "../../../ui/store-context"
import { kit } from "../kit"
import { FooterMenuButton } from "../utils/FooterMenuButton"
import { useCloseFooterMenu } from "./footer-menu-context"

export function MenuButton({
  id,
  align,
  keepsOpen = false,
}: {
  id: MenuCommandId
  align?: "end" | "start"
  keepsOpen?: boolean
}) {
  const command = useCommand(id)
  const icon = useUiCatalog().commandIcons.get(id)
  const close = useCloseFooterMenu()
  const t = useMessages(kit)
  const label = t(command.title)
  return (
    <FooterMenuButton
      label={label}
      command={id}
      {...(align ? { align } : {})}
      pressed={command.active}
      disabled={!command.enabled}
      onClick={() => {
        command.run()
        if (!keepsOpen) close?.()
      }}
    >
      {icon ?? label}
    </FooterMenuButton>
  )
}

// 項目 1 つ。切り替えなら出ているコマンドを出し、どれも出ていなければ描かない
export function MenuEntry({ item, align }: { item: MenuItem; align?: "end" | "start" }) {
  const id = useMenuCommand(item)
  return id === NO_MENU_COMMAND ? null : (
    <MenuButton key={menuCommands(item).join(" ")} id={id} {...(align ? { align } : {})} />
  )
}
