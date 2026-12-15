// ページの字の字体（ウィジェット page-font。根に置き、何も描かない。PageFont.tsx）
import { defineWidget } from "../../../ui/layout"
import { kit } from "../kit"
import { PageFont } from "./PageFont"

export const PAGE_FONT = defineWidget({ id: kit.name("page-font"), slots: ["root"], view: PageFont })
