// 伝言の文の長さ（字の数。JavaScript の文字列の長さで数える）の上限と、超えているかの判定

// 伝言の文の上限
export const NOTE_TEXT_MAX = 2000

// 四角で囲んだ字を引用したあとに、利用者が書き足せるように残す長さ
const ROOM_AFTER_QUOTE = 500

// 囲んだ字の引用の上限（行頭の「> 」・切った印の「…」・あとの空の行を含む）
export const NOTE_QUOTE_MAX = NOTE_TEXT_MAX - ROOM_AFTER_QUOTE

// 文 text が上限を超えている字の数（超えていなければ 0）
export const noteTextOver = (text: string): number => Math.max(0, text.length - NOTE_TEXT_MAX)
