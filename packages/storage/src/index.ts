import { S3Client } from "@aws-sdk/client-s3"
import { Config, Context, Effect, Layer, Option } from "effect"

export class Storage extends Context.Service<
  Storage,
  {
    readonly client: S3Client
    readonly bucket: string
  }
>()("@proply/storage/Storage") {
  static readonly layer = Layer.effect(
    Storage,
    Effect.gen(function* () {
      const bucket = yield* Config.String("S3_BUCKET")
      const region = yield* Config.withDefault(Config.String("S3_REGION"), "auto")
      const endpoint = yield* Config.option(Config.String("S3_ENDPOINT"))
      const client = new S3Client({
        region,
        ...(Option.isSome(endpoint) ? { endpoint: endpoint.value } : {}),
      })
      return Storage.of({ client, bucket })
    }),
  )
}
