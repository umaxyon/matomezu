// コントロールセンターのプラグイン: ビルトインのコントロールセンター。
// インスタンスのコントロールセンターにすると（createMatomezu の controlCenter: CONTROL_CENTER.id）、ブックの一覧などを変えるアクションを許す
import { defineBuiltin } from "../../plugin-api/builtin"
import {
  CONTENT_AREA_COMMANDS,
  CONTENT_AREA_KEYS,
  type DEVELOPER_LOG_AREA_SHOW,
  type LIBRARY_AREA_GO,
  type LIBRARY_AREA_SHOW,
  type MAILBOX_AREA_GO,
  type MAILBOX_AREA_SHOW,
  type PROJECTS_AREA_GO,
  type PROJECTS_AREA_SHOW,
} from "./content-areas"
import {
  ADMIN_SET_DIALOG,
  CONTENT_AREA,
  CONTROL_CENTER,
  CONTROL_CENTER_SCREEN,
  DEVELOPER_LOG_MAXIMIZED,
  LIBRARY_MAXIMIZED,
  MAILBOX_MAXIMIZED,
  PICKED,
  REFRESH_ASK_DIALOG,
  SESSION_NAME_DIALOG,
  WORKROOM_LEAVE_DIALOG,
  WORKROOM_PALETTE_DIALOG,
} from "./control-center"
import { kit } from "./kit"
import {
  type AREA_TILES_LANDMARK,
  type CONTENT_AREA_LANDMARK,
  CONTROL_CENTER_LANDMARKS,
  type LIBRARY_BUTTON_LANDMARK,
  type MAILBOX_BUTTON_LANDMARK,
  OVERVIEW_TOUR,
  type PARTICIPANTS_LANDMARK,
  type PROJECTS_BUTTON_LANDMARK,
  RIGHT_PRESS_PICTURE,
  type TITLE_TOOLS_LANDMARK,
  type USAGE_TOURS_LANDMARK,
  type WIDE_SEARCH_LANDMARK,
  type WORKROOM_BUTTONS_LANDMARK,
  type WORKROOM_FRAME_LANDMARK,
} from "./usage-tour"

export {
  CONTENT_AREA,
  CONTROL_CENTER,
  CONTROL_CENTER_SCREEN,
} from "./control-center"

export const CONTROL_CENTER_PLUGIN = defineBuiltin(
  kit.plugin({
    controlCenters: [CONTROL_CENTER],
    screens: [CONTROL_CENTER_SCREEN],
    pluginStates: [CONTENT_AREA, PICKED, LIBRARY_MAXIMIZED, MAILBOX_MAXIMIZED, DEVELOPER_LOG_MAXIMIZED],
    dialogs: [
      WORKROOM_LEAVE_DIALOG,
      REFRESH_ASK_DIALOG,
      ADMIN_SET_DIALOG,
      WORKROOM_PALETTE_DIALOG,
      SESSION_NAME_DIALOG,
    ],
    commands: [...CONTENT_AREA_COMMANDS],
    keys: [...CONTENT_AREA_KEYS],
    enumValues: [...CONTROL_CENTER_LANDMARKS, RIGHT_PRESS_PICTURE, OVERVIEW_TOUR],
  }),
)

declare module "../../core/catalog" {
  interface ControlCenterTable {
    "@matomezu/control-center:control-center": typeof CONTROL_CENTER
  }
  interface ScreenTable {
    "@matomezu/control-center:screen": typeof CONTROL_CENTER_SCREEN
  }
  interface PluginStateTable {
    "@matomezu/control-center:content-area": typeof CONTENT_AREA
    "@matomezu/control-center:picked": typeof PICKED
    "@matomezu/control-center:library-maximized": typeof LIBRARY_MAXIMIZED
    "@matomezu/control-center:mailbox-maximized": typeof MAILBOX_MAXIMIZED
    "@matomezu/control-center:developer-log-maximized": typeof DEVELOPER_LOG_MAXIMIZED
  }
  interface CommandTable {
    "@matomezu/control-center:mailbox-area-show": typeof MAILBOX_AREA_SHOW
    "@matomezu/control-center:library-area-show": typeof LIBRARY_AREA_SHOW
    "@matomezu/control-center:projects-area-show": typeof PROJECTS_AREA_SHOW
    "@matomezu/control-center:developer-log-area-show": typeof DEVELOPER_LOG_AREA_SHOW
    "@matomezu/control-center:mailbox-area-go": typeof MAILBOX_AREA_GO
    "@matomezu/control-center:library-area-go": typeof LIBRARY_AREA_GO
    "@matomezu/control-center:projects-area-go": typeof PROJECTS_AREA_GO
  }
  interface DialogTable {
    "@matomezu/control-center:workroom-leave": typeof WORKROOM_LEAVE_DIALOG
    "@matomezu/control-center:refresh-ask": typeof REFRESH_ASK_DIALOG
    "@matomezu/control-center:admin-set": typeof ADMIN_SET_DIALOG
    "@matomezu/control-center:session-name": typeof SESSION_NAME_DIALOG
    "@matomezu/control-center:workroom-palette": typeof WORKROOM_PALETTE_DIALOG
  }
  interface EnumValueTable {
    "@matomezu/control-center:area-tiles": typeof AREA_TILES_LANDMARK
    "@matomezu/control-center:content-area-view": typeof CONTENT_AREA_LANDMARK
    "@matomezu/control-center:participants": typeof PARTICIPANTS_LANDMARK
    "@matomezu/control-center:usage-tours-button": typeof USAGE_TOURS_LANDMARK
    "@matomezu/control-center:title-tools": typeof TITLE_TOOLS_LANDMARK
    "@matomezu/control-center:projects-button": typeof PROJECTS_BUTTON_LANDMARK
    "@matomezu/control-center:mailbox-button": typeof MAILBOX_BUTTON_LANDMARK
    "@matomezu/control-center:library-button": typeof LIBRARY_BUTTON_LANDMARK
    "@matomezu/control-center:wide-search-button": typeof WIDE_SEARCH_LANDMARK
    "@matomezu/control-center:workroom-frame": typeof WORKROOM_FRAME_LANDMARK
    "@matomezu/control-center:workroom-buttons": typeof WORKROOM_BUTTONS_LANDMARK
    "@matomezu/control-center:overview-tour": typeof OVERVIEW_TOUR
    "@matomezu/control-center:right-press-picture": typeof RIGHT_PRESS_PICTURE
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
