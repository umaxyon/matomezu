// ネットワークのプラグイン: マシンごとの matomezu のホストどうしをつなぐ。利用者の設定の項目（ほかのホストとつなぐか・ホスト名）を持ち、
// 常駐がその設定でホストどうしの入口を開け閉めする（internal/server/hosts.go）
import { defineBuiltin } from "../../plugin-api/builtin"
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
import { kit } from "./kit"
import {
  PAIRED_HOST,
  PAIRED_HOST_ADD,
  PAIRED_HOST_CONNECTED_MARK,
  PAIRED_HOST_LISTED_SET,
  PAIRED_HOST_RALLY_LIMIT_SET,
  PAIRED_HOST_RECEIVER_PAYLOADS_SET,
  PAIRED_HOST_REMOVE,
  PAIRED_HOST_REQUESTS_SET,
  PAIRING_ACCEPT,
  PAIRING_DECLINE,
  PAIRING_REQUEST,
  PAIRING_REQUEST_ADD,
} from "./pairing"
import { CONNECT_HOSTS, HOST_NAME, LAN_SCREEN, LISTED_WORKROOMS_SETTING } from "./settings"

export {
  AS_USER_DIALOG,
  PAIRED_HOST_INFO_DIALOG,
  PAIRING_DIALOG,
  PAIRING_REQUEST_DIALOG,
  PORT_REPICK_DIALOG,
  UNPAIR_DIALOG,
} from "./dialogs"
export { PAIRED_HOST, PAIRING_REQUEST, type PairedHost, type PairingRequest } from "./pairing"
export { CONNECT_HOSTS, HOST_NAME, LAN_SCREEN, LISTED_WORKROOMS_SETTING } from "./settings"

export const NETWORK_PLUGIN = defineBuiltin(
  kit.plugin({
    userSettings: [HOST_NAME, CONNECT_HOSTS, LISTED_WORKROOMS_SETTING, LAN_SCREEN],
    subjects: [PAIRED_HOST, PAIRING_REQUEST],
    actions: [
      PAIRING_REQUEST_ADD,
      PAIRING_ACCEPT,
      PAIRING_DECLINE,
      PAIRED_HOST_ADD,
      PAIRED_HOST_REMOVE,
      PAIRED_HOST_CONNECTED_MARK,
      PAIRED_HOST_REQUESTS_SET,
      PAIRED_HOST_LISTED_SET,
      PAIRED_HOST_RECEIVER_PAYLOADS_SET,
      PAIRED_HOST_RALLY_LIMIT_SET,
    ],
    dialogs: [
      PORT_REPICK_DIALOG,
      PAIRING_DIALOG,
      PAIRING_REQUEST_DIALOG,
      UNPAIR_DIALOG,
      AS_USER_DIALOG,
      ACCEPT_RECEIVER_PAYLOADS_DIALOG,
      PAIRED_HOST_INFO_DIALOG,
      CLEAN_UP_HOSTS_DIALOG,
      HELD_MESSAGES_DIALOG,
      BROWSER_CODE_DIALOG,
      BROWSERS_IN_USE_DIALOG,
    ],
  }),
)

declare module "../../core/catalog" {
  interface MessageTable extends Readonly<typeof kit.messages> {}
  interface SubjectTable {
    "@matomezu/network:paired-host": typeof PAIRED_HOST
    "@matomezu/network:pairing-request": typeof PAIRING_REQUEST
  }
  interface ActionTable {
    "@matomezu/network:pairing-request-add": typeof PAIRING_REQUEST_ADD
    "@matomezu/network:pairing-accept": typeof PAIRING_ACCEPT
    "@matomezu/network:pairing-decline": typeof PAIRING_DECLINE
    "@matomezu/network:paired-host-add": typeof PAIRED_HOST_ADD
    "@matomezu/network:paired-host-remove": typeof PAIRED_HOST_REMOVE
    "@matomezu/network:paired-host-connected-mark": typeof PAIRED_HOST_CONNECTED_MARK
    "@matomezu/network:paired-host-requests-set": typeof PAIRED_HOST_REQUESTS_SET
    "@matomezu/network:paired-host-listed-set": typeof PAIRED_HOST_LISTED_SET
    "@matomezu/network:paired-host-receiver-payloads-set": typeof PAIRED_HOST_RECEIVER_PAYLOADS_SET
    "@matomezu/network:paired-host-rally-limit-set": typeof PAIRED_HOST_RALLY_LIMIT_SET
  }
  interface DialogTable {
    "@matomezu/network:port-repick": typeof PORT_REPICK_DIALOG
    "@matomezu/network:pairing": typeof PAIRING_DIALOG
    "@matomezu/network:pairing-request": typeof PAIRING_REQUEST_DIALOG
    "@matomezu/network:unpair": typeof UNPAIR_DIALOG
    "@matomezu/network:as-user": typeof AS_USER_DIALOG
    "@matomezu/network:accept-receiver-payloads": typeof ACCEPT_RECEIVER_PAYLOADS_DIALOG
    "@matomezu/network:paired-host-info": typeof PAIRED_HOST_INFO_DIALOG
    "@matomezu/network:clean-up-hosts": typeof CLEAN_UP_HOSTS_DIALOG
    "@matomezu/network:browser-code": typeof BROWSER_CODE_DIALOG
    "@matomezu/network:browsers-in-use": typeof BROWSERS_IN_USE_DIALOG
    "@matomezu/network:held-messages": typeof HELD_MESSAGES_DIALOG
  }
  interface UserSettingTable {
    "@matomezu/network:connect-hosts": typeof CONNECT_HOSTS
    "@matomezu/network:host-name": typeof HOST_NAME
    "@matomezu/network:listed-workrooms": typeof LISTED_WORKROOMS_SETTING
    "@matomezu/network:lan-screen": typeof LAN_SCREEN
  }
}
