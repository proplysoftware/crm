---
title: Rent reviews and collections
description: Set up English rent reviews, proof of service and optional payment connections.
---

## Staff workflow

Run the database migrations, API and worker. In the agency desk, open **Tenancies → Rent increases** and choose an active tenancy. A manager checks the signed instruction, period start, service addresses, charges and email permissions. Use the whole interval amount, including for a four-week tenancy. The worker opens reviews for configured tenancies inside the review window.

Save a proposal and request approval. Each owner gets a separate decision link. When SMTP is disabled or an address cannot receive email, check the follow-up queue. Managers can replace links or record written decisions with a PDF.

Check the draft against the [current government form](https://www.gov.uk/government/collections/assured-tenancy-forms). Sign, download the signed copy and deliver it to each tenant by the approved method. **Record service** saves the actual dispatch time, individual receipts and evidence. A portal invitation does not serve the notice. A manager can record evidence of written responses or use the private links. Store the agreement, condition reports and other supporting material with the tribunal referral PDF for the staff evidence pack.

A replacement notice always needs a new signature, service date and proof. For a fully managed tenancy, the desk can carry forward unanimous approval of the same proposed rent before the original effective date. It requests fresh approval if the tenancy or instruction changes, the review carries a separate fee, the defect concerns a party or address, or the rent has been challenged or renegotiated.

The release includes an England and Wales holiday calendar through 2029. Review the published form and holiday dates before continuing beyond the covered period. Treat dates shown during drafting as a preview. The service check uses actual dispatch.

## Staff API

The first-party JSON routes use the same staff session and branch permissions as the desk. Use a new `Idempotency-Key` per write and reuse it when retrying that write. Obtain the current `version` and permitted `actions` from `GET /api/v1/rent-increases/{caseId}`. Send the version and action fields in the body. The route determines the action. Send money as decimal strings of whole pence. The staff cash-flow report at `GET /api/v1/reports/lettings` contains estimates for scheduled changes. A projection does not create a journal.

## Standing orders

Set `RENT_REVIEW_CLIENT_ACCOUNTS` in the root environment to a JSON array of verified client accounts. Each record needs `organisationId`, `branchId`, `payee`, a six-digit `sortCode` and an eight-digit `accountNumber`. Use strings to preserve leading zeros. Only one matching record enables payment details in a tenant's private PDF. Missing or ambiguous details require staff follow-up. Keep account details out of email.

## Direct Debit gateway

Without a gateway, accounts staff handle mandate changes and advance notices. The review continues and staff receive follow-up tasks. Only enable the gateway after verifying its connection to existing mandates, its advance notice process and its handling of duplicate requests.

Set `RENT_REVIEW_MANDATE_ORG`, `RENT_REVIEW_MANDATE_URL` and `RENT_REVIEW_MANDATE_SECRET` for one organisation. The URL must be HTTPS and accept JSON POST requests with a bearer token and an `Idempotency-Key`. The schemas in `@proply/contracts/rent-increases` define `MandateCommand` and `MandateReceipt`.

| Command    | Gateway responsibility                                                                                                                                                                                                 | Required receipt status |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| `prepare`  | Check the existing mandate, arrange advance notice and stage a change without collecting money. Supersede earlier proposals for the case.                                                                              | `prepared`              |
| `activate` | Match the acknowledged preparation and verified notice. Apply the new interval rate after accounting confirms the change. Check the outstanding demand before collecting, including credits and partial final periods. | `active`                |
| `cancel`   | Stop the staged change or restore the previous schedule.                                                                                                                                                               | `cancelled`             |

Use the organisation, branch, tenancy and case identifiers together. Reject older versions that would overwrite a newer decision. Return the original result for repeated request IDs. Respond with HTTP 200 and echo the command identity, version, amount, frequency, currency, effective date and action. Include a receipt ID, status, notice reference and actual collection date. For cancellation the last two fields are null. Respect the earliest collection date and any additional lead time needed after a delay.

Unconfirmed requests stay pending and retry after five minutes. Check the provider before taking manual action. Suppress token paths in reverse proxy access logs and keep private review links out of analytics.
