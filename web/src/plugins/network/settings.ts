// ネットワークの利用者の設定の項目: ほかのホストとつなぐか（入なら常駐がホストどうしの入口を開く）とホスト名（無ければ OS のホスト名）と、
// LAN のほかのマシンのブラウザから画面を使うか（入なら常駐が LAN の画面の入口を開く）。
// どれも常駐が role で引き、利用者だけが変える（よそからの文に操られた AI が変えないよう）
import { z } from "zod"
import { kit } from "./kit"

export const CONNECT_HOSTS = kit.defineSetting({
  id: "connect-hosts",
  title: "Connect with other hosts",
  help: kit.message(
    "Connect with the matomezu of other machines you paired with. Without it, you cannot talk with the workrooms of those hosts",
  ),
  schema: z.boolean(),
  default: false,
  role: "connect-hosts",
  userOnly: true,
})

export const LAN_SCREEN = kit.defineSetting({
  id: "lan-screen",
  title: "Use from other machines",
  help: kit.message("Let browsers on other machines in the LAN open this matomezu"),
  schema: z.boolean(),
  default: false,
  role: "lan-screen",
  userOnly: true,
})

export const HOST_NAME = kit.defineSetting({
  id: "host-name",
  title: "Host name",
  help: kit.message("Other hosts show this host as user name@host name"),
  schema: z.string().max(40),
  role: "host-name",
  userOnly: true,
})
