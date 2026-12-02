// ほかのホストのプラグインメッセージ（レシーバー宛ての 1 通）を許可する確かめ: ホストと、何が変わるかの一言、
// キャンセル・許可する。ホストが居なくなっていれば、すぐ閉じる
import { type DialogProps, useActions, useMessages } from "../../../plugin-api/ui"
import { kit } from "../kit"
import { PAIRED_HOST_RECEIVER_PAYLOADS_SET } from "../pairing"
import { HostConfirm } from "./HostConfirm"

export function AcceptReceiverPayloadsDialog({ args, onClose }: DialogProps<{ pairedHost: string }>) {
  const t = useMessages(kit)
  const { perform } = useActions()
  return (
    <HostConfirm
      pairedHost={args.pairedHost}
      title={t("Allow plugin messages from this host")}
      text={name =>
        t("{name} runs the receivers of your plugins, which change your records. It cannot do what only you do", {
          name,
        })
      }
      confirm={t("Allow")}
      onConfirm={() =>
        perform(PAIRED_HOST_RECEIVER_PAYLOADS_SET.id, { receiverPayloads: "accepted" }, { record: args.pairedHost }).ok
      }
      onClose={onClose}
    />
  )
}
