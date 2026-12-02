import { expect, test } from "bun:test"
import { readerOf, sourceOf } from "../../../web/src/core/record-source"
import { ADMIN_MARK, isChosenAdminWorkroomIn } from "../../../web/src/plugins/base/participant/admin-mark"
import { newStore } from "../../support"

const catalog = newStore({ books: [] }).catalog.core
const readWith = (mark: object | undefined) =>
  readerOf(catalog, sourceOf(mark ? { [ADMIN_MARK.id]: { admin: { id: "admin", ...mark } } } : {}), [ADMIN_MARK.id])

test("利用者が選んだ管理者のワークルームか: 利用者が王冠で選んだ印だけを数え、自動の印・by の無い印・ほかのワークルームは数えない", () => {
  expect(isChosenAdminWorkroomIn(readWith({ workroom: "r1", by: "user" }), "r1")).toBe(true)
  expect(isChosenAdminWorkroomIn(readWith({ workroom: "r1", by: "auto" }), "r1")).toBe(false)
  expect(isChosenAdminWorkroomIn(readWith({ workroom: "r1" }), "r1")).toBe(false)
  expect(isChosenAdminWorkroomIn(readWith({ workroom: "r2", by: "user" }), "r1")).toBe(false)
  expect(isChosenAdminWorkroomIn(readWith(undefined), "r1")).toBe(false)
})
