// ex3: an added plugin by an author other than ex1 and ex2 (no React). It relates to the other examples only by id.
// Page type, shape, paper, setting, theme, skin, and a command that applies mint to the open book
import { definePlugin, NO_BOOK, NO_PAGE_TYPE, shownType, themeFits } from "matomezu"
import { BOARD, GRID, MINT, NIGHT, SQUARE, STAR, STAR_ADD_DIALOG, STAR_EDIT_DIALOG } from "./board"
import { kit } from "./kit"

// Set the theme of the open book to mint (it also works on books of types by other authors if that type uses the diagram theme type)
export const USE_MINT = kit.defineCommand({
  id: "mint",
  performs: ["@matomezu/base:pages-update"],
  permissionScope: "book",
  title: "useMint",
  run: (ctx, a) => {
    if (ctx.book !== NO_BOOK)
      a.perform(
        "@matomezu/base:pages-update",
        { pages: "all", settings: { "@matomezu/base:page-theme": MINT.id } },
        { book: ctx.book.id },
      )
  },
  // Only when the type of the open page can use the mint theme
  when: ctx => {
    const type = shownType(ctx.stage.opened)
    return ctx.book !== NO_BOOK && type !== NO_PAGE_TYPE && themeFits(ctx.catalog, type, MINT.id)
  },
})

export const EX3 = definePlugin(
  kit.plugin({
    pageTypes: [BOARD],
    items: [STAR],
    papers: [SQUARE],
    settings: [GRID],
    themes: [MINT],
    skins: [NIGHT],
    commands: [USE_MINT],
    dialogs: [STAR_ADD_DIALOG, STAR_EDIT_DIALOG],
  }),
)

export default EX3

declare module "matomezu/catalog" {
  interface PageTypeTable {
    "ex3:board": typeof BOARD
  }
  interface ItemTable {
    "ex3:star": typeof STAR
  }
  interface PaperTable {
    "ex3:square": typeof SQUARE
  }
  interface SettingTable {
    "ex3:board-grid": typeof GRID
  }
  interface ThemeTable {
    "ex3:mint": typeof MINT
  }
  interface SkinTable {
    "ex3:night": typeof NIGHT
  }
  interface CommandTable {
    "ex3:mint": typeof USE_MINT
  }
  interface DialogTable {
    "ex3:star-add": typeof STAR_ADD_DIALOG
    "ex3:star-edit": typeof STAR_EDIT_DIALOG
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
