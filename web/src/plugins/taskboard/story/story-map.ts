// ストーリーの地図の格子の決め事（見た目でない）: 決まった大きさの面を格子に分け、ストーリーカードは目に 1 枚ずつ吸い付く。
// 面は 1 つのプロジェクトのストーリーの上限（STORY_NUMBER_MAX）が全部入る大きさ。空いた目の選び方は、Go の移し替え（internal/storage/migrate_story_map.go）と同じ
export const STORY_MAP_COLUMNS = 12 // 格子の列の数（Go の storyMapWidth と同じ）
export const STORY_MAP_ROWS = 9 // 格子の行の数（12 × 9 = 108 目。ストーリーは 99 本まで）

// 格子の目（列 x・行 y。0 から）
export interface Cell {
  x: number
  y: number
}

const sameCell = (a: Cell, b: Cell): boolean => a.x === b.x && a.y === b.y

// 使っている目 taken を避けて、左上から行の順に最初の空いた目（全部埋まっていれば undefined）
export function firstFreeCell(taken: readonly Cell[]): Cell | undefined {
  for (let i = 0; i < STORY_MAP_COLUMNS * STORY_MAP_ROWS; i++) {
    const c = { x: i % STORY_MAP_COLUMNS, y: Math.floor(i / STORY_MAP_COLUMNS) }
    if (!taken.some(t => sameCell(t, c))) return c
  }
  return undefined
}

// 索引キーに使う目の文字（例 "3,1"）
export const cellKey = (c: Cell): string => `${c.x},${c.y}`

// 目 cell にあるストーリー（無ければ undefined）
export const storyIn = <T extends { pos: Cell }>(stories: readonly T[], cell: Cell): T | undefined =>
  stories.find(s => sameCell(s.pos, cell))

// ストーリー id を目 cell へ動かせるか（今と違う目で、ほかのストーリーがいない）
export function movableTo(stories: readonly { id: string; pos: Cell }[], id: string, cell: Cell): boolean {
  const s = stories.find(x => x.id === id)
  return s !== undefined && !sameCell(s.pos, cell) && storyIn(stories, cell) === undefined
}

// ストーリーの矢印の形（折れ目は 2 つまで。カードの上は通らない）: 同じ行か列で間が空いていれば straight、
// 隣の列なら列の間で折れる step、離れた列なら元から縦に出て先へ横に入る down-first、だめなら横に出て縦に入る side-first。
// どれも通れなければ undefined（引けない）。taken はカードのある目
export type ArrowShape = "straight" | "step" | "down-first" | "side-first"
export function arrowShape(from: Cell, to: Cell, taken: readonly Cell[]): ArrowShape | undefined {
  const free = (cells: Cell[]) => !cells.some(c => taken.some(t => sameCell(t, c)))
  // a の次から b まで（b を含む）の番号
  const span = (a: number, b: number) =>
    Array.from({ length: Math.abs(b - a) }, (_, i) => a + Math.sign(b - a) * (i + 1))
  const inColumn = (x: number, ys: number[]) => ys.map(y => ({ x, y }))
  const inRow = (y: number, xs: number[]) => xs.map(x => ({ x, y }))
  const before = (ns: number[]) => ns.slice(0, -1) // 先の目を除く
  if (from.x === to.x) return free(inColumn(from.x, before(span(from.y, to.y)))) ? "straight" : undefined
  if (from.y === to.y) return free(inRow(from.y, before(span(from.x, to.x)))) ? "straight" : undefined
  if (Math.abs(to.x - from.x) === 1) return "step"
  // L 字: 角の目も通る
  if (free([...inColumn(from.x, span(from.y, to.y)), ...inRow(to.y, before(span(from.x, to.x)))])) return "down-first"
  if (free([...inRow(from.y, span(from.x, to.x)), ...inColumn(to.x, before(span(from.y, to.y)))])) return "side-first"
  return undefined
}

// ストーリー stories の矢印のうち、カードに塞がれて引けない物（カードを動かした・足したあとに外す）
export function blockedArrows(
  stories: readonly { id: string; pos: Cell; links: readonly string[] }[],
): { from: string; to: string }[] {
  const cells = stories.map(s => s.pos)
  return stories.flatMap(s =>
    s.links.flatMap(id => {
      const t = stories.find(x => x.id === id)
      return t && arrowShape(s.pos, t.pos, cells) === undefined ? [{ from: s.id, to: id }] : []
    }),
  )
}
