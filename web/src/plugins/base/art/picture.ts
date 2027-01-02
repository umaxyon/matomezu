// シェイプの絵: 絵ごとの大きさ（px）と、SVG の部品の並び（描く順）。部品は役割で塗り分ける（ArtView.module.css）。追加プラグインも、この形で絵を渡してシェイプを作る（defineArt）:
//   body … 形の色で塗る / light … 形の色を明るくして塗る（立体の上面や光る所） / dark … 形の色を暗くして塗る（側面や台座）
//   line … 塗らずに線だけ（溝やひげ） / dot … 線の色で塗りつぶし、線は引かない（目やランプ） / figure … 線だけの人の絵（スティックマン）
//   fixed … 部品の fill の色で塗る（肌など、形の色でもテーマでも変わらない所）
export type PicturePart = "body" | "light" | "dark" | "line" | "dot" | "figure" | "fixed"
type PictureTag = "path" | "rect" | "circle" | "ellipse"
export type PictureElement =
  | readonly [Exclude<PicturePart, "fixed">, PictureTag, Readonly<Record<string, string>>]
  | readonly ["fixed", PictureTag, Readonly<Record<string, string>> & { readonly fill: string }]

export interface Picture {
  size: { w: number; h: number }
  parts: readonly PictureElement[]
  // 絵が自分で決める色（#rrggbb）と線の太さ（無ければテーマの絵の色と線の色、どの絵も同じ太さ）。fill は形の色が無いときの色
  colors?: { readonly fill: string; readonly line: string }
  lineWidth?: number
  // 選べる向き（無ければ向きの項目を持たない）。絵は右向きに描き、左向きは左右を返して描く
  facings?: readonly ["right", "left"]
}
