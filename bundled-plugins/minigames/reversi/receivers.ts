// The ids of the actions that take a letter of a game: the reply of an AI, what the other host sends, and an undelivered letter.
// The files that send the letters read only these, so they do not read the actions
import { kit } from "../kit"

export const GAME_MOVE_RECEIVE_ID = kit.name("reversi-move-receive")
export const GAME_INVITE_RECEIVE_ID = kit.name("reversi-invite-receive")
export const GAME_RELAY_ACCEPT_ID = kit.name("reversi-relay-accept")
export const GAME_RELAY_MOVE_ID = kit.name("reversi-relay-move")
export const GAME_RELAY_END_ID = kit.name("reversi-relay-end")
export const GAME_UNDELIVERED_ID = kit.name("reversi-undelivered")
