// Cases the types reject (check this project with tsc -p; if a @ts-expect-error line is not an error, the check fails)
import { definePlugin, z } from "matomezu"
import { kit } from "../kit"

kit.defineConnector({
  id: "dot",
  kind: "connector",
  version: 1,
  title: "relation",
  capabilities: [],
  // @ts-expect-error a connector cannot go in the toolbox
  toolbox: true,
  props: z.strictObject({}),
  tokens: [],
})

// @ts-expect-error an added plugin cannot have checks run at catalog assembly (built-in plugins only)
definePlugin(kit.plugin({ checks: [() => []] }))
