import { describe, expect, test } from "bun:test"
import { buildCoreCatalog } from "../../web/src/core/core-catalog"
import { HOST_ROLES } from "../../web/src/core/hosts"
import { WAIT_LONG_ROLES } from "../../web/src/core/participant"
import { BUILTIN_PARTS } from "../support"

// 常駐が利用者として行うアクション（ペアリングとホストとのつながりの runsBetweenHosts、AI が利用者を長く待つときの runsWhenAIWaitsLong）は、
// 役ごとに 1 つのアクションだけが名乗り（2 つ目は E081・E152）、利用者だけが行うアクションに限る（でなければ E082・E153）
const codesOf = (parts: typeof BUILTIN_PARTS): string[] => {
  try {
    buildCoreCatalog(parts)
  } catch (e) {
    return ((e as { details?: readonly { code: string }[] }).details ?? []).map(d => d.code)
  }
  return []
}

const FIELDS = [
  { field: "runsBetweenHosts", roles: HOST_ROLES, twice: "E081", notUserOnly: "E082" },
  { field: "runsWhenAIWaitsLong", roles: WAIT_LONG_ROLES, twice: "E152", notUserOnly: "E153" },
] as const

describe.each(FIELDS)("$field", ({ field, roles, twice, notUserOnly }) => {
  test.each(roles)(`役 %s を名乗るアクションが 2 つあれば ${twice}`, role => {
    const named = BUILTIN_PARTS.actions.find(a => a[field] === role)
    if (!named) throw new Error(`no action names ${role}`)
    const parts = { ...BUILTIN_PARTS, actions: [...BUILTIN_PARTS.actions, { ...named, id: `${named.id}-twin` }] }
    expect(codesOf(parts)).toContain(twice)
  })

  test(`利用者だけが行うアクションでなければ ${notUserOnly}`, () => {
    const actions = BUILTIN_PARTS.actions.map(a => (a[field] === roles[0] ? { ...a, userOnly: undefined } : a))
    expect(codesOf({ ...BUILTIN_PARTS, actions })).toContain(notUserOnly)
  })
})
