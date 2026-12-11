import { useState } from "react"
import {
  Credential,
  Trade,
  type Desk,
  type LinkRequest,
  type RenewalRequest,
  type StaffCommand,
  type Supplier,
  type Target,
  type Receipt,
} from "@proply/contracts/maintenance"
import {
  ActionForm,
  Documents,
  choice,
  gbp,
  type Download,
  Check,
  Field,
  Expand,
  Pick,
  Section,
  amount,
  decimal,
  display,
  human,
  maybeAmount,
  optionalValue,
  value,
  when,
} from "./repair-forms"
import { Badge } from "./badge"
import { Input } from "./input"

export interface Office {
  desk: Desk
  command: (command: StaffCommand, key: string) => Promise<Receipt>
  link: (input: LinkRequest) => Promise<string>
  renewal: (input: RenewalRequest) => Promise<string>
  renewalDocument: Download
  signedFile: (envelopeId: string) => Promise<void>
}
type InviteProps = Pick<Office, "link" | "desk"> &
  Pick<LinkRequest, "subjectId" | "partyId" | "kind"> & { target: Target }
export function Invite({ link, desk, kind, partyId, subjectId, target }: InviteProps) {
  const [url, setUrl] = useState("")
  const name = display([...desk.parties, ...desk.suppliers], partyId)
  return (
    <div className="grid min-w-0 gap-2">
      <p className="text-muted-foreground text-xs">{name}</p>
      <ActionForm
        label={"Send " + human(kind).toLowerCase() + " link"}
        secondary
        success="Link created"
        submit={async () => {
          setUrl(
            await link({
              branchId: desk.branchId,
              kind,
              partyId,
              subjectId,
              targetId: target.id,
              issueId: desk.issue?.id ?? null,
            }),
          )
        }}
      />
      {url && (
        <>
          <Input
            aria-label="Private repair link"
            readOnly
            value={url}
            onFocus={(e) => e.currentTarget.select()}
          />
          <ActionForm
            secondary
            label="Copy private link"
            success="Copied"
            submit={() => navigator.clipboard.writeText(url)}
          />
          <span className="text-xs text-muted-foreground">
            Share only with {name}. Email delivery requires a configured sender and recipient
            address.
          </span>
        </>
      )}
    </div>
  )
}
export function ActiveLinks({ desk, command }: Pick<Office, "desk" | "command">) {
  if (!desk.links.length) return null
  return (
    <Expand title={"Active links (" + desk.links.length + ")"}>
      {desk.links.map((l) => (
        <div key={l.id} className="grid gap-1 border-b pb-3">
          <strong>
            {human(l.kind)} for {display([...desk.parties, ...desk.suppliers], l.partyId)}
          </strong>
          <span className="text-muted-foreground">
            {desk.targets.find((t) => t.id === l.targetId)?.label}
          </span>
          <span>Expires {when(l.expiresAt)}</span>
          <ActionForm
            label="Revoke"
            secondary
            submit={(_, key) => command({ _tag: "revoke", grantId: l.id }, key)}
          />
        </div>
      ))}
    </Expand>
  )
}
function Renewals({ office, supplier }: { office: Office; supplier: Supplier }) {
  const { desk, command, renewal, renewalDocument } = office
  const [url, setUrl] = useState("")
  const requests = desk.renewals.filter((r) => r.contractorId === supplier.id)
  return (
    <Expand
      title={"Credential requests (" + requests.length + ")"}
      open={requests.some((r) => !!r.details)}
    >
      {requests.map((r) => (
        <div key={r.id} className="grid gap-2 border-b pb-3">
          <strong>{human(r.kind)}</strong>
          {r.details ? (
            <>
              <p>{r.details.reference}</p>
              <span>Expires {r.details.expiryDate}</span>
              {!!r.details.coverPence && <span>Cover {gbp(r.details.coverPence)}</span>}
              <Documents
                download={renewalDocument}
                files={[{ id: r.id, name: r.details.name, mediaType: "application/pdf" }]}
              />
              <ActionForm
                label="Record review"
                submit={(f, key) =>
                  command(
                    {
                      _tag: "reviewRenewal",
                      id: r.id,
                      decision: choice(f, "decision", ["verify", "reject"]),
                      reason: value(f, "reason"),
                    },
                    key,
                  )
                }
              >
                <Pick name="decision" label="Decision" items={["verify", "reject"]} />
                <Field name="reason" label="Evidence checked and reason" />
              </ActionForm>
            </>
          ) : (
            <>
              <span>Link expires {when(r.expiresAt)}</span>
              <ActionForm
                secondary
                label="Revoke request"
                submit={(f, key) =>
                  command(
                    {
                      _tag: "reviewRenewal",
                      id: r.id,
                      decision: "revoke",
                      reason: value(f, "reason"),
                    },
                    key,
                  )
                }
              >
                <Field name="reason" label="Reason for revocation" />
              </ActionForm>
            </>
          )}
        </div>
      ))}
      {supplier.active && (
        <ActionForm
          secondary
          label="Request a certificate"
          success="Link created"
          submit={async (f) => {
            const kind = choice(f, "kind", Credential.literals)
            setUrl(await renewal({ branchId: desk.branchId, contractorId: supplier.id, kind }))
          }}
        >
          <Pick name="kind" label="Credential" items={Credential.literals} />
        </ActionForm>
      )}
      {url && (
        <>
          <Input
            aria-label="Private certificate link"
            readOnly
            value={url}
            onFocus={(e) => e.currentTarget.select()}
          />
          <ActionForm
            label="Copy private link"
            secondary
            success="Copied"
            submit={() => navigator.clipboard.writeText(url)}
          />
          <span className="text-muted-foreground text-xs">
            Share only with {supplier.name}. Email requires a configured sender and recipient.
          </span>
        </>
      )}
    </Expand>
  )
}

function SupplierForm({
  supplier: s,
  command,
}: {
  supplier?: Supplier
  command: Office["command"]
}) {
  return (
    <ActionForm
      label={s ? "Update contractor" : "Add contractor"}
      submit={(f, key) => {
        const certificates = Credential.literals.flatMap((kind) => {
          const reference = value(f, kind)
          if (!reference && !value(f, kind + "Expiry")) return []
          return [
            {
              kind,
              reference,
              expiryDate: value(f, kind + "Expiry"),
              coverPence: maybeAmount(f, kind + "Cover") ?? 0,
              verified: f.has(kind + "Verified"),
            },
          ]
        })
        return command(
          {
            _tag: "supplier",
            existingId: s?.id ?? null,
            version: s?.version ?? 0,
            supplier: {
              name: value(f, "name"),
              email: optionalValue(f, "email"),
              active: f.has("active"),
              billingVerified: f.has("billing"),
              hasEmployees: f.has("employees"),
              trades: Trade.literals.filter((t) => f.has("trade-" + t)),
              certificates,
            },
          },
          key,
        )
      }}
      reset={!s}
    >
      <Field name="name" label="Trading name" initial={s?.name} />
      <Field name="email" label="Work email" type="email" initial={s?.email} optional />
      <Check name="active" label="Available for repairs" checked={s?.active} />
      <Check name="employees" label="Employs staff" checked={s?.hasEmployees} />
      <Check name="billing" label="Billing details verified" checked={s?.billingVerified} />
      <div className="grid gap-2 sm:grid-cols-2">
        {Trade.literals.map((t) => (
          <Check key={t} name={"trade-" + t} label={human(t)} checked={s?.trades.includes(t)} />
        ))}
      </div>
      <p className="text-muted-foreground">
        Record the latest verified credentials. Clear the reference and expiry to remove a
        credential.
      </p>
      {Credential.literals.map((kind) => {
        const cert = s?.certificates.find((c) => c.kind === kind)
        return (
          <Expand
            key={kind}
            title={kind.toUpperCase().replaceAll("_", " ") + (cert ? " / " + cert.expiryDate : "")}
          >
            <Field name={kind} label="Reference" initial={cert?.reference} optional />
            <Field
              name={kind + "Expiry"}
              label="Expires"
              type="date"
              initial={cert?.expiryDate}
              optional
            />
            <Field
              name={kind + "Cover"}
              label="Cover (£)"
              type="decimal"
              initial={decimal(cert?.coverPence)}
              optional
            />
            <Check
              name={kind + "Verified"}
              label="Verified against evidence"
              checked={cert?.verified}
            />
          </Expand>
        )
      })}
    </ActionForm>
  )
}
function InstructionForm({
  target,
  desk,
  command,
}: {
  target?: Target
  desk: Desk
  command: Office["command"]
}) {
  const t = target?.terms
  const [location, setLocation] = useState(target?.propertyId ?? target?.blockId ?? "")
  const block = desk.blocks.find((b) => b.id === location)
  const locations = [...desk.properties, ...desk.blocks].filter(
    (l) => !desk.targets.some((row) => row.propertyId === l.id || row.blockId === l.id),
  )
  if (!target && !locations.length)
    return <p>No unconfigured properties or blocks in this branch.</p>
  return (
    <ActionForm
      label={target ? "Renew instruction" : "Save instruction"}
      submit={(f, key) => {
        const propertyId = block ? null : location,
          blockId = block?.id ?? null
        const warranty = optionalValue(f, "warranty")
        return command(
          {
            _tag: "target",
            version: target?.version ?? 0,
            existingId: target?.id ?? null,
            propertyId,
            blockId,
            terms: {
              service: block ? "block" : f.has("void") ? "void" : "unverified",
              tenancyId: block ? null : optionalValue(f, "tenancy"),
              landlordId: block ? null : optionalValue(f, "owner"),
              occupiers: [],
              addendum: false,
              agencyWal: maybeAmount(f, "agency"),
              blockWal: maybeAmount(f, "block"),
              landlordWal: maybeAmount(f, "landlord"),
              minPliPence: amount(f, "pli"),
              markupBps: maybeAmount(f, "markup") ?? 0,
              accredited: f.has("accredited"),
              emergencyAuthority: f.has("emergency"),
              requiresQuote: f.has("quote"),
              keySets: desk.keys
                .filter((k) => (block ? block.id === k.blockId : k.propertyId === propertyId))
                .map((k) => k.id),
              asset: optionalValue(f, "asset"),
              warranty: warranty ? { contractorId: warranty, expires: value(f, "expires") } : null,
              assetSupplier: optionalValue(f, "assetSupplier"),
              propertySupplier: optionalValue(f, "propertySupplier"),
              landlordSupplier: optionalValue(f, "landlordSupplier"),
              blockSupplier: optionalValue(f, "blockSupplier"),
              evidence: value(f, "evidence"),
            },
          },
          key,
        )
      }}
    >
      {!target && (
        <Pick items={locations} name="location" label="Property or block" onChange={setLocation} />
      )}
      {!block && (
        <>
          <p className="text-muted-foreground">
            The active tenancy supplies the landlord, occupiers and management authority. Choose a
            tenancy if more than one is active.
          </p>
          <Field name="tenancy" label="Tenancy ID (optional)" initial={t?.tenancyId} optional />
          <Check
            name="void"
            label="Management agreed for a vacant property"
            checked={t?.service === "void"}
          />
          <Pick
            name="owner"
            label="Owner for a vacant property"
            items={desk.parties}
            initial={t?.landlordId}
            optional
          />
        </>
      )}
      <Field name="evidence" label="Authority document reference" initial={t?.evidence} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          name="agency"
          label="Agency limit (£)"
          type="decimal"
          optional
          initial={decimal(t?.agencyWal)}
        />
        {block ? (
          <Field
            name="block"
            label="Block limit (£)"
            type="decimal"
            initial={decimal(t?.blockWal)}
            optional
          />
        ) : (
          <Field
            name="landlord"
            label="Owner limit (£)"
            type="decimal"
            initial={decimal(t?.landlordWal)}
            optional
          />
        )}
        <Field
          name="pli"
          label="Minimum public liability cover (£)"
          type="decimal"
          initial={decimal(t?.minPliPence)}
        />
        <Field
          name="markup"
          label="Management markup (%)"
          type="decimal"
          initial={decimal(t?.markupBps)}
          optional
        />
      </div>
      <Check name="emergency" label="Written emergency authority" checked={t?.emergencyAuthority} />
      <Check name="quote" label="Require a quote" checked={t?.requiresQuote} />
      <Check name="accredited" label="Require accredited contractors" checked={t?.accredited} />
      <Expand title="Preferred contractors and warranty">
        <Field name="asset" label="Asset or appliance" optional initial={t?.asset} />
        {(["assetSupplier", "propertySupplier", "blockSupplier", "landlordSupplier"] as const).map(
          (k) => (
            <Pick
              key={k}
              items={desk.suppliers}
              name={k}
              label={human(k.replace("Supplier", " contractor"))}
              optional
              initial={t?.[k]}
            />
          ),
        )}
        <Pick
          items={desk.suppliers}
          name="warranty"
          label="Warranty provider"
          optional
          initial={t?.warranty?.contractorId}
        />
        <Field
          name="expires"
          label="Warranty expiry"
          type="date"
          initial={t?.warranty?.expires}
          optional
        />
      </Expand>
      {target && (
        <p className="text-muted-foreground">
          Updating authority invalidates existing links. Review open repairs and issue fresh links.
        </p>
      )}
    </ActionForm>
  )
}
export function Registry({ office }: { office: Office }) {
  const { desk, command } = office
  const manager = ["admin", "manager"].includes(desk.role)
  return (
    <div className="grid items-start gap-5 xl:grid-cols-2">
      <Section title="Properties and blocks" hint="Give each resident a separate private link.">
        {manager && (
          <Expand title="Set up a property or block">
            <InstructionForm desk={desk} command={command} />
          </Expand>
        )}
        {desk.targets.map((target) => (
          <Expand title={target.label} key={target.id + target.version}>
            <Badge variant="outline">{human(target.terms.service)}</Badge>
            {target.terms.occupiers.map((partyId) => (
              <Invite
                key={partyId}
                {...office}
                target={target}
                partyId={partyId}
                subjectId={null}
                kind="report"
              />
            ))}
            {manager && (
              <Expand title="Review management authority">
                <InstructionForm desk={desk} target={target} command={command} />
              </Expand>
            )}
          </Expand>
        ))}
        <ActiveLinks desk={desk} command={command} />
      </Section>
      <div className="grid gap-5">
        {desk.role === "admin" && (
          <Section title="Staff spending authority">
            <ActionForm
              label="Set branch limit"
              submit={(f, key) =>
                command(
                  { _tag: "limit", userId: value(f, "staff"), pence: amount(f, "limit") },
                  key,
                )
              }
            >
              <Pick label="Staff member" items={desk.staff} name="staff" />
              <Field name="limit" label="Limit per repair (£)" type="decimal" />
            </ActionForm>
          </Section>
        )}
        <Section
          title="Contractors"
          hint="Review cover, trade registrations and billing before instruction."
        >
          {manager && (
            <Expand title="New contractor">
              <SupplierForm command={command} />
            </Expand>
          )}
          {desk.suppliers.map((s) => (
            <Expand title={s.name} key={s.id + s.version}>
              <p>{s.trades.map(human).join(", ")}</p>
              {manager ? (
                <>
                  <Renewals office={office} supplier={s} />
                  <Expand title="Edit contractor">
                    <SupplierForm supplier={s} command={command} />
                  </Expand>
                </>
              ) : (
                s.certificates.map((c) => (
                  <p key={c.kind}>
                    {human(c.kind)} expires {c.expiryDate}
                  </p>
                ))
              )}
            </Expand>
          ))}
        </Section>
      </div>
    </div>
  )
}
