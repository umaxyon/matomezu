// Wire the UI of ex4: the relation line view and the circle marks
import { definePluginUi } from "matomezu/ui"
import { EX4 } from "."
import { kit } from "./kit"
import { RELATION } from "./relation"
import { RELATION_ICON, RelationPort, RelationView } from "./views"

export const EX4_UI = definePluginUi(EX4, {
  connectors: { [RELATION.id]: { view: RelationView, overlay: RelationPort } },
  commandIcons: { [kit.name("relation-draw")]: RELATION_ICON }, // in the menu that asks which connector to draw
})

export default EX4_UI
