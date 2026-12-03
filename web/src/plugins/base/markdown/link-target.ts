// 描いた文書の画像: 描くだけで外から物を読み込まないよう、原文に埋め込んだ物（data:image/…）だけを描き、外の画像は読み込まない。
// リンクの行き先は utils/link-target.ts（HTML のページと共用）
export const drawsMarkdownImage = (url: string) => /^data:image\//i.test(url)

// 脚注と、その参照のフラグメント（見出しのフラグメントには : が残らないので、見出しとぶつからない）
export const footnoteFragment = (n: number) => `fn:${n}`
export const footnoteRefFragment = (n: number) => `fnref:${n}`
