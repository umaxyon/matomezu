// ミニゲームパックの文言（ゲームごとの文言を合わせる）
import { KLONDIKE_MESSAGES } from "./klondike/messages"
import { MINES_MESSAGES } from "./mines/messages"
import { PACK_MESSAGES } from "./pack/messages"
import { REVERSI_MESSAGES } from "./reversi/messages"

export const MINIGAMES_MESSAGES = { ...REVERSI_MESSAGES, ...MINES_MESSAGES, ...KLONDIKE_MESSAGES, ...PACK_MESSAGES }
