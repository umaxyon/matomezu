// ほかのホストから届いたプラグイン宛ての 1 通（レシーバー宛ての 1 通）を受けるようにする確かめ: ホスト（名前と利用者名）と、何が変わるかの一言、
// キャンセル・受ける。ホストが居なくなっていれば、すぐ閉じる
import { type DialogProps, useActions, useMessages } from "../../plugin-api/ui"
import { HostConfirm } from "./HostConfirm"
import { kit } from "./kit"
import { PAIRED_HOST_RECEIVER_PAYLOADS_SET } from "./pairing"

export function AcceptReceiverPayloadsDialog({ args, onClose }: DialogProps<{ pairedHost: string }>) {
  const t = useMessages(kit)
  const { perform } = useActions()
  return (
    <HostConfirm
      pairedHost={args.pairedHost}
      title={t("Take payloads to plugins from this host")}
      text={name =>
        t("{name} runs the receivers of your plugins, which change your records. It cannot do what only you do", {
          name,
        })
      }
      confirm={t("Accepted")}
      onConfirm={() =>
        perform(PAIRED_HOST_RECEIVER_PAYLOADS_SET.id, { receiverPayloads: "accepted" }, { record: args.pairedHost }).ok
      }
      onClose={onClose}
    />
  )
}
