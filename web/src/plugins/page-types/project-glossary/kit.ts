// このプラグインの定義の関数の組（自分の物を短い名前で書き、頭 @matomezu/project-glossary: を付ける）
import { pluginKit } from "../../../plugin-api"
import { PROJECT_GLOSSARY_MESSAGES } from "./messages"

export const kit = pluginKit("@matomezu/project-glossary", PROJECT_GLOSSARY_MESSAGES)
