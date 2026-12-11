// fontkit は型を配らない。scripts/fonts.ts が使う所だけを書く
declare module "fontkit" {
  export interface Font {
    unitsPerEm: number
    characterSet: number[]
  }
  export function openSync(path: string): Font
}
