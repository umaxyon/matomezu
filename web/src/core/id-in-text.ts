// matomezu が組む AI に見せる文（参加を伝える文・起こす知らせ・結果の知らせ・断った理由の文など）に、書庫のエントリ・レコード・アセットの id を埋める部品。
// id を印で囲んで埋め、常駐が AI に出す所で、ほかの id と重ならなければ先頭 8 文字にして印を外す（ほかのホストへ渡す文や縮めない所では完全な id のまま印を外す）。
// 保存する文・画面に出す文には使わない（印が残る）。利用者や AI が書いた文（本文・ノートなど）の中の id は、印が無いので縮まない

// 印の始まりと終わり（私用領域の文字。JSON の文字列にしても変わらない。常駐の ai_ids.go と同じ）
export const ID_MARK_OPEN = ""
export const ID_MARK_CLOSE = ""

// id を、AI に見せる文に埋める形にした物
export const idInText = (id: string): string => `${ID_MARK_OPEN}${id}${ID_MARK_CLOSE}`
