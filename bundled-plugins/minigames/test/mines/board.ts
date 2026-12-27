// A board nobody has opened yet, for the tests of Mines
import { type Board, HIDDEN } from "../../mines/game/rules"

export const newBoard = (w: number, h: number, count: number): Board => ({ w, h, count, cells: HIDDEN.repeat(w * h) })
