// Cases that the types reject (check this project with `tsc -p`; if a `@ts-expect-error` line is not an error, the check fails)
import { z } from "matomezu"
import { kit } from "../kit"

kit.defineShape({
  id: "plain",
  kind: "shape",
  version: 1,
  title: "tiles",
  capabilities: [],
  toolbox: false,
  props: z.strictObject({ look: z.string().optional() }),
  size: { w: 10, h: 10 },
  tokens: [],
  // @ts-expect-error a per-shape theme setting must be a name that exists in props
  themeProp: "theme",
})

kit.defineShape({
  id: "weighed",
  kind: "shape",
  version: 1,
  title: "tiles",
  capabilities: [],
  toolbox: false,
  props: z.strictObject({}),
  size: { w: 10, h: 10 },
  tokens: [],
  // @ts-expect-error a project that does not read ex6-spec has no "ex6:weight", which ex6-spec adds to the extension point
  "ex6:weight": () => 1,
})
