import { Config, Effect, Option, Redacted, Schema } from "effect"

const nonBlank = (value: string): Option.Option<string> => {
  const trimmed = value.trim()
  return trimmed.length > 0 ? Option.some(trimmed) : Option.none()
}

export const optionalText = (name: string): Effect.Effect<Option.Option<string>> =>
  Config.option(Config.String(name)).pipe(
    Effect.map(Option.flatMap(nonBlank)),
    Effect.orElseSucceed(() => Option.none()),
  )

export const optionalSecret = (
  name: string,
): Effect.Effect<Option.Option<Redacted.Redacted<string>>> =>
  optionalText(name).pipe(Effect.map(Option.map((value) => Redacted.make(value))))

const FlagText = Schema.Literals(["true", "yes", "on", "1", "y", "false", "no", "off", "0", "n"])
const decodeFlag = Schema.decodeUnknownOption(FlagText)
const TRUE_FLAGS: ReadonlySet<string> = new Set(["true", "yes", "on", "1", "y"])

export const flag = (name: string, fallback: boolean): Effect.Effect<boolean> =>
  optionalText(name).pipe(
    Effect.map((value) =>
      value.pipe(
        Option.flatMap((text) => decodeFlag(text.toLowerCase())),
        Option.map((text) => TRUE_FLAGS.has(text)),
        Option.getOrElse(() => fallback),
      ),
    ),
  )

export const choice = <const L extends ReadonlyArray<string>>(
  name: string,
  literals: L,
  fallback: L[number],
): Effect.Effect<L[number]> => {
  const decode = Schema.decodeUnknownOption(Schema.Literals(literals))
  return optionalText(name).pipe(
    Effect.map((value) =>
      value.pipe(
        Option.flatMap((text) => decode(text.toLowerCase())),
        Option.getOrElse(() => fallback),
      ),
    ),
  )
}

export const urlOr = (name: string, fallback: string): Effect.Effect<string> =>
  optionalText(name).pipe(
    Effect.map((value) =>
      value.pipe(
        Option.filter((text) => URL.canParse(text)),
        Option.map((text) => text.replace(/\/+$/, "")),
        Option.getOrElse(() => fallback),
      ),
    ),
  )
