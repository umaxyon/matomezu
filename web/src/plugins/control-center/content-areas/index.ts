// コントロールセンターのコンテンツエリアの画面を替えるコマンドとキー（郵便箱 M・書庫 B・プロジェクト P）。
// 利用者パネルの画面のボタンと同じ事をする。コントロールセンターがカレントスクリーンの間だけ出す（キーの範囲は screen なので、ステージを並べるスクリーンでは効かない。テキストFormの中では、文字のキーはテキストFormに任せる）。
// 右プレスメニューの右プレスボタンには、どこからでもコントロールセンターへ移ってその画面にするコマンドを別に置く（キー M・B・P は、ほかのスクリーンで効かせないため、コントロールセンターでだけ出すコマンドに付ける）
import type { ScreenCommandContext } from "../../../plugin-api"
import { CONTENT_AREA, CONTROL_CENTER_SCREEN } from "../control-center"
import { kit } from "../kit"
import { DEVELOPER_LOG_AREA, LIBRARY_AREA, MAILBOX_AREA, PROJECTS_AREA } from "../slots"

// コンテンツエリアを、画面 area（スロット content-areas に置いたウィジェットの id）に替えるコマンド（visitors はビジターの窓にも出すか。shown は、出すかを設定で決める物だけが渡す）
const showArea = <I extends string>(
  id: I,
  title: "Show mailbox" | "Show library" | "Show projects" | "Show execution log",
  area: string,
  visitors: boolean,
  shown: (settings: ScreenCommandContext["settings"]) => boolean = () => true,
) =>
  kit.defineScreenCommand({
    id,
    title,
    shownToVisitors: visitors,
    run: (_ctx, a) => a.updatePluginState(CONTENT_AREA, () => area),
    when: ctx => ctx.screen.def === CONTROL_CENTER_SCREEN.id && shown(ctx.settings),
    active: ctx => ctx.pluginState(CONTENT_AREA) === area,
  })

export const MAILBOX_AREA_SHOW = showArea("mailbox-area-show", "Show mailbox", MAILBOX_AREA, false)
export const LIBRARY_AREA_SHOW = showArea("library-area-show", "Show library", LIBRARY_AREA, true)
export const PROJECTS_AREA_SHOW = showArea("projects-area-show", "Show projects", PROJECTS_AREA, true)
// 実行ログは、利用者の設定で入れている間だけ出す（コマンドが出ない間は、利用者パネルのボタンも画面も出ない）
export const DEVELOPER_LOG_AREA_SHOW = showArea(
  "developer-log-area-show",
  "Show execution log",
  DEVELOPER_LOG_AREA,
  false,
  settings => settings["@matomezu/base:developer-log"] === true,
)

// どこからでも、コントロールセンターをカレントスクリーンにして、そのコンテンツエリアを画面 area にするコマンド（右プレスメニューの右プレスボタンに置く）。
// コントロールセンターは閉じられない（窓を開いたときから開いているスクリーンの最後の 1 枚）ので、いつも出す。押された状態は、コントロールセンターでその画面を出している間
const goToArea = <I extends string>(
  id: I,
  title: "Open mailbox in control center" | "Open library in control center" | "Open projects in control center",
  area: string,
  visitors: boolean,
) =>
  kit.defineScreenCommand({
    id,
    title,
    shownToVisitors: visitors,
    run: (_ctx, a) => {
      a.updatePluginState(CONTENT_AREA, () => area, { screenDef: CONTROL_CENTER_SCREEN.id })
      a.showScreen(CONTROL_CENTER_SCREEN.id)
    },
    when: () => true,
    active: ctx => ctx.screen.def === CONTROL_CENTER_SCREEN.id && ctx.pluginState(CONTENT_AREA) === area,
  })

export const MAILBOX_AREA_GO = goToArea("mailbox-area-go", "Open mailbox in control center", MAILBOX_AREA, false)
export const LIBRARY_AREA_GO = goToArea("library-area-go", "Open library in control center", LIBRARY_AREA, true)
export const PROJECTS_AREA_GO = goToArea("projects-area-go", "Open projects in control center", PROJECTS_AREA, true)

export const CONTENT_AREA_COMMANDS = [
  MAILBOX_AREA_SHOW,
  LIBRARY_AREA_SHOW,
  PROJECTS_AREA_SHOW,
  DEVELOPER_LOG_AREA_SHOW,
  MAILBOX_AREA_GO,
  LIBRARY_AREA_GO,
  PROJECTS_AREA_GO,
] as const

export const CONTENT_AREA_KEYS = [
  kit.defineKey({ id: "mailbox-area-show-m", key: "M", command: MAILBOX_AREA_SHOW.id, scope: "screen" }),
  kit.defineKey({ id: "library-area-show-b", key: "B", command: LIBRARY_AREA_SHOW.id, scope: "screen" }),
  kit.defineKey({ id: "projects-area-show-p", key: "P", command: PROJECTS_AREA_SHOW.id, scope: "screen" }),
]
