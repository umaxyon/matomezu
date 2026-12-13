// ex15: example added plugin that lists the contents of a library folder on its own screen (shelf). It has its own library appearance and answers the folder it shows
// from its own plugin state (library changes by an AI and by other screens go into the library history as seen if they are in the folder shown here).
// It also adds a kind of folder that is always right under the library home (a system folder, the shelf folder); base adds the row, so only the definition is added
import { definePlugin, HOME_ID, z } from "matomezu"
import { kit } from "./kit"

// Shelf folder: a system folder always right under the library home (its name is looked up in the language of the user's setting)
export const SHELF_KEEP = kit.defineSystemFolder({
  id: "shelf-keep",
  title: "shelfKeep",
  aiDescription:
    "The shelf folder: a folder that is always at the top of the library home, for the things to keep on the shelf.",
})

// Whether it is folded (per screen; lost on reload; with no value, it is open)
export const SHELF_FOLDED = kit.definePluginStateOf<true>()({ id: "shelf-folded", scope: "screen" })
// id of the folder shown (per screen; lost on reload; with no value, the library home)
export const SHELF_FOLDER = kit.definePluginStateOf<string>()({ id: "shelf-folder", scope: "screen", default: HOME_ID })

// Shelf library appearance: shows the contents of one folder. The answer comes from the same place the view draws from (`SHELF_FOLDER`)
export const SHELF = kit.defineLibraryAppearance({
  id: "shelf",
  shownFolders: (_, read) => [read(SHELF_FOLDER)],
})

// Shelf screen (no value is passed). While folded it is drawn but hidden, so it does not answer that it is shown
export const SHELF_SCREEN = kit.defineScreen({
  id: "shelf-screen",
  title: "shelf",
  props: z.strictObject({}),
  libraryAppearances: [SHELF.id],
  shownLibraryAppearances: read => (read(SHELF_FOLDED) === true ? [] : [SHELF.id]),
})

export const EX15 = definePlugin(
  kit.plugin({
    screens: [SHELF_SCREEN],
    libraryAppearances: [SHELF],
    pluginStates: [SHELF_FOLDED, SHELF_FOLDER],
    systemFolders: [SHELF_KEEP],
  }),
)
export default EX15

declare module "matomezu/catalog" {
  interface MessageTable extends Readonly<typeof kit.messages> {}
  interface ScreenTable {
    "ex15:shelf-screen": typeof SHELF_SCREEN
  }
  interface LibraryAppearanceTable {
    "ex15:shelf": typeof SHELF
  }
  interface SystemFolderTable {
    "ex15:shelf-keep": typeof SHELF_KEEP
  }
  interface PluginStateTable {
    "ex15:shelf-folded": typeof SHELF_FOLDED
    "ex15:shelf-folder": typeof SHELF_FOLDER
  }
}
