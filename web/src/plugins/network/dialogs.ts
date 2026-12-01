// ネットワークのダイアログ
import { kit } from "./kit"

// 覚えたポートがほかに使われているとき、別のポートで開き直すかの確かめ（閉じたら、設定の「ネットワーク」に戻る）
export const PORT_REPICK_DIALOG = kit.defineDialog({ id: "port-repick" })

// ホストをつなぐ（このホストからペアリングを頼む）: 見つかったホストか、手で入れた待ち受けアドレスを選び、接続確認コードを見せて相手の答えを待つ
export const PAIRING_DIALOG = kit.defineDialog({ id: "pairing" })

// ほかのホストから届いたペアリングの頼み（しおりから開く）: 頼み request（レコードの id）の中身と接続確認コード、断る・受け入れる
export const PAIRING_REQUEST_DIALOG = kit.defineDialogWith<{ request: string }>()({ id: "pairing-request" })

// ペアリングを解く確かめ（詳しい所の右下のアイコンから開く）: ペアリングしたホスト pairedHost（レコードの id）
export const UNPAIR_DIALOG = kit.defineDialogWith<{ pairedHost: string }>()({ id: "unpair" })

// ペアリングしたホスト pairedHost（レコードの id）からの頼みを、利用者の頼みとして受けるようにする確かめ（詳しい所の「〈ホスト〉から届いた指示」でユーザーを選ぶと開く）
export const AS_USER_DIALOG = kit.defineDialogWith<{ pairedHost: string }>()({ id: "as-user" })

// ペアリングしたホスト pairedHost（レコードの id）のプラグインメッセージを許可する確かめ（詳しい所の「プラグインメッセージを許可する」で「はい」を選ぶと開く）
export const ACCEPT_RECEIVER_PAYLOADS_DIALOG = kit.defineDialogWith<{ pairedHost: string }>()({
  id: "accept-receiver-payloads",
})

// ペアリングしたホスト pairedHost（レコードの id）の様子: 待ち受けアドレス・鍵の印・最後につながった時刻（詳しい所の歯車から開く）
export const PAIRED_HOST_INFO_DIALOG = kit.defineDialogWith<{ pairedHost: string }>()({ id: "paired-host-info" })

// 未配達のメッセージ（「ほかのホスト」の行の封筒から開く）: ペアリングしたホスト pairedHost（レコードの id）への未配達のメッセージの一覧と、1 通ずつ捨てる
export const HELD_MESSAGES_DIALOG = kit.defineDialogWith<{ pairedHost: string }>()({ id: "held-messages" })

// つながらないホストを片付ける（「ほかのホスト」の見出しの右のアイコンから開く）: つながっていないペアリングしたホストを選んで、まとめてペアリングを解く
export const CLEAN_UP_HOSTS_DIALOG = kit.defineDialog({ id: "clean-up-hosts" })
