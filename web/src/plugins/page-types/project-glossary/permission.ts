// 認可ステップ one-glossary: 1 冊のブックに、用語集のページは 1 枚だけ（写して増やすことも止める）
import { pagesOf } from "../../../plugin-api"
import { isGlossaryPage } from "./glossary"
import { kit } from "./kit"

export const ONE_GLOSSARY = kit.definePermission({
  id: "one-glossary",
  title: "One project glossary in a book",
  aiDescription: "a book has at most one project glossary page",
  denies: () => false,
  keeps: c =>
    c.kind !== "folder" ||
    c.after === undefined ||
    (pagesOf(c.after) as readonly { type?: unknown }[]).filter(isGlossaryPage).length <= 1,
})
