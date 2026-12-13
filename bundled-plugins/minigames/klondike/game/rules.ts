// クロンダイクの決まり: 札・配る・めくる・動かせるか・動かす・点数・AI に見せる盤の文。乱数は種から作る（アクションで同じ盤を作り直せる）
// 札は 0〜51 の数。マークは 13 ごと（0 フクロウ ♠・1 インコ ♥・2 スズメ ♣・3 ブンチョウ ♦。奇数が赤）、数は 13 で割った余り + 1

export type Card = number
export type Column = { down: Card[]; up: Card[] }
export type Table = { stock: Card[]; waste: Card[]; foundations: Card[][]; tableau: Column[] }
export type Draw = 1 | 3

export const suitOf = (c: Card): number => Math.floor(c / 13)
export const rankOf = (c: Card): number => (c % 13) + 1
export const isRed = (c: Card): boolean => suitOf(c) % 2 === 1

// 点数（動かした・めくったで足し、台札から戻す・山札を戻す・ヒント・元に戻すで引く。0 より下にはしない）
export const POINTS = {
  wasteToTableau: 5,
  toFoundation: 10,
  turnOver: 5,
  foundationToTableau: -15,
  recycle: { 1: -100, 3: -20 } as Record<Draw, number>,
  hint: -20,
  undo: -15,
}

// 山の名前: stock 山札・waste めくった札・f0〜f3 台札・t0〜t6 場札の列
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

// 配る: 列 i に裏 i 枚と表 1 枚。残りは山札（配列の終わりが上）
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

// 山札を押す: draw 枚めくる。山札が空なら、めくった札を裏にして山札へ戻す（点数を引く）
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

// 置けるか: 台札は空なら A、あれば同じマークの次の数。場札の列は空なら K、あれば色違いで 1 つ小さい数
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

// 動かす札（from の上から count 枚）。動かせない物は理由の文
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

// 動かす: from の上から count 枚を to へ。列の表が無くなれば、裏の一番上をめくる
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

// 押した札の行き先: 1 枚なら台札が先、次に場札の列（空でない列が先）。行き先が無ければ undefined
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

// AI に見せる盤の文（裏の札と山札の中身は見せない）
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
