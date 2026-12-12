import { Effect } from "effect"
import { Database, documents } from "@proply/db"
import { Storage } from "@proply/storage"
import type { Issue } from "@proply/contracts/maintenance"
import { reportPdf, storeFile } from "../accounting/pdf"
import { fail } from "./domain"
import { attach, hash, scopeOf, type Scope } from "./store"

export const landlordNotice = Effect.fn("Repair.landlordNotice")(function* (
  p: Scope,
  userId: string,
  i: Issue,
  body: string,
  at: Date,
) {
  const title = "Formal repair notice " + i.reference
  const pdf = yield* reportPdf(title, [
    i.target.label,
    "Prepared " + at.toISOString(),
    i.title,
    "",
    ...body.split(/\r?\n/),
  ]).pipe(Effect.mapError(() => fail("Could not generate the notice.", "UNAVAILABLE")))
  const file = yield* attach(
    p,
    { issueId: i.id },
    {
      name: i.reference + "-notice-" + i.version + ".pdf",
      mediaType: "application/pdf",
      content: Buffer.from(pdf).toString("base64"),
    },
  )
  yield* Effect.gen(function* () {
    const storage = yield* Storage
    if (!storage.enabled) return
    const key = yield* storeFile(p.organisationId + "/maintenance/" + i.id, pdf).pipe(
      Effect.mapError(() => fail("The document vault is unavailable.", "UNAVAILABLE")),
    )
    yield* (yield* Database)
      .insert(documents)
      .values({
        ...scopeOf(p),
        id: file.id,
        title,
        linkedEntityId: i.id,
        storageKey: key,
        sha256: hash(pdf),
        category: "general",
        createdBy: userId,
      })
      .pipe(Effect.orDie)
  }).pipe(
    Effect.provide(Storage.layer),
    Effect.mapError(() => fail("The document vault is unavailable.", "UNAVAILABLE")),
  )
  return file
})
