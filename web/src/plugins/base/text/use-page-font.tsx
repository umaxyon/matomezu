// 今の言語のページの字の字体の並び（font-family の値）。ページを描く所の外の文書（枠の中の文書など）に、ページと同じ字体で描かせるときに使う
import { useMatomezuState } from "../../../ui/store-context"
import { pageFontFamily } from "./page-font"

export function usePageFont(): string {
  return pageFontFamily(useMatomezuState(s => s.lang))
}
