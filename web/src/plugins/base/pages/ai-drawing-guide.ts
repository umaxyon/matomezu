// AI が描くときの指針: ページのタイプが定義に書く、そのタイプのページに描くときの見せ方の判断の基準（英語）。
// actions のページのタイプの全文に guide を、目次に index（全文を取るように促す 1 行）を出す。書かないタイプは何も出さない

// ページのタイプの定義に書く物: 全文に出す指針と、目次に出す 1 行
interface AiDrawingGuideDef {
  guide: string
  index?: string
}

declare module "../../../core/catalog" {
  interface PageTypeExtras {
    // AI が描くときの指針（actions のページのタイプの drawingGuide に出す）
    aiDrawingGuide?: AiDrawingGuideDef
  }
}

// 型の書き足しだけのファイルを、モジュールとして読ませる
export {}
