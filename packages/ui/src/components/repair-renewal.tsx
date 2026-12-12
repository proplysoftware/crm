import type { RenewalInfo, RenewalSubmission, Receipt } from "@proply/contracts/maintenance"
import {
  ActionForm,
  Attachment,
  Field,
  Section,
  RepairState,
  amount,
  attachment,
  human,
  value,
} from "./repair-forms"

export function RenewalInstructions() {
  return (
    <Section title="Insurance and trade registrations">
      <p>
        Open the private link in your agency’s certificate request. Each link accepts one PDF for
        the named credential.
      </p>
      <p>
        If the link has expired or the company details are wrong, ask the agency for a new link.
      </p>
    </Section>
  )
}
export function RepairRenewal({
  query,
  done,
  submit,
}: {
  query: {
    data: typeof RenewalInfo.Type | undefined
    isPending: boolean
    isError: boolean
    refetch: () => unknown
  }
  done: boolean
  submit: (data: RenewalSubmission) => Promise<Receipt>
}) {
  if (done)
    return (
      <Section title="Certificate received">
        <p role="status">Your agency will check the document before updating your registration.</p>
      </Section>
    )
  if (query.isPending) return <RepairState busy />
  if (query.isError || !query.data)
    return (
      <RepairState retry={query.refetch}>
        This request is unavailable. Check the link or contact the agency.
      </RepairState>
    )
  const { name, kind } = query.data
  const insurance = kind === "pli" || kind === "employers_liability"
  return (
    <Section title={name} hint="Submit the current certificate for agency review.">
      <h2 className="text-lg font-semibold">
        {kind === "pli" ? "Public liability insurance" : human(kind)}
      </h2>
      <ActionForm
        label="Send for verification"
        submit={async (f) =>
          submit({
            file: await attachment(f),
            reference: value(f, "reference"),
            expiryDate: value(f, "expiryDate"),
            coverPence: insurance ? amount(f, "cover") : 0,
          })
        }
      >
        <Field name="reference" label={insurance ? "Policy number" : "Registration number"} />
        <Field name="expiryDate" label="Expiry date" type="date" />
        {insurance && <Field name="cover" label="Amount of cover (£)" type="decimal" />}
        <Attachment type="pdf" label="Certificate PDF" />
      </ActionForm>
    </Section>
  )
}
