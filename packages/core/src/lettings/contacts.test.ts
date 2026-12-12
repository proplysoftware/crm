import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { lettingsAddContact } from "./contacts"
import { services, withLetting } from "./fixtures"

describe.skipIf(!hasDatabase)("Lettings contact creation", () =>
  layer(services, { excludeTestServices: true })("shared parties", (test) => {
    test.effect("normalises, deduplicates, scopes and replays an applicant contact", () =>
      withLetting((f) =>
        Effect.gen(function* () {
          const { actor, listingId } = f
          const input = {
            listingId,
            requestId: crypto.randomUUID(),
            kind: "person",
            displayName: "Joint tenant",
            email: "New@Example.Test",
            phone: "07123 456789",
          } as const
          const contact = yield* lettingsAddContact(actor, input)
          assert.equal(contact.email, "new@example.test")
          assert.equal(contact.phone, "+447123456789")
          assert.equal((yield* lettingsAddContact(actor, input)).id, contact.id)
          yield* Effect.flip(
            lettingsAddContact(actor, {
              ...input,
              requestId: crypto.randomUUID(),
              email: null,
              phone: "+447123456789",
            }),
          )
          yield* Effect.flip(lettingsAddContact({ ...actor, branchIds: [] }, input))
          yield* Effect.flip(lettingsAddContact(actor, { ...input, displayName: "Another party" }))
          const result = yield* f.act({
            _tag: "createApplication",
            listingId,
            ...f.proposal,
            members: [
              ...f.proposal.members,
              { partyId: contact.id, role: "tenant", dateOfBirth: "1990-01-01" },
            ],
          })
          assert.equal(result.kind, "application")
        }),
      ),
    )
  }),
)
