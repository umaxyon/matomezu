// 描いた文書（MarkdownDocumentView）が CSS 変数で受けるテーマキーの並び（短い id と既定）: 色・線のほか、字の大きさ・字体・余白も持つ（マークダウンの文書は並べ方の計算を持たず、描いたあとに測るだけなので、テーマが変えてよい）。
// base が持ち（kit.plugin の tokens）、この文書を使うページのタイプが名指す（borrowedTokens）。ブックの外で文書を描く所は、同じ名前の CSS 変数（--markdown-…）を自分で置く。
// 既定はどれも、どのテーマも上書きしないときの見た目。em の値は文書の字の大きさに合わせて伸び縮みする。ソースのペインは使わない（色でないテーマキーは明暗で同じ値だけ。shades: "one"）
import { kit } from "../kit"

const DOCUMENT_TOKENS = [
  { id: "markdown-text", fallback: "text" }, // 文書の字
  { id: "markdown-hint", fallback: "hint" }, // 引用の字・読み込まない画像の代わりの説明
  { id: "markdown-rule", fallback: "line" }, // 区切り線
  { id: "markdown-heading-rule", fallback: "line" }, // 見出し 1・2 の下線
  { id: "markdown-line", fallback: "line" }, // 表の罫・引用の縦線・脚注の線・画像の代わりの枠
  { id: "markdown-link", fallback: "accent" },
  { id: "markdown-code-fill", fallback: "surface" }, // コードの塊の地
  { id: "markdown-inline-code-fill", fallback: "surface" }, // 文中のコードの地
  { id: "markdown-table-stripe", value: "transparent" }, // 表の偶数の行の地
  { id: "markdown-font-family", value: 'var(--page-font, "Noto Sans JP", sans-serif)', shades: "one" }, // 本文の字体（既定はページの字の字体の並び）
  { id: "markdown-font-size", value: "14px", shades: "one" },
  { id: "markdown-line-height", value: "1.7", shades: "one" },
  { id: "markdown-h1-size", value: "1.8em", shades: "one" },
  { id: "markdown-h2-size", value: "1.45em", shades: "one" },
  { id: "markdown-h3-size", value: "1.2em", shades: "one" },
  { id: "markdown-h4-size", value: "1em", shades: "one" },
  { id: "markdown-h5-size", value: "1em", shades: "one" },
  { id: "markdown-h6-size", value: "1em", shades: "one" },
  { id: "markdown-heading-weight", value: "bold", shades: "one" },
  { id: "markdown-heading-line-height", value: "1.3", shades: "one" },
  { id: "markdown-heading-gap", value: "1.4em 0 0.6em", shades: "one" }, // 見出しの上下の空き（margin）
  { id: "markdown-heading-rule-gap", value: "0.2em", shades: "one" }, // 見出し 1・2 の字と下線の間
  { id: "markdown-block-gap", value: "0.9em", shades: "one" }, // 段落・リスト・引用・コード・表の下の空き
  { id: "markdown-list-indent", value: "1.8em", shades: "one" },
  { id: "markdown-quote-width", value: "3px", shades: "one" }, // 引用の縦線の太さ
  { id: "markdown-quote-padding", value: "0 1em", shades: "one" },
  { id: "markdown-cell-padding", value: "4px 10px", shades: "one" }, // 表のセルの内側の空き
  { id: "markdown-table-head-weight", value: "bold", shades: "one" }, // 表の見出しのセルの字の太さ
  { id: "markdown-link-decoration", value: "underline", shades: "one" }, // リンクの下線（none で引かない）
  { id: "markdown-rule-width", value: "1px", shades: "one" }, // 区切り線の太さ（見出しの下線は含めない）
  { id: "markdown-rule-gap", value: "1.4em 0", shades: "one" }, // 区切り線の上下の空き（margin）
  { id: "markdown-footnote-size", value: "0.9em", shades: "one" }, // 脚注の字の大きさ
  { id: "markdown-footnote-gap", value: "2em", shades: "one" }, // 本文と脚注の間
  { id: "markdown-code-font-family", value: "ui-monospace, monospace", shades: "one" },
  { id: "markdown-code-font-size", value: "13px", shades: "one" }, // コードの塊の字の大きさ
  { id: "markdown-code-padding", value: "10px 12px", shades: "one" }, // コードの塊の内側の空き
  { id: "markdown-code-radius", value: "4px", shades: "one" }, // コードの塊と文中のコードの角の丸み
  { id: "markdown-inline-code-size", value: "0.92em", shades: "one" }, // 文中のコードの字の大きさ
  { id: "markdown-inline-code-padding", value: "0.1em 0.3em", shades: "one" },
  // コードの色（色の種類ごと）。既定は明るい紙の上の色だけ（標準のテーマの紙は暗い画面でも明るいため）。紙が明暗で変わるテーマは明暗の値で上書きする
  { id: "markdown-code-color-comment", value: "#59636e" }, // コードの色: コメント
  { id: "markdown-code-color-keyword", value: "#cf222e" }, // コードの色: キーワード
  { id: "markdown-code-color-string", value: "#0a3069" }, // コードの色: 文字列・正規表現
  { id: "markdown-code-color-constant", value: "#0550ae" }, // コードの色: 数・true などの決まった値
  { id: "markdown-code-color-entity", value: "#6639ba" }, // コードの色: 関数・クラスの名前
  { id: "markdown-code-color-type", value: "#953800" }, // コードの色: 型・組み込み
  { id: "markdown-code-color-variable", value: "#0550ae" }, // コードの色: 属性・プロパティ・変数
  { id: "markdown-code-color-tag", value: "#116329" }, // コードの色: HTML のタグ・セレクタ
  { id: "markdown-code-color-meta", value: "#cf222e" }, // コードの色: #include などの前処理・デコレータ
  { id: "markdown-code-color-added", value: "#116329" }, // コードの色: diff の足した行
  { id: "markdown-code-color-removed", value: "#82071e" }, // コードの色: diff の消した行
] as const

// id は base の物（@matomezu/base:markdown-…）
export const MARKDOWN_DOCUMENT_TOKENS = DOCUMENT_TOKENS.map(t => ({ ...t, id: kit.name(t.id) }))
