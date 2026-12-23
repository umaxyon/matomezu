// AWS の構成図。絵の中心を揃えるため、言語ごとのキャプションの幅を含めて左上を求める。
import { ART_LOOK, type ExampleDef, figureLayout } from "../../base"
import { kit } from "./kit"

function service(id: string, icon: string, caption: string, cx: number, cy: number, side = 48) {
  const { figure } = figureLayout({
    figure: { w: side, h: side },
    wrap: ART_LOOK.maxW,
    caption,
    align: "center",
  })
  return {
    id,
    item: "@matomezu/service-icon:shape-service-icon",
    x: cx - figure.x - side / 2,
    y: cy - figure.y - side / 2,
    props: { icon: `@matomezu/aws-icons:${icon}`, caption, side },
  }
}

const borders = {
  "aws-cloud": "#242f3e",
  region: "#00a4a6",
  vpc: "#8c4fff",
  "public-subnet": "#7aa116",
  "private-subnet": "#00a4a6",
}

function group(
  id: string,
  icon: keyof typeof borders,
  name: string,
  x: number,
  y: number,
  w: number,
  h: number,
  shapes: readonly object[],
) {
  return {
    id,
    item: "@matomezu/box:shape-nest-box",
    x,
    y,
    w,
    h,
    props: { icon: `@matomezu/aws-icons:${icon}`, color: borders[icon], fillMode: "outline", outlineWidth: 2 },
    blocks: [{ id: `${id}-name`, text: `**${name}**`, align: "left" }],
    shapes,
  }
}

const arrow = (from: string, to: string, props: object = {}) => ({
  id: `${from}-to-${to}`,
  item: "@matomezu/line:connector-line",
  from,
  to,
  props: { route: "elbow", endHead: "open", ...props },
})

export const AWS_API_EXAMPLE: ExampleDef = {
  id: kit.name("aws-api"),
  usageTour: "@matomezu/base:page-tour",
  title: kit.message("AWS serverless API"),
  whenToUse: kit.message("To trace an API request from the client to storage"),
  aiDescription:
    "A serverless order API. Place the client outside AWS Cloud and connect API Gateway, Lambda and DynamoDB in a row. Label each arrow with the request or operation.",
  content: t => ({
    paper: "@matomezu/base:a4",
    orientation: "landscape",
    items: [
      service("client", "client", t(kit.message("Client")), 106, 390, 72),
      group("cloud", "aws-cloud", "AWS Cloud", 198, 244, 856, 306, [
        service("api", "api-gateway", "Amazon API Gateway", 170, 146, 72),
        service("function", "lambda", "AWS Lambda", 444, 146, 72),
        service("orders", "dynamodb", "Amazon DynamoDB", 710, 146, 72),
      ]),
      arrow("client", "api", { caption: "POST /orders", captionAt: 0.58, captionOffset: 16 }),
      arrow("api", "function", { caption: "Invoke", captionOffset: 16 }),
      arrow("function", "orders", { caption: "PutItem", captionOffset: 16 }),
    ],
  }),
}

// 公開・非公開のサブネットをゾーンごとに縦に並べる。両方の EC2 が主系に接続し、待機系への複製だけを破線にする。
export const AWS_WEB_EXAMPLE: ExampleDef = {
  id: kit.name("aws-web"),
  usageTour: "@matomezu/base:page-tour",
  title: kit.message("AWS web app with a VPN"),
  whenToUse: kit.message("To show a web app across two zones and its connection to a data center"),
  aiDescription:
    "A two-zone web application in Tokyo. Use official AWS icons and color-matched outline groups. Attach the internet gateway and Site-to-Site VPN to the VPC edges. Show CloudFront origins, public and private subnets, load balancing and RDS replication. Use right-angle connectors and a dashed arrow for replication.",
  content: t => {
    const m = (key: Parameters<typeof kit.message>[0]) => t(kit.message(key))
    const zone = (az: string, x: number, role: string) => [
      group(`public-${az}`, "public-subnet", `${m("Public subnet")} · AZ ${az}`, x, 70, 252, 86, [
        {
          id: `cidr-${az}`,
          item: "@matomezu/box:shape-heading",
          x: 85,
          y: 44,
          props: { text: az === "a" ? "10.0.0.0/24" : "10.0.1.0/24", fontSize: 15 },
        },
      ]),
      group(`private-${az}`, "private-subnet", `${m("Private subnet")} · AZ ${az}`, x, 178, 252, 272, [
        service(`ec2-${az}`, "ec2", "Amazon EC2", 126, 88),
        service(`db-${az}`, "rds", `Amazon RDS\n${role}`, 126, 190),
      ]),
    ]
    return {
      paper: "@matomezu/base:a4",
      orientation: "landscape",
      items: [
        service("users", "users", m("Users"), 72, 104),
        group("cloud", "aws-cloud", "AWS Cloud", 146, 22, 746, 750, [
          service("dns", "route-53", "Amazon Route 53", 157, 82),
          service("cdn", "cloudfront", "Amazon CloudFront", 373, 82),
          group("tokyo", "region", m("Tokyo Region"), 20, 130, 706, 600, [
            service("assets", "s3", "Amazon S3", 565, 44),
            group("network", "vpc", "VPC", 24, 108, 658, 470, [
              {
                ...service("gateway", "internet-gateway", "Internet gateway", 329, 0),
                edgeAttachment: { side: "top", ratio: 0.5 },
              },
              {
                ...service("vpn", "site-to-site-vpn", "", 658, 266),
                edgeAttachment: { side: "right", ratio: 266 / 470 },
              },
              service("alb", "application-load-balancer", "ALB", 329, 106),
              ...zone("a", 20, m("Primary")),
              ...zone("b", 386, m("Standby")),
            ]),
          ]),
        ]),
        { id: "office", item: "@matomezu/art:shape-server", x: 966, y: 494, props: { caption: m("Data center") } },
        arrow("users", "dns"),
        arrow("users", "cdn", { exitAt: 0.125, enterAt: 0.125, via: [60] }),
        arrow("cdn", "assets", { exitAt: 0.375, enterAt: 0.125 }),
        arrow("cdn", "gateway"),
        arrow("gateway", "alb"),
        arrow("alb", "ec2-a", { exitAt: 0.875, enterAt: 0.125 }),
        arrow("alb", "ec2-b", { exitAt: 0.375, enterAt: 0.125 }),
        arrow("ec2-a", "db-a"),
        arrow("ec2-b", "db-a", { exitOn: "figure", exitAt: 0.875, enterAt: 0.125, enterOn: "figure" }),
        arrow("db-a", "db-b", { route: "straight", dash: "dashed", exitOn: "figure", enterOn: "figure" }),
        arrow("office", "vpn", { caption: "VPN", captionOffset: 16, captionAt: 0.48 }),
      ],
    }
  },
}
