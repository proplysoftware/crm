import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3"
import { Config, Context, Effect, Layer, Option } from "effect"

export class Storage extends Context.Service<
  Storage,
  {
    readonly enabled: boolean
    readonly remove?: (key: string) => Effect.Effect<boolean>
    readonly read?: (key: string) => Effect.Effect<Uint8Array | null>
    readonly put: (key: string, bytes: Uint8Array, contentType: string) => Effect.Effect<boolean>
  }
>()("@proply/storage/Storage") {
  static readonly layer = Layer.effect(
    Storage,
    Effect.gen(function* () {
      const bucket = (yield* Config.withDefault(Config.String("S3_BUCKET"), "")).trim()
      if (!bucket) return Storage.of({ enabled: false, put: () => Effect.succeed(false) })
      const region = yield* Config.withDefault(Config.String("S3_REGION"), "auto")
      const endpoint = yield* Config.option(Config.String("S3_ENDPOINT"))
      const client = new S3Client({
        region,
        ...(Option.isSome(endpoint) && endpoint.value.trim() ? { endpoint: endpoint.value } : {}),
      })
      return Storage.of({
        enabled: true,
        remove: (key) =>
          Effect.tryPromise((signal) =>
            client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }), {
              abortSignal: signal,
            }),
          ).pipe(
            Effect.as(true),
            Effect.orElseSucceed(() => false),
          ),
        read: (key) =>
          Effect.tryPromise(async (signal) => {
            const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }), {
              abortSignal: signal,
            })
            return result.Body ? result.Body.transformToByteArray() : null
          }).pipe(Effect.orElseSucceed(() => null)),
        put: (key, bytes, contentType) =>
          Effect.tryPromise((signal) =>
            client.send(
              new PutObjectCommand({
                Bucket: bucket,
                Key: key,
                Body: bytes,
                ContentType: contentType,
              }),
              { abortSignal: signal },
            ),
          ).pipe(
            Effect.as(true),
            Effect.orElseSucceed(() => false),
          ),
      })
    }),
  )
}
