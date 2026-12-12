import { Context, Effect, Layer, Ref } from "effect"

import { IDS } from "./config"

export const IdPrefix = {
  repair: "mnt",
  workOrder: "wo",
  quote: "quo",
  organisation: "org",
  branch: "br",
  brand: "brd",
  property: "prop",
  decant: "dct",
  party: "pty",
  lettingsOffer: "lof",
  application: "app",
  tenancy: "ten",
  tenancyTerm: "trm",
  holding: "hd",
  lettingCheck: "lck",
  lettingReminder: "lrm",
  viewing: "vw",
  viewingEnquiry: "veq",
  siteVisit: "vst",
  keySet: "ks",
  keyCheckout: "kco",
  requirement: "req",
  propertyMatch: "mat",
  valuation: "val",
  leg: "leg",
  appointment: "appt",
  comparable: "cmp",
  marketTransaction: "mkt",
  marketImport: "imp",
  pack: "pack",
  packTemplate: "tpl",
  report: "rpt",
  reportView: "rvw",
  instruction: "ins",
  salesOffer: "off",
  propertySale: "sale",
  chainMember: "link",
  solicitor: "sol",
  salesDocument: "sdoc",
  listing: "lst",
  verification: "ver",
  programme: "prg",
  occurrence: "occ",
  complianceFile: "cfile",
  complianceBlock: "cblk",
  complianceHold: "hold",
  task: "task",
  note: "note",
  media: "med",
  testimonial: "tst",
  changeLog: "chg",
  outbox: "evt",
  audit: "aud",
  message: "msg",
} as const

export type IdKind = keyof typeof IdPrefix

const BASE32_ALPHABET = "abcdefghijklmnopqrstuvwxyz234567"
const BASE32_BITS = 5
const BYTE_BITS = 8
const BASE32_MASK = 0b11111

export const encodeBase32 = (bytes: Uint8Array): string => {
  let output = ""
  let buffer = 0
  let bits = 0
  for (const byte of bytes) {
    buffer = (buffer << BYTE_BITS) | byte
    bits += BYTE_BITS
    while (bits >= BASE32_BITS) {
      bits -= BASE32_BITS
      output += BASE32_ALPHABET.charAt((buffer >>> bits) & BASE32_MASK)
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET.charAt((buffer << (BASE32_BITS - bits)) & BASE32_MASK)
  }
  return output
}

export const formatId = (kind: IdKind, body: string): string => `${IdPrefix[kind]}_${body}`

export const TOKEN_PREFIX = "tok"

const randomBytes = (length: number): Uint8Array => crypto.getRandomValues(new Uint8Array(length))

export class Ids extends Context.Service<
  Ids,
  {
    readonly make: (kind: IdKind) => Effect.Effect<string>
    readonly token: Effect.Effect<string>
  }
>()("@proply/core/platform/Ids") {
  static readonly layer = Layer.succeed(
    Ids,
    Ids.of({
      make: (kind) => Effect.sync(() => formatId(kind, encodeBase32(randomBytes(IDS.idBytes)))),
      token: Effect.sync(() => `${TOKEN_PREFIX}_${encodeBase32(randomBytes(IDS.tokenBytes))}`),
    }),
  )

  static readonly layerTest = Layer.effect(
    Ids,
    Effect.gen(function* () {
      const counter = yield* Ref.make(0)
      const next = Ref.updateAndGet(counter, (n) => n + 1)
      return Ids.of({
        make: (kind) => Effect.map(next, (n) => formatId(kind, `test${n}`)),
        token: Effect.map(next, (n) => `${TOKEN_PREFIX}_test${n}`),
      })
    }),
  )
}
