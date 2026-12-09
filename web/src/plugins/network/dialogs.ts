// ネットワークのダイアログ
import { kit } from "./kit"
import { PAIRED_HOST, PAIRING_REQUEST } from "./pairing"

// 覚えたポートがほかに使われているとき、別のポートで開き直すかの確かめ（閉じたら、設定の「ネットワーク」に戻る）。入口 entrance は、ホストどうしの入口（hosts）か LAN の画面の入口（lan）
export const PORT_REPICK_DIALOG = kit.defineDialogWith<{ entrance: "hosts" | "lan" }>()({
  id: "port-repick",
  title: "Use another port",
})

// ホストをつなぐ（このホストからペアリングを頼む）: 見つかったホストか、手で入れた待ち受けアドレスを選び、接続確認コードを見せて相手の答えを待つ
export const PAIRING_DIALOG = kit.defineDialog({ id: "pairing", title: "Pair with a host" })

// ほかのホストから届いたペアリングの頼み（しおりから開く）: 頼み request（レコードの id）の中身と接続確認コード、断る・受け入れる
export const PAIRING_REQUEST_DIALOG = kit.defineDialogWith<{ request: string }>()({
  id: "pairing-request",
  title: "A pairing request arrived from another host",
  content: a => ({ kind: PAIRING_REQUEST.id, id: a.request }),
})

// ペアリングを解く確かめ（詳しい所の右下のアイコンから開く）: ペアリングしたホスト pairedHost（レコードの id）
export const UNPAIR_DIALOG = kit.defineDialogWith<{ pairedHost: string }>()({
  id: "unpair",
  title: "Unpair",
  content: a => ({ kind: PAIRED_HOST.id, id: a.pairedHost }),
})

// ペアリングしたホスト pairedHost（レコードの id）からの頼みを、利用者の頼みとして受けるようにする確かめ（詳しい所の「〈ホスト〉から届いた指示」でユーザーを選ぶと開く）
export const AS_USER_DIALOG = kit.defineDialogWith<{ pairedHost: string }>()({
  id: "as-user",
  title: "Treat as the user's instructions",
  content: a => ({ kind: PAIRED_HOST.id, id: a.pairedHost }),
})

// ペアリングしたホスト pairedHost（レコードの id）のプラグインメッセージを許可する確かめ（詳しい所の「プラグインメッセージを許可する」で「はい」を選ぶと開く）
export const ACCEPT_RECEIVER_PAYLOADS_DIALOG = kit.defineDialogWith<{ pairedHost: string }>()({
  id: "accept-receiver-payloads",
  title: "Allow plugin messages from this host",
  content: a => ({ kind: PAIRED_HOST.id, id: a.pairedHost }),
})

// ペアリングしたホスト pairedHost（レコードの id）の様子: 待ち受けアドレス・鍵の印・最後につながった時刻（詳しい所の歯車から開く）
export const PAIRED_HOST_INFO_DIALOG = kit.defineDialogWith<{ pairedHost: string }>()({
  id: "paired-host-info",
  title: "About this host",
  content: a => ({ kind: PAIRED_HOST.id, id: a.pairedHost }),
})

// 未配達のメッセージ（「ほかのホスト」の行の封筒から開く）: ペアリングしたホスト pairedHost（レコードの id）への未配達のメッセージの一覧と、1 通ずつ捨てる
export const HELD_MESSAGES_DIALOG = kit.defineDialogWith<{ pairedHost: string }>()({
  id: "held-messages",
  title: "Undelivered messages",
  content: a => ({ kind: PAIRED_HOST.id, id: a.pairedHost }),
})

// ほかのマシンで開く（設定の「ほかのマシンで開く」の［コードを出す］から開く）: 開くアドレスと、画面コード
export const BROWSER_CODE_DIALOG = kit.defineDialog({ id: "browser-code", title: "Open on another machine" })

// 使っているブラウザ（設定の「使っているブラウザ」の［一覧］から開く）: 画面 cookie を持つブラウザの一覧と取り消し
export const BROWSERS_IN_USE_DIALOG = kit.defineDialog({ id: "browsers-in-use", title: "Browsers in use" })

// つながらないホストを片付ける（「ほかのホスト」の見出しの右のアイコンから開く）: つながっていないペアリングしたホストを選んで、まとめてペアリングを解く
export const CLEAN_UP_HOSTS_DIALOG = kit.defineDialog({
  id: "clean-up-hosts",
  title: "Clean up hosts that are not connected",
})
