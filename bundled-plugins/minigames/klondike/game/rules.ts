// Klondike rules: cards, dealing, flipping, whether a move is allowed, moving, score, and the board text shown to the AI. Random numbers are made from a seed (an action can rebuild the same table)
// A card is a number 0 to 51. The suit changes every 13 (0 owl ♠, 1 parakeet ♥, 2 sparrow ♣, 3 Java sparrow ♦; odd is red); the rank is the remainder of dividing by 13, plus 1

export type Card = number
export type Column = { down: Card[]; up: Card[] }
export type Table = { stock: Card[]; waste: Card[]; foundations: Card[][]; tableau: Column[] }
export type Draw = 1 | 3

export const suitOf = (c: Card): number => Math.floor(c / 13)
export const rankOf = (c: Card): number => (c % 13) + 1
export const isRed = (c: Card): boolean => suitOf(c) % 2 === 1

// Score (added by moving or flipping; subtracted by taking back from a foundation, recycling the stock, a hint, and undo; never below 0)
export const POINTS = {
  wasteToTableau: 5,
  toFoundation: 10,
  turnOver: 5,
  foundationToTableau: -15,
  recycle: { 1: -100, 3: -20 } as Record<Draw, number>,
  hint: -20,
  undo: -15,
}

// Pile names: stock is the stock, waste is the flipped cards, f0 to f3 are the foundations, t0 to t6 are the tableau piles
export const PILE = /^(stock|waste|f[0-3]|t[0-6])$/
export type Pile = string

function random(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Deal: pile i gets i face-down cards and 1 face-up card. The rest is the stock (the end of the array is the top)
export function deal(seed: number): Table {
  const next = random(seed)
  const deck = Array.from({ length: 52 }, (_, i) => i)
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    const t = deck[i] as Card
    deck[i] = deck[j] as Card
    deck[j] = t
  }
  const tableau: Column[] = []
  for (let i = 0; i < 7; i++) {
    const cards = deck.splice(0, i + 1)
    tableau.push({ down: cards.slice(0, i), up: cards.slice(i) })
  }
  return { stock: deck, waste: [], foundations: [[], [], [], []], tableau }
}

const copy = (t: Table): Table => ({
  stock: [...t.stock],
  waste: [...t.waste],
  foundations: t.foundations.map(f => [...f]),
  tableau: t.tableau.map(c => ({ down: [...c.down], up: [...c.up] })),
})
const last = <T>(a: T[]): T | undefined => a[a.length - 1]

// Press the stock: flip draw cards. If the stock is empty, turn the waste face down and return it to the stock (subtract points)
export function drawStock(t: Table, draw: Draw): { table: Table; points: number } | string {
  if (t.stock.length === 0 && t.waste.length === 0) return "The stock and the waste are empty."
  const n = copy(t)
  if (n.stock.length === 0) {
    n.stock = n.waste.reverse()
    n.waste = []
    return { table: n, points: POINTS.recycle[draw] }
  }
  for (let i = 0; i < draw && n.stock.length > 0; i++) n.waste.push(n.stock.pop() as Card)
  return { table: n, points: 0 }
}

// Whether it can be placed: a foundation takes A if empty, otherwise the next rank of the same suit. A tableau pile takes K if empty, otherwise one rank lower of the other color
export function canPlace(t: Table, card: Card, to: Pile): boolean {
  if (to.startsWith("f")) {
    const top = last(t.foundations[Number(to[1])] ?? [])
    return top === undefined ? rankOf(card) === 1 : suitOf(top) === suitOf(card) && rankOf(card) === rankOf(top) + 1
  }
  if (to.startsWith("t")) {
    const top = last(t.tableau[Number(to[1])]?.up ?? [])
    const col = t.tableau[Number(to[1])]
    if (top === undefined) return rankOf(card) === 13 && (col?.down.length ?? 0) === 0
    return isRed(top) !== isRed(card) && rankOf(card) === rankOf(top) - 1
  }
  return false
}

// The cards to move (count cards from the top of from). The reason text if they cannot be moved
function taken(t: Table, from: Pile, count: number): Card[] | string {
  if (from === "waste") {
    const c = last(t.waste)
    if (c === undefined) return "The waste is empty."
    return count === 1 ? [c] : "Only the top card of the waste moves."
  }
  if (from.startsWith("f")) {
    const c = last(t.foundations[Number(from[1])] ?? [])
    if (c === undefined) return "That foundation is empty."
    return count === 1 ? [c] : "Only the top card of a foundation moves."
  }
  if (from.startsWith("t")) {
    const up = t.tableau[Number(from[1])]?.up ?? []
    if (count < 1 || count > up.length) return "That column does not have so many face-up cards."
    return up.slice(up.length - count)
  }
  return "Cards are not moved from the stock: draw instead."
}

// Move: count cards from the top of from to to. If the pile has no face-up card left, flip the top face-down card
export function move(t: Table, from: Pile, to: Pile, count = 1): { table: Table; points: number } | string {
  if (!PILE.test(from) || !PILE.test(to)) return "Name piles as stock, waste, f0-f3 or t0-t6."
  if (from === to) return "The card is there already."
  if (to === "stock" || to === "waste") return "Cards are not moved onto the stock or the waste."
  const cards = taken(t, from, count)
  if (typeof cards === "string") return cards
  if (to.startsWith("f") && cards.length !== 1) return "Only one card at a time goes onto a foundation."
  if (!canPlace(t, cards[0] as Card, to)) return "That card does not go there."
  const n = copy(t)
  let points = 0
  if (from === "waste") n.waste.pop()
  else if (from.startsWith("f")) n.foundations[Number(from[1])]?.pop()
  else {
    const col = n.tableau[Number(from[1])] as Column
    col.up.splice(col.up.length - count, count)
    if (col.up.length === 0 && col.down.length > 0) {
      col.up.push(col.down.pop() as Card)
      points += POINTS.turnOver
    }
  }
  if (to.startsWith("f")) {
    n.foundations[Number(to[1])]?.push(...cards)
    points += POINTS.toFoundation
  } else {
    n.tableau[Number(to[1])]?.up.push(...cards)
    if (from === "waste") points += POINTS.wasteToTableau
    if (from.startsWith("f")) points += POINTS.foundationToTableau
  }
  return { table: n, points }
}

// Where a pressed card goes: for 1 card, the foundation first, then a tableau pile (a non-empty pile first). undefined if nowhere
export function autoTarget(t: Table, from: Pile, count: number): Pile | undefined {
  const cards = taken(t, from, count)
  if (typeof cards === "string") return undefined
  const first = cards[0] as Card
  if (count === 1 && !from.startsWith("f")) for (let i = 0; i < 4; i++) if (canPlace(t, first, `f${i}`)) return `f${i}`
  const columns = [0, 1, 2, 3, 4, 5, 6].map(i => `t${i}`).filter(p => p !== from)
  const filled = columns.filter(p => (t.tableau[Number(p[1])]?.up.length ?? 0) > 0)
  for (const p of [...filled, ...columns.filter(p => !filled.includes(p))]) if (canPlace(t, first, p)) return p
  return undefined
}

export const won = (t: Table): boolean => t.foundations.every(f => f.length === 13)

const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"]
const SUITS = ["S", "H", "C", "D"]
export const cardName = (c: Card): string => `${RANKS[rankOf(c) - 1]}${SUITS[suitOf(c)]}`

// The board text shown to the AI (face-down cards and the contents of the stock are not shown)
export function tableText(t: Table): string {
  const lines = [
    `stock: ${t.stock.length} face-down cards`,
    `waste (top last): ${t.waste.slice(-3).map(cardName).join(" ") || "empty"}${t.waste.length > 3 ? ` (${t.waste.length - 3} more under them)` : ""}`,
    ...t.foundations.map((f, i) => `f${i}: ${f.length === 0 ? "empty" : cardName(last(f) as Card)}`),
    ...t.tableau.map(
      (c, i) =>
        `t${i}: ${"## ".repeat(c.down.length)}${c.up.map(cardName).join(" ") || (c.down.length ? "" : "empty")}`,
    ),
  ]
  return lines.join("\n")
}
