// マスコットの鳥: 鳥の種類（kinds.ts。列挙 bird-kind の値）と配色（colors.ts。列挙 bird-palette の値）。
// 動き（flight.ts・line.ts）と絵の寸法（sheets.ts）は見た目でない計算とデータで、絵を描くのは BirdWalk.tsx
export { BIRD_PALETTE, BIRD_PALETTE_VALUES, type BirdPaletteTable } from "./colors"
export {
  BIRD_KIND,
  BIRD_KIND_TSUNAGIDORI,
  BIRD_KIND_VALUES,
  type Bird,
  type BirdKindTable,
  birdColors,
  birdKindOf,
  birdPool,
  birdsOf,
  originalPalette,
  pickBird,
  v2BirdId,
} from "./kinds"
