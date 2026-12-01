// ネットワークのプラグインの見た目: 設定カテゴリ「ネットワーク」と、ホスト名の項目のビュー、コントロールセンターの「ほかのホスト」の節と詳しい所、
// ペアリングのダイアログ（頼む側・届いた頼み）、ペアリングしたホストの様子のダイアログ、つながらないホストを片付けるダイアログ、届いた頼みのしおりと見張り、別のポートにする確かめ、頼みとして受ける確かめ、レシーバー宛ての 1 通を受ける確かめ、
// ほかのマシンのブラウザから使う項目のビューとコード・使っているブラウザのダイアログ
import { definePluginUi, defineWidget } from "../../plugin-api/ui"
import { defineBookmarks, defineSettingsCategory } from "../base/ui"
import { NETWORK_PLUGIN } from "."
import { AcceptReceiverPayloadsDialog } from "./AcceptReceiverPayloadsDialog"
import { AsUserDialog } from "./AsUserDialog"
import { CleanUpHostsDialog } from "./CleanUpHostsDialog"
import { BELOW_PARTICIPANTS, PICKED_DETAIL } from "./control-center-ids"
import {
  ACCEPT_RECEIVER_PAYLOADS_DIALOG,
  AS_USER_DIALOG,
  BROWSER_CODE_DIALOG,
  BROWSERS_IN_USE_DIALOG,
  CLEAN_UP_HOSTS_DIALOG,
  HELD_MESSAGES_DIALOG,
  PAIRED_HOST_INFO_DIALOG,
  PAIRING_DIALOG,
  PAIRING_REQUEST_DIALOG,
  PORT_REPICK_DIALOG,
  UNPAIR_DIALOG,
} from "./dialogs"
import { HeldMessagesDialog } from "./HeldMessagesDialog"
import { kit } from "./kit"
import { BrowserCodeDialog, BrowsersInUseDialog, LanEntranceSetting } from "./LanEntrance"
import { ConnectHostsSetting, HostNameSetting, ListedWorkroomsSetting, NetworkCategory } from "./NetworkCategory"
import { OtherHosts } from "./OtherHosts"
import { PairedHostDetail } from "./PairedHostDetail"
import { PairedHostInfoDialog } from "./PairedHostInfoDialog"
import { PairingDialog } from "./PairingDialog"
import { PairingRequestBookmarks, PairingRequestDialog, PairingRequestWatch } from "./PairingRequest"
import { PortRepickDialog } from "./PortRepickDialog"
import { PAIRED_HOST } from "./pairing"
import { CONNECT_HOSTS, HOST_NAME, LAN_SCREEN, LISTED_WORKROOMS_SETTING } from "./settings"
import { UnpairDialog } from "./UnpairDialog"

export const NETWORK_CATEGORY = defineSettingsCategory({
  id: kit.name("settings"),
  title: kit.message("Network"),
  settings: [HOST_NAME.id, CONNECT_HOSTS.id, LISTED_WORKROOMS_SETTING.id, LAN_SCREEN.id],
  view: NetworkCategory,
})

export const OTHER_HOSTS = defineWidget({ id: kit.name("other-hosts"), slots: [BELOW_PARTICIPANTS], view: OtherHosts })

export const PAIRED_HOST_DETAIL = defineWidget({
  id: kit.name("paired-host-detail"),
  slots: [PICKED_DETAIL],
  forKind: PAIRED_HOST.id,
  view: PairedHostDetail,
})

export const PAIRING_REQUEST_BOOKMARKS = defineBookmarks({
  id: kit.name("pairing-request-bookmarks"),
  view: PairingRequestBookmarks,
})

export const PAIRING_REQUEST_WATCH = defineWidget({
  id: kit.name("pairing-request-watch"),
  slots: ["root"],
  view: PairingRequestWatch,
})

export const NETWORK_UI = definePluginUi(NETWORK_PLUGIN, {
  userSettingViews: {
    [HOST_NAME.id]: { control: HostNameSetting },
    [CONNECT_HOSTS.id]: { control: ConnectHostsSetting },
    [LAN_SCREEN.id]: { control: LanEntranceSetting },
    [LISTED_WORKROOMS_SETTING.id]: { control: ListedWorkroomsSetting },
  },
  widgets: [NETWORK_CATEGORY, OTHER_HOSTS, PAIRED_HOST_DETAIL, PAIRING_REQUEST_BOOKMARKS, PAIRING_REQUEST_WATCH],
  dialogViews: {
    [PORT_REPICK_DIALOG.id]: PortRepickDialog,
    [PAIRING_DIALOG.id]: PairingDialog,
    [PAIRING_REQUEST_DIALOG.id]: PairingRequestDialog,
    [UNPAIR_DIALOG.id]: UnpairDialog,
    [AS_USER_DIALOG.id]: AsUserDialog,
    [ACCEPT_RECEIVER_PAYLOADS_DIALOG.id]: AcceptReceiverPayloadsDialog,
    [PAIRED_HOST_INFO_DIALOG.id]: PairedHostInfoDialog,
    [CLEAN_UP_HOSTS_DIALOG.id]: CleanUpHostsDialog,
    [HELD_MESSAGES_DIALOG.id]: HeldMessagesDialog,
    [BROWSER_CODE_DIALOG.id]: BrowserCodeDialog,
    [BROWSERS_IN_USE_DIALOG.id]: BrowsersInUseDialog,
  },
})

declare module "../../core/catalog" {
  interface WidgetTable {
    "@matomezu/network:settings": typeof NETWORK_CATEGORY
    "@matomezu/network:other-hosts": typeof OTHER_HOSTS
    "@matomezu/network:paired-host-detail": typeof PAIRED_HOST_DETAIL
    "@matomezu/network:pairing-request-bookmarks": typeof PAIRING_REQUEST_BOOKMARKS
    "@matomezu/network:pairing-request-watch": typeof PAIRING_REQUEST_WATCH
  }
}
