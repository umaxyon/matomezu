// 鳥ツールのアイコン（24 の四角の中に描く線）
import { icon } from "../utils/icon"
import { BIRD_TOOL } from "./tell"

export const BIRD_TOOL_ICONS = {
  [BIRD_TOOL.id]: icon(
    <g>
      <path d="M4 14c2.5 0 4.5-1.2 5.5-3.5L11 7a3 3 0 0 1 5.6.4l2.9.8-2.6 1.3c-.4 4.6-3.8 8-8.4 8.5H4z" />
      <path d="M9 18l-1.5 3M12.5 17.5l.5 3.5" />
      <circle cx="14.2" cy="8" r=".6" />
    </g>,
  ),
}
