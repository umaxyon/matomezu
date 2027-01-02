// シェイプのアイテム: 決まった大きさの絵（pictures.ts）と、その足元に折り返すキャプションを持つ形。絵ごとに 1 つのアイテム。
// 作りは base の部品（defineArt）で、このプラグインは絵と名前を渡すだけ（追加プラグインのシェイプと同じ道）
import type { MessageKey } from "../../../plugin-api"
import { defineArt } from "../../base"
import { kit } from "./kit"
import type { ART_MESSAGES } from "./messages"
import { PICTURES, type PictureName } from "./pictures"

function art<const Name extends PictureName, const Title extends keyof typeof ART_MESSAGES & string>(
  name: Name,
  title: Title,
) {
  return { ...defineArt(kit, name, title, PICTURES[name]), name, title: title as MessageKey }
}

export const PERSON = art("person", "Stick figure")
export const HUMAN = art("human", "Person")
export const DB = art("db", "Database")
export const SERVER = art("server", "Server")
export const PC = art("pc", "Computer")
export const FACTORY = art("factory", "Factory")
export const DOCUMENT = art("document", "Document")
export const TRASH = art("trash", "Trash")
export const ROBOT = art("robot", "Robot")
export const CAT = art("cat", "Cat")
export const HEART = art("heart", "Heart")
export const BULB = art("bulb", "Light bulb")
export const DOG = art("dog", "Dog")
export const FOREST = art("forest", "Forest")
export const HOUSE = art("house", "House")
export const FAMILY = art("family", "Family")
export const KEY = art("key", "Key")
export const LOCK = art("lock", "Lock")
export const MAGNIFIER = art("magnifier", "Magnifying glass")
export const CHECK = art("check", "Check mark")
export const CLOCK = art("clock", "Clock")
export const GEAR = art("gear", "Gear")
export const STAR = art("star", "Star")
export const CAUTION = art("caution", "Caution sign")
export const MAIL = art("mail", "Mail")
export const CALENDAR = art("calendar", "Calendar")
export const FLAG = art("flag", "Flag")
export const DYNAMITE = art("dynamite", "Dynamite")
export const TRUMPET = art("trumpet", "Trumpet")
export const FOOTPRINTS = art("footprints", "Footprints")

export const ARTS = [
  PERSON,
  HUMAN,
  DB,
  SERVER,
  PC,
  FACTORY,
  DOCUMENT,
  TRASH,
  ROBOT,
  CAT,
  HEART,
  BULB,
  DOG,
  FOREST,
  HOUSE,
  FAMILY,
  KEY,
  LOCK,
  MAGNIFIER,
  CHECK,
  CLOCK,
  GEAR,
  STAR,
  CAUTION,
  MAIL,
  CALENDAR,
  FLAG,
  DYNAMITE,
  TRUMPET,
  FOOTPRINTS,
] as const
