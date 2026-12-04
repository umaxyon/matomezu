// 絵文字のプラグインの線画のアイコン（色は currentColor）
import { LineIcon } from "../base/ui"

// 絵文字のボタンの笑顔: 丸と目と口
export const SmileIcon = () => (
  <LineIcon size={14}>
    <circle cx="12" cy="12" r="9.2" />
    <circle cx="8.9" cy="9.8" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="15.1" cy="9.8" r="0.9" fill="currentColor" stroke="none" />
    <path d="M8.2 14.2c.9 1.4 2.2 2.1 3.8 2.1s2.9-.7 3.8-2.1" />
  </LineIcon>
)
