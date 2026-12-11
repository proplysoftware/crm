import { Effect, Schema } from "effect"

export class InvalidStoredData extends Schema.TaggedError<InvalidStoredData>()(
  "InvalidStoredData",
  {
    table: Schema.String,
    column: Schema.NullOr(Schema.String),
    rowId: Schema.String,
    message: Schema.String,
  },
) {}

export interface StoredLocation {
  readonly table: string
  readonly column?: string
  readonly rowId: string
}

const invalid = (location: StoredLocation, message: string) =>
  new InvalidStoredData({
    table: location.table,
    column: location.column ?? null,
    rowId: location.rowId,
    message,
  })

export const decodeStored =
  <S extends Schema.Decoder<unknown>>(schema: S, location: StoredLocation) =>
  (input: unknown): Effect.Effect<S["Type"], InvalidStoredData> =>
    Schema.decodeUnknownEffect(schema)(input).pipe(
      Effect.mapError((error) => invalid(location, error.message)),
    )

export const encodeStored =
  <A, I>(schema: Schema.Codec<A, I>, location: StoredLocation) =>
  (value: A): Effect.Effect<I, InvalidStoredData> =>
    Schema.encodeEffect(schema)(value).pipe(
      Effect.mapError((error) => invalid(location, error.message)),
    )

export const Jsonb = {
  decode: decodeStored,
  encode: encodeStored,
} as const
