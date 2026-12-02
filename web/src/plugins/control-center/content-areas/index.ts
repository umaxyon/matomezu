// コントロールセンターのコンテンツエリアの画面を替えるコマンドとキー（郵便箱 M・書庫 B・プロジェクト P）。
// 利用者パネルの画面のボタンと同じ事をする。コントロールセンターがカレントスクリーンの間だけ出す（キーの範囲は screen なので、ステージを並べるスクリーンでは効かない。テキストFormの中では、文字のキーはテキストFormに任せる）
import { CONTENT_AREA, CONTROL_CENTER_SCREEN } from "../control-center"
import { kit } from "../kit"
import { LIBRARY_AREA, MAILBOX_AREA, PROJECTS_AREA } from "../slots"

// コンテンツエリアを、画面 area（スロット content-areas に置いたウィジェットの id）に替えるコマンド（visitors はビジターの窓にも出すか）
const showArea = <I extends string>(
  id: I,
  title: "Show mailbox" | "Show library" | "Show projects",
  area: string,
  visitors: boolean,
) =>
  kit.defineScreenCommand({
    id,
    title,
    shownToVisitors: visitors,
    run: (_ctx, a) => a.updatePluginState(CONTENT_AREA, () => area),
    when: ctx => ctx.screen.def === CONTROL_CENTER_SCREEN.id,
    active: ctx => ctx.pluginState(CONTENT_AREA) === area,
  })

export const MAILBOX_AREA_SHOW = showArea("mailbox-area-show", "Show mailbox", MAILBOX_AREA, false)
export const LIBRARY_AREA_SHOW = showArea("library-area-show", "Show library", LIBRARY_AREA, true)
export const PROJECTS_AREA_SHOW = showArea("projects-area-show", "Show projects", PROJECTS_AREA, true)

export const CONTENT_AREA_COMMANDS = [MAILBOX_AREA_SHOW, LIBRARY_AREA_SHOW, PROJECTS_AREA_SHOW] as const

export const CONTENT_AREA_KEYS = [
  kit.defineKey({ id: "mailbox-area-show-m", key: "M", command: MAILBOX_AREA_SHOW.id, scope: "screen" }),
  kit.defineKey({ id: "library-area-show-b", key: "B", command: LIBRARY_AREA_SHOW.id, scope: "screen" }),
  kit.defineKey({ id: "projects-area-show-p", key: "P", command: PROJECTS_AREA_SHOW.id, scope: "screen" }),
]
