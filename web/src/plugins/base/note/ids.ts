// 伝言の見た目とコマンドの両方が読む id
import { kit } from "../kit"

// AI に伝えるスタンドの、まだ付けていない伝言（新しく書いている）を表す値（伝言の id とぶつからないよう、頭を付ける）
export const NEW_NOTE = kit.name("new-note")

// コーナーステータス（スロット corner-statuses に置くウィジェット）の id: たたんだ伝言と、既読の伝言
export const FOLDED_NOTE_STATUS_ID = kit.name("folded-note-status")
export const READ_NOTE_STATUS_ID = kit.name("read-note-status")
