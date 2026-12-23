# AWS のアイコンの写し

構成図に置く AWS のサービスアイコン。awslabs/aws-icons-for-plantuml（https://github.com/awslabs/aws-icons-for-plantuml ）のタグ `v23.1`（コミット b788ba79e8cd028be274761f0fadd8bf3b711acd）の `dist/` の PNG から写した。変えたのはファイル名だけで、中身は上流とバイト単位で同じ。

- 著作権者: Amazon Web Services, Inc.
- ライセンス: アイコンは Creative Commons Attribution-NoDerivatives 2.0（CC BY-ND 2.0。`LICENSE`）。上流の README の説明による。上流のコード（MIT）は写していない
- 置き場: `web/src/plugins/aws-icons/files/`

## 使い方の条件

- 絵を変えない。色を替える・縦横の比を変える・切り抜く・別の形式に作り直すことをしない。暗い紙で使う絵は、上流が配る `_Dark` の絵
- CC BY-ND 2.0 が許すのは著作権の分だけで、AWS の商標の決まり（https://aws.amazon.com/trademark-guidelines/ ）は別にある
- matomezu は AWS の製品でなく、AWS の後援や承認を受けていない

## 版を上げるとき

上流の同じ道の PNG で置き換え、上のタグとコミットと、下の表の SHA-256 を書き直す（表とファイルが合うことをテストが見張る）。

## ファイル

| ファイル | 上流の道 | SHA-256 |
|---|---|---|
| `ec2.png` | `dist/Compute/EC2.png` | `7cd2bef0daa55d3fc97c03707ae3ebf1c5953043969a94e65e0b66c4d533b0ed` |
| `ec2-auto-scaling.png` | `dist/Compute/EC2AutoScaling.png` | `6d8aa02d122f1f4ec5ad154d99c2dc80e3f4cf577a4aaa35f869a2695fc6dd47` |
| `lambda.png` | `dist/Compute/Lambda.png` | `c10101a20a279b47c66caaf8adb54aedaad4735a27ad54075e1d200a15af55e1` |
| `elastic-beanstalk.png` | `dist/Compute/ElasticBeanstalk.png` | `8721c6622c5e5535bd9da44714b21a645d7cf051e60558515651bb17bf5a9551` |
| `ecs.png` | `dist/Containers/ElasticContainerService.png` | `c3dcff02e52e0ec461882c45978ef80cfec1558c94ad2167707aa1fbad423c46` |
| `eks.png` | `dist/Containers/ElasticKubernetesService.png` | `551826cb5e4fbdb81d0ce01115223c7e79714b902100539ac93d3461b1620727` |
| `fargate.png` | `dist/Containers/Fargate.png` | `128fd1504eb07aed8dffe1a403f04f4b79419be20c0ffe0ede78ec57536090a2` |
| `ecr.png` | `dist/Containers/ElasticContainerRegistry.png` | `7b741d10fd1269cf563ee1b0ea6e33a430cdc80ba388a75e2dbd8ae274ae6b9a` |
| `s3.png` | `dist/Storage/SimpleStorageService.png` | `6715951abe7d964792afc3d36dec4e2f89e7d27df74d702ba75e575304a80d22` |
| `ebs.png` | `dist/Storage/ElasticBlockStore.png` | `c19b9e2f8eec3616d4812fcf8e38cfbce2eb8909bbe0b7dca73a059eccd9c2d3` |
| `efs.png` | `dist/Storage/EFS.png` | `a13dbd244ae233a94d8e85b924d558eb5b6c12bb4f61da9472a1979bc516546b` |
| `rds.png` | `dist/Database/RDS.png` | `aca87b56f1a06382e52a010e5db040ca4338ce8d484f72c2f0f6e0a4c3e0c2be` |
| `aurora.png` | `dist/Database/Aurora.png` | `d40b7141bfe19fe67a1ee67b4e7ba6a62b905edeef2bdf9f4358173251e04538` |
| `dynamodb.png` | `dist/Database/DynamoDB.png` | `e15ee090401abeafdfc4a3e3a31280354d1783c4170074f692796be330265b32` |
| `elasticache.png` | `dist/Database/ElastiCache.png` | `3edbfc1009143858540540c8bb2fc9115050daa9c43d1762dd7d945381f078f5` |
| `cloudfront.png` | `dist/NetworkingContentDelivery/CloudFront.png` | `b132df4f324863f9930a8a8de40afd4a706100d4f0cedaf301680e8dc72517d3` |
| `route-53.png` | `dist/NetworkingContentDelivery/Route53.png` | `4e655fa9c25359ff9b74e5fd71bbff47676abb0bc5b0fe8c05132a7b5e947838` |
| `api-gateway.png` | `dist/NetworkingContentDelivery/APIGateway.png` | `c220cf32987bf162c2a6233589e7c39a259a45c33410b0bce0e7a4a8aa6e6eea` |
| `application-load-balancer.png` | `dist/NetworkingContentDelivery/ElasticLoadBalancingApplicationLoadBalancer.png` | `d9dd545eb3751975595194238fb9252072af8bb87a96b6fc3d5e2ccc031bb641` |
| `network-load-balancer.png` | `dist/NetworkingContentDelivery/ElasticLoadBalancingNetworkLoadBalancer.png` | `890f76cba5bf755d47b964a9a6c33730180af44e3d89b2320e1df72c781d7d3b` |
| `internet-gateway.png` | `dist/NetworkingContentDelivery/VPCInternetGateway.png` | `752e45b79e43101cdf027470e915973d7b86dcef4cff9ad66cc6e7b918bf9754` |
| `nat-gateway.png` | `dist/NetworkingContentDelivery/VPCNATGateway.png` | `d808af49670cdaf815266f2547b6e6ca244087714a0831f46500871557e82eb7` |
| `vpc-endpoints.png` | `dist/NetworkingContentDelivery/VPCEndpoints.png` | `aa5d839c6b18d98d262c7ad9e9549f113d2c3f3258d191b0278535499094600d` |
| `transit-gateway.png` | `dist/NetworkingContentDelivery/TransitGateway.png` | `65627724087a40baf3489c3037a0c644ba797807c05fe1880511a6215e697d89` |
| `direct-connect.png` | `dist/NetworkingContentDelivery/DirectConnect.png` | `bda1e6fa021700c434d5ecfdf218eab00198200172e122f2277e8b28dce1b1ea` |
| `site-to-site-vpn.png` | `dist/NetworkingContentDelivery/SitetoSiteVPN.png` | `5ee1425bc97b6537562c6afe304526e1d18293f896affcbdfe03302b969aa41c` |
| `iam.png` | `dist/SecurityIdentityCompliance/IdentityandAccessManagement.png` | `a3e65cb907bfd9af17d6ef6d42da746461fdac191696d7f818682349a8795d55` |
| `cognito.png` | `dist/SecurityIdentityCompliance/Cognito.png` | `3ce10fc1d162642cb45b3a9b4539b53ec60b9e91a621b43b10103fea3f10be66` |
| `waf.png` | `dist/SecurityIdentityCompliance/WAF.png` | `b37a7763bcca498d9fe4594f16ec93d222a0456b31fc3653dd859f399827e64e` |
| `shield.png` | `dist/SecurityIdentityCompliance/Shield.png` | `9dabec1ad75b3f1f70f3bf90bc88e3ad19d52e3d0a747278efe3bd1a38b08b87` |
| `secrets-manager.png` | `dist/SecurityIdentityCompliance/SecretsManager.png` | `cc96442f09e220c210022d0b3cd5978cee7fcdca8b35855ce784f22495eafdbd` |
| `kms.png` | `dist/SecurityIdentityCompliance/KeyManagementService.png` | `cc75037a001f75be5ce96aef9660077b29089d26bf87a0458cc5f57ff42070eb` |
| `certificate-manager.png` | `dist/SecurityIdentityCompliance/CertificateManager.png` | `747678d9f41f9ab33cc79b7eab5bb056d9af52a94e1dbf79f7789a6083dd6a2a` |
| `sqs.png` | `dist/ApplicationIntegration/SimpleQueueService.png` | `09f5e701a039a8101b6467224851db0bb752b33027c6c533621f9c100da306bb` |
| `sns.png` | `dist/ApplicationIntegration/SimpleNotificationService.png` | `e33968ebc85ce257f3f92608f385eaff09c2d501dcbcec44e8ee6f668259091a` |
| `eventbridge.png` | `dist/ApplicationIntegration/EventBridge.png` | `dd1b23d029e338ab13119f8617c19f578e3254ab2e91a76562d61833273b4426` |
| `step-functions.png` | `dist/ApplicationIntegration/StepFunctions.png` | `1f2f49f53facc8a87362029d2045daa9847e0fe7872fe921b9fee74f7d51e666` |
| `ses.png` | `dist/BusinessApplications/SimpleEmailService.png` | `ede5700ab51609893e95c1792d2bea9ae37c9c8d1c9ffc0ca6d6457ccf1f43b1` |
| `cloudwatch.png` | `dist/ManagementGovernance/CloudWatch.png` | `bff48c147d824c98be094794975e628b666d0a46e90378cf0265225aee27c802` |
| `cloudtrail.png` | `dist/ManagementGovernance/CloudTrail.png` | `2dff0e49837292f197db929235eee19d1480166688d50b0248caaeb523b0bc04` |
| `cloudformation.png` | `dist/ManagementGovernance/CloudFormation.png` | `7dbffb8edbfc52a21c9861d8c9be905b9baececffc869f5c84ff461b4020e18e` |
| `codepipeline.png` | `dist/DeveloperTools/CodePipeline.png` | `1ce617341edc119cbb11ed216ef6ad126bf48bf5ac5c5709c1ecf2bdf9d88983` |
| `redshift.png` | `dist/Analytics/Redshift.png` | `36e927335d935fb3f624af32f858cadcc6f6c97a91e70344924f826e1f0e6e58` |
| `athena.png` | `dist/Analytics/Athena.png` | `4276b8d2f25799688cd171d072c5ab63af090178e5d2a04924e64843c99b2d78` |
| `glue.png` | `dist/Analytics/Glue.png` | `fb52608b397a5fcdb4148bd1d041eea56e4ace4cf9492dadae26acf9146ffa63` |
| `kinesis.png` | `dist/Analytics/Kinesis.png` | `bc8cf72688826f6daa80e2c8a7447251f034ae6e54243467698421a5e626c7d4` |
| `opensearch.png` | `dist/Analytics/OpenSearchService.png` | `b988524c5672b46be3ced87a42715437e9a87775c71e614e371a443591f0f84d` |
| `bedrock.png` | `dist/ArtificialIntelligence/Bedrock.png` | `8c93dfb201251a53f30fe87ddf1a48bcbecbc5dc7007f791d2381665a70bd2be` |
| `sagemaker-ai.png` | `dist/ArtificialIntelligence/SageMakerAI.png` | `fd73b9774d4b20e06fd2373d21e7596d0058527283093581d9339fcbf9425d53` |
| `user.png` | `dist/General/User.png` | `898cfc46c46876cd845a5678bcf05f3b62067bd6004303b6acdd019040532f19` |
| `user-dark.png` | `dist/General/User_Dark.png` | `71a5164ccc463a6df0378160b7914d258d0c6387ccf93a3cf42c0f9078f93431` |
| `users.png` | `dist/General/Users.png` | `2c61f0a5322d1ab0d5b8e7ebced6c3e506408e724375e5652b1e861dd32ffee3` |
| `users-dark.png` | `dist/General/Users_Dark.png` | `249e82854341cbcc4a9704efb585fddf32717f254efe3819f023890d2efc93e5` |
| `client.png` | `dist/General/Client.png` | `116d7baf828d12dcf0b9a04373f46cdef5c79349866485b100eb12df312f823c` |
| `client-dark.png` | `dist/General/Client_Dark.png` | `400885a4efcd1ee0747088a25645c71d849c75e5c87b0a557df6e5c8e6ec22a4` |
| `internet.png` | `dist/General/Internet.png` | `5fa295497d8cd5c137e7b46e64a06e138ccd1e7e0a50bec159c269128cb56aab` |
| `internet-dark.png` | `dist/General/Internet_Dark.png` | `b9ecd6a56224a745bf711317f54255e8852338a6019100b81ea1a99a0187cbdd` |
| `aws-cloud.png` | `dist/Groups/AWSCloud.png` | `814a5f864ed6bef9b5caa434175a760a4a8ae11abea7a3d1b9bbb84333ad690f` |
| `aws-cloud-dark.png` | `dist/Groups/AWSCloud_Dark.png` | `15e3f08b50550d4854f574b8c1265afef61bc0252023a1731f0d9ab2c6e64c0a` |
| `vpc.png` | `dist/Groups/VPC.png` | `a96043dbd64b1c98e4ec646d6638324de278e97cf9662c2fe5228e6c23e891a2` |
| `public-subnet.png` | `dist/Groups/PublicSubnet.png` | `dd897b4ec4098f9c735e36510393a020a077878938c4c8526303a7365ee83418` |
| `private-subnet.png` | `dist/Groups/PrivateSubnet.png` | `2e0f6d007363fda4528a6ce31853fd0b1227c0685de6056b3184823adc0c632f` |
| `region.png` | `dist/Groups/Region.png` | `9ef52917bc98dfd72fd7c29869e667a90d9b25bb73856dc378632465f4d07612` |
| `aws-account.png` | `dist/Groups/AWSAccount.png` | `38894362cb9954dadf6b1768a5c2858a8efa013ccdef596b576da9f7a23c0aa3` |
