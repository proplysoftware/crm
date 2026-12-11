import { Effect, Layer, Option } from "effect"

import { Auth } from "@proply/auth/effect"
import { Sessions } from "@proply/core/platform"

export const SessionsLive = Layer.effect(
  Sessions,
  Effect.gen(function* () {
    const auth = yield* Auth
    return Sessions.of({
      current: (headers) =>
        auth.getSession(headers).pipe(
          Effect.map(
            Option.map((session) => ({
              userId: session.user.id,
              email: session.user.email,
              name: session.user.name,
            })),
          ),
          Effect.orDie,
        ),
    })
  }),
).pipe(Layer.provide(Auth.layer))
