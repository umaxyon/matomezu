// Cases that the types reject (check this project with `tsc -p`; if a `@ts-expect-error` line is not an error, the check fails)
import { z } from "matomezu"
import { kit } from "../kit"

kit.defineShape({
  id: "wrong-weight",
  kind: "shape",
  version: 1,
  title: "crate",
  capabilities: [],
  toolbox: false,
  props: z.strictObject({ load: z.number() }),
  size: { w: 10, h: 10 },
  tokens: [],
  // @ts-expect-error "ex6:weight" returns a number (this does not match the type that ex6-spec added to the extension point)
  "ex6:weight": item => String(item.props.load),
})
