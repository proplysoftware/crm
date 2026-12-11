import { Context, Effect, Layer, Schema } from "effect"

import { Database } from "@proply/db"

import { REFERENCES } from "./config"

export const ReferenceSeries = Schema.Literals([
  "VAL",
  "INS",
  "LOF",
  "APP",
  "TEN",
  "INV",
  "JNL",
  "CMP",
  "MNT",
  "PO",
  "DCT",
])
export type ReferenceSeries = typeof ReferenceSeries.Type

export const formatReference = (series: ReferenceSeries, value: number): string =>
  `${series}-${String(value).padStart(REFERENCES.digits, "0")}`

const SequenceRows = Schema.Array(Schema.Struct({ value: Schema.Int }))

export class References extends Context.Service<
  References,
  {
    readonly next: (organisationId: string, series: ReferenceSeries) => Effect.Effect<string>
  }
>()("@proply/core/platform/References") {
  static readonly layer = Layer.effect(
    References,
    Effect.gen(function* () {
      const db = yield* Database
      const sql = db.$client
      const next = Effect.fn("References.next")(function* (
        organisationId: string,
        series: ReferenceSeries,
      ) {
        const rows = yield* sql`
          INSERT INTO reference_sequences (organisation_id, name, value)
          VALUES (${organisationId}, ${series}, 1)
          ON CONFLICT (organisation_id, name)
          DO UPDATE SET value = reference_sequences.value + 1
          RETURNING value
        `.pipe(Effect.flatMap(Schema.decodeUnknownEffect(SequenceRows)), Effect.orDie)
        const [row] = rows
        if (row === undefined) return yield* Effect.die("Reference sequence returned no row")
        return formatReference(series, row.value)
      })
      return References.of({ next })
    }),
  )
}
