// ミニゲームパックの文言（ゲームごとの文言を合わせる）
import { MINES_MESSAGES } from "./mines/messages"
import { REVERSI_MESSAGES } from "./reversi/messages"

export const MINIGAMES_MESSAGES = { ...REVERSI_MESSAGES, ...MINES_MESSAGES }
