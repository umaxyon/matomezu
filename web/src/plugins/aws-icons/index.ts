// AWS のアイコンのプラグイン: AWS が配る公式の絵を、サービスアイコンの絵として足す
import { defineBuiltin } from "../../plugin-api/builtin"
import { AWS_ICONS } from "./icons"
import { kit } from "./kit"

export const AWS_ICONS_PLUGIN = defineBuiltin(kit.plugin({ enumValues: AWS_ICONS }))

type AwsIcon = (typeof AWS_ICONS)[number]
type AwsIconTable = { [I in AwsIcon as I["id"]]: I }

declare module "../../core/catalog" {
  interface EnumValueTable extends AwsIconTable {}
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
