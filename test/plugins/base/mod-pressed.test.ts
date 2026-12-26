import { expect, test } from "bun:test"
import { additivePressed, modPressed } from "../../../web/src/plugins/base/ui"
import { isMac } from "../../../web/src/ui/keys"

const none = { ctrlKey: false, metaKey: false, shiftKey: false }
const mod = isMac() ? { ...none, metaKey: true } : { ...none, ctrlKey: true }

test("additivePressed（選択に足す・外す押し）は Mod でも Shift でも成り、modPressed は Shift では成らない", () => {
  expect([none, mod, { ...none, shiftKey: true }].map(additivePressed)).toEqual([false, true, true])
  expect([none, mod, { ...none, shiftKey: true }].map(modPressed)).toEqual([false, true, false])
})
