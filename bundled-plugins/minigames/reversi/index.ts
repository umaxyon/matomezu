// reversi: an add-on plugin for reversi played in the control center's content area (a project outside the matomezu repository).
// A game (a record) holds the board, the players and the turn. When it is an AI's turn, it sends that AI the board picture and the places it can put, and puts the disc from the reply (the receiver).
// The rules are functions in game/rules.ts, the kind of game is in record.ts, and the actions are in start.ts, invite.ts, play.ts, from-peer.ts and stop.ts; this file joins them, and defines the dialogs and the window's state.
// ui.ts ties the views that draw it. It is the engine's entry, so it does not read the views (React)

import { kit } from "../kit"
import { GAME_RELAY_END, GAME_RELAY_MOVE } from "./from-peer"
import { GAME_ACCEPT, GAME_DECLINE, GAME_INVITE_RECEIVE, GAME_RELAY_ACCEPT } from "./invite"
import { GAME_MOVE_RECEIVE, GAME_PLACE } from "./play"
import { GAME, type Player } from "./record"
import { GAME_START } from "./start"
import { GAME_END, GAME_RESTORED, GAME_RESUME, GAME_UNDELIVERED, GAME_WAIT } from "./stop"

export { GAME_RELAY_END, GAME_RELAY_MOVE } from "./from-peer"
export { GAME_ACCEPT, GAME_DECLINE, GAME_INVITE_RECEIVE, GAME_RELAY_ACCEPT } from "./invite"
export { GAME_MOVE_RECEIVE, GAME_PLACE } from "./play"
export { type Changed, GAME, type Game, goesOnWithPeer, isActive, type Player, playerOn, usersTurn } from "./record"
export { GAME_START } from "./start"
export { GAME_END, GAME_RESTORED, GAME_RESUME, GAME_UNDELIVERED, GAME_WAIT } from "./stop"

// The dialog to choose the players and start (if the previous players are passed, start from where they were chosen)
export const START_DIALOG = kit.defineDialogWith<{ players?: readonly [Player, Player] }>()({
  id: "reversi-start",
  title: "start a game",
})

// The dialog to accept or refuse a game that arrived from the paired host (game is the id of the arrived game)
export const ACCEPT_DIALOG = kit.defineDialogWith<{ game: string }>()({ id: "reversi-accept", title: "A game came" })

// The boards visible in the window now, by the id of each view (a window can show more than one, one in each control center)
export const BOARDS_SHOWN = kit.definePluginStateOf<readonly string[]>()({
  id: "reversi-boards-shown",
  scope: "window",
  default: [],
})

// Reversi definitions (the root index.ts joins them with the other games into one plugin)
export const REVERSI_PARTS = {
  subjects: [GAME],
  actions: [
    GAME_START,
    GAME_INVITE_RECEIVE,
    GAME_ACCEPT,
    GAME_DECLINE,
    GAME_RELAY_ACCEPT,
    GAME_RELAY_MOVE,
    GAME_RELAY_END,
    GAME_PLACE,
    GAME_MOVE_RECEIVE,
    GAME_UNDELIVERED,
    GAME_RESUME,
    GAME_END,
    GAME_WAIT,
    GAME_RESTORED,
  ],
  dialogs: [START_DIALOG, ACCEPT_DIALOG],
  pluginStates: [BOARDS_SHOWN],
}

declare module "matomezu/catalog" {
  interface SubjectTable {
    "@umaxyon/minigames:reversi-game": typeof GAME
  }
  interface ActionTable {
    "@umaxyon/minigames:reversi-start": typeof GAME_START
    "@umaxyon/minigames:reversi-place": typeof GAME_PLACE
    "@umaxyon/minigames:reversi-move-receive": typeof GAME_MOVE_RECEIVE
    "@umaxyon/minigames:reversi-undelivered": typeof GAME_UNDELIVERED
    "@umaxyon/minigames:reversi-resume": typeof GAME_RESUME
    "@umaxyon/minigames:reversi-end": typeof GAME_END
    "@umaxyon/minigames:reversi-invite-receive": typeof GAME_INVITE_RECEIVE
    "@umaxyon/minigames:reversi-accept": typeof GAME_ACCEPT
    "@umaxyon/minigames:reversi-decline": typeof GAME_DECLINE
    "@umaxyon/minigames:reversi-relay-accept": typeof GAME_RELAY_ACCEPT
    "@umaxyon/minigames:reversi-relay-move": typeof GAME_RELAY_MOVE
    "@umaxyon/minigames:reversi-relay-end": typeof GAME_RELAY_END
    "@umaxyon/minigames:reversi-wait": typeof GAME_WAIT
    "@umaxyon/minigames:reversi-restored": typeof GAME_RESTORED
  }
  interface PluginStateTable {
    "@umaxyon/minigames:reversi-boards-shown": typeof BOARDS_SHOWN
  }
  interface DialogTable {
    "@umaxyon/minigames:reversi-start": typeof START_DIALOG
    "@umaxyon/minigames:reversi-accept": typeof ACCEPT_DIALOG
  }
}
