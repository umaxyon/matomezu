// 使い方の ?（丸の中の ?）: 使い方のツアーの一覧を開くコマンドのアイコン HELP_ICON と、ボタンに置く HelpIcon（同じ形）
import { icon, LineIcon } from "./icon"

const HELP = (
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6" />
    <circle cx="12" cy="17" r=".6" />
  </>
)

export const HELP_ICON = icon(HELP)

export const HelpIcon = ({ size = 16 }: { size?: number }) => <LineIcon size={size}>{HELP}</LineIcon>
