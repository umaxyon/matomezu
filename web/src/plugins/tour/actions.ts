// ツアー郵便のアクション: AI が送る tour-offer・取り下げる tour-withdraw と、利用者の窓がツアーを初めて終えたときに行う tour-report
import { z } from "zod"
import { idInText, isAI, NO_NAME, NO_WORKROOM, workroomOfActor } from "../../plugin-api"
import {
  MAIL,
  type Mail,
  mailAdded,
  READS_MAIL_SENDER_ROOMS,
  readsMailSender,
  SPOTS_FIT,
  TOUR_SPOTS_AI_DESCRIPTION,
  tourSpotsArgs,
  tourSpotsRefused,
  workroomNameIn,
} from "../base"
import { kit } from "./kit"
import { TOUR_MAIL, type TourMailProps, TourMailSchema, tourMailOf } from "./mail"

// 宛先の郵便 now がツアー郵便ならその中身、違えば断る文
function tourOn(now: Mail | "none"): { mail: Mail; props: TourMailProps } | { declined: string } {
  if (now === "none") return { declined: "name the tour mail with on.record" }
  const props = now.mail === TOUR_MAIL.id ? tourMailOf(now.props) : undefined
  return props ? { mail: now, props } : { declined: `the mail ${idInText(now.id)} is not a tour mail` }
}

export const TOUR_OFFER = kit.defineAction({
  id: "tour-offer",
  aiDescription:
    "Send the user a tour in a mail (only an AI in a workroom): the user opens it from the mailbox when they like and walks through its spots, one speech bubble each, and can watch it again later. title names the tour in the mailbox. " +
    TOUR_SPOTS_AI_DESCRIPTION +
    " Until the user first ends the tour, you are waiting for the user. You are told once how it ended (finished or stopped, and how many spots the user saw). Take it back with tour-withdraw. Leave on out.",
  title: "Send a tour",
  target: MAIL.id,
  reads: (_, actor) => readsMailSender(actor),
  args: z.strictObject({ title: TourMailSchema.shape.title, spots: TourMailSchema.shape.spots }),
  describeArgs: catalog => z.strictObject({ title: TourMailSchema.shape.title, spots: tourSpotsArgs(catalog) }),
  run: (now, args, ctx) => {
    if (now !== "none") return { declined: "this sends a new tour mail: leave on out" }
    if (!isAI(ctx.actor) || workroomOfActor(ctx.actor) === NO_WORKROOM)
      return { declined: "only an AI in a workroom sends a tour" }
    const refused = tourSpotsRefused(ctx.catalog, args.spots)
    if (refused !== SPOTS_FIT) return { declined: refused }
    const added = mailAdded(ctx, {
      mail: TOUR_MAIL.id,
      from: fromName(workroomNameIn(ctx, workroomOfActor(ctx.actor))),
      sentAt: ctx.now,
      props: { title: args.title, spots: args.spots, state: "offered" } satisfies TourMailProps,
    })
    if ("declined" in added) return added
    return { next: added.next, result: { mail: added.next.id } }
  },
})

export const TOUR_WITHDRAW = kit.defineAction({
  id: "tour-withdraw",
  aiDescription:
    "Take back the tour mail named by on.record that your workroom sent (only that AI): the user can no longer watch it, and you stop waiting for the user. Refused once the user has ended it.",
  title: "Take back a tour",
  target: MAIL.id,
  args: z.strictObject({}),
  run: (now, _, ctx) => {
    const on = tourOn(now)
    if ("declined" in on) return on
    if (!isAI(ctx.actor) || on.mail.sender?.workroom !== workroomOfActor(ctx.actor))
      return { declined: "only the AI of the workroom that sent the tour takes it back" }
    if (on.props.state !== "offered") return { declined: `the tour is ${on.props.state} already` }
    return { next: { ...on.mail, props: { ...on.props, state: "withdrawn" } }, result: {} }
  },
})

export const TOUR_REPORT = kit.defineAction({
  id: "tour-report",
  aiDescription:
    "Done by the user's window when the user ends the tour of the tour mail named by on.record (only the user). The first end is kept and told to the AI that sent it; later ends change nothing.",
  title: "End a tour",
  target: MAIL.id,
  userOnly: true,
  bulk: "alone", // 終えた事は、同じ処理のほかのアクションが断られても変わらない
  reads: () => READS_MAIL_SENDER_ROOMS(),
  args: z.strictObject({ outcome: z.enum(["finished", "stopped"]), seen: z.number().int().min(1) }),
  run: (now, args, ctx) => {
    const on = tourOn(now)
    if ("declined" in on) return on
    // 初めて終えたときだけ残して知らせる（見直して終えたときと、取り下げたあとは何も変えない）
    if (on.props.state !== "offered") return { next: on.mail, result: {} }
    const seen = Math.min(args.seen, on.props.spots.length)
    const next = { ...on.mail, props: { ...on.props, state: args.outcome, seen } satisfies TourMailProps }
    const room = on.mail.sender?.workroom
    const name = room === undefined ? NO_NAME : workroomNameIn(ctx, room)
    const ended = args.outcome === "finished" ? "watched to the end" : "stopped partway"
    return {
      next,
      result: {},
      ...(name !== NO_NAME
        ? {
            payloads: [
              {
                to: { workroom: name },
                text: `The user ${ended} the tour "${on.props.title}" (mail ${idInText(on.mail.id)}), seeing ${seen} of ${on.props.spots.length} spots.`,
                noRecipient: "skip" as const,
              },
            ],
          }
        : {}),
    }
  },
})

// 送り手の名前（ワークルームの名前が引けなければ AI）
const fromName = (name: string | typeof NO_NAME): string => (name === NO_NAME ? "AI" : name)
