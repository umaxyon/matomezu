// シェイプのプラグイン: 決まった大きさの絵と足元のキャプションを持つシェイプ（絵は pictures.ts）と、その追加と編集のダイアログ。
// 形は使われる所を知らない。使うかはページのタイプが選ぶ
import { defineBuiltin } from "../../../plugin-api/builtin"
import {
  ART_EDIT_DIALOG,
  ART_TOKENS,
  ARTS,
  type BULB,
  type CALENDAR,
  type CAT,
  type CAUTION,
  type CHECK,
  type CLOCK,
  type DB,
  type DOCUMENT,
  type DOG,
  type DYNAMITE,
  type FACTORY,
  type FAMILY,
  type FLAG,
  type FOOTPRINTS,
  type FOREST,
  type GEAR,
  type HEART,
  type HOUSE,
  type KEY,
  type LOCK,
  type MAGNIFIER,
  type MAIL,
  type PC,
  type PERSON,
  type ROBOT,
  type SERVER,
  type STAR,
  type TRASH,
  type TRUMPET,
} from "./art"
import { kit } from "./kit"

export const ART_PLUGIN = defineBuiltin(
  kit.plugin({
    items: ARTS.map(a => a.item),
    tokens: ART_TOKENS,
    dialogs: [...ARTS.map(a => a.add), ART_EDIT_DIALOG],
  }),
)

declare module "../../../core/catalog" {
  interface ItemTable {
    "@matomezu/art:shape-person": typeof PERSON.item
    "@matomezu/art:shape-db": typeof DB.item
    "@matomezu/art:shape-server": typeof SERVER.item
    "@matomezu/art:shape-pc": typeof PC.item
    "@matomezu/art:shape-factory": typeof FACTORY.item
    "@matomezu/art:shape-document": typeof DOCUMENT.item
    "@matomezu/art:shape-trash": typeof TRASH.item
    "@matomezu/art:shape-robot": typeof ROBOT.item
    "@matomezu/art:shape-cat": typeof CAT.item
    "@matomezu/art:shape-heart": typeof HEART.item
    "@matomezu/art:shape-bulb": typeof BULB.item
    "@matomezu/art:shape-dog": typeof DOG.item
    "@matomezu/art:shape-forest": typeof FOREST.item
    "@matomezu/art:shape-house": typeof HOUSE.item
    "@matomezu/art:shape-family": typeof FAMILY.item
    "@matomezu/art:shape-key": typeof KEY.item
    "@matomezu/art:shape-lock": typeof LOCK.item
    "@matomezu/art:shape-magnifier": typeof MAGNIFIER.item
    "@matomezu/art:shape-check": typeof CHECK.item
    "@matomezu/art:shape-clock": typeof CLOCK.item
    "@matomezu/art:shape-gear": typeof GEAR.item
    "@matomezu/art:shape-star": typeof STAR.item
    "@matomezu/art:shape-caution": typeof CAUTION.item
    "@matomezu/art:shape-mail": typeof MAIL.item
    "@matomezu/art:shape-calendar": typeof CALENDAR.item
    "@matomezu/art:shape-flag": typeof FLAG.item
    "@matomezu/art:shape-dynamite": typeof DYNAMITE.item
    "@matomezu/art:shape-trumpet": typeof TRUMPET.item
    "@matomezu/art:shape-footprints": typeof FOOTPRINTS.item
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
  interface DialogTable {
    "@matomezu/art:person-add": typeof PERSON.add
    "@matomezu/art:db-add": typeof DB.add
    "@matomezu/art:server-add": typeof SERVER.add
    "@matomezu/art:pc-add": typeof PC.add
    "@matomezu/art:factory-add": typeof FACTORY.add
    "@matomezu/art:document-add": typeof DOCUMENT.add
    "@matomezu/art:trash-add": typeof TRASH.add
    "@matomezu/art:robot-add": typeof ROBOT.add
    "@matomezu/art:cat-add": typeof CAT.add
    "@matomezu/art:heart-add": typeof HEART.add
    "@matomezu/art:bulb-add": typeof BULB.add
    "@matomezu/art:dog-add": typeof DOG.add
    "@matomezu/art:forest-add": typeof FOREST.add
    "@matomezu/art:house-add": typeof HOUSE.add
    "@matomezu/art:family-add": typeof FAMILY.add
    "@matomezu/art:key-add": typeof KEY.add
    "@matomezu/art:lock-add": typeof LOCK.add
    "@matomezu/art:magnifier-add": typeof MAGNIFIER.add
    "@matomezu/art:check-add": typeof CHECK.add
    "@matomezu/art:clock-add": typeof CLOCK.add
    "@matomezu/art:gear-add": typeof GEAR.add
    "@matomezu/art:star-add": typeof STAR.add
    "@matomezu/art:caution-add": typeof CAUTION.add
    "@matomezu/art:mail-add": typeof MAIL.add
    "@matomezu/art:calendar-add": typeof CALENDAR.add
    "@matomezu/art:flag-add": typeof FLAG.add
    "@matomezu/art:dynamite-add": typeof DYNAMITE.add
    "@matomezu/art:trumpet-add": typeof TRUMPET.add
    "@matomezu/art:footprints-add": typeof FOOTPRINTS.add
    "@matomezu/art:art-edit": typeof ART_EDIT_DIALOG
  }
}
