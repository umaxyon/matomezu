// ストーリーの地図の格子の決め事（見た目でない）: 決まった大きさの面を格子に分け、ストーリーカードは目に 1 枚ずつ吸い付く。
// 面は 1 つのプロジェクトのストーリーの上限（STORY_NUMBER_MAX）が全部入る大きさ。空いた目の選び方は、Go の移し替え（internal/storage/migrate_story_map.go）と同じ
export const STORY_MAP_COLUMNS = 12 // 格子の列の数（Go の storyMapWidth と同じ）
export const STORY_MAP_ROWS = 9 // 格子の行の数（12 × 9 = 108 目。ストーリーは 99 本まで）

// 格子の目（列 x・行 y。0 から）
export interface Cell {
  x: number
  y: number
}

export const sameCell = (a: Cell, b: Cell): boolean => a.x === b.x && a.y === b.y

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
