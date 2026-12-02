// ツールボックスを出すか: ビジターの窓は置くコマンドを呼べないので出さない
import { expect, test } from "bun:test"
import { VISITOR } from "../../../web/src/core/actor"
import { placesHere } from "../../../web/src/plugins/base/toolbox/toolbox"
import { newStore } from "../../support"

test("ビジターの窓は置くコマンドを呼べないので、ツールボックスを出さない（利用者の窓では出す）", () => {
  expect(placesHere(newStore())).toBe(true)
  expect(placesHere(newStore({ actor: VISITOR }))).toBe(false)
})
