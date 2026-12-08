# Phase 2 — Documents, Merge Templates, Hosted File Vault & E-Signing

Detailed breakdown for **Phase 2 Documents (`P2-DOC-*`)**.

---

## Data Model & Backend (`packages/db`, `packages/contracts`, `packages/core`, `packages/storage`, `apps/api`)

### `P2-DOC-01` Template Groups, Templates, Documents & E-Sign Envelopes Schema

- **Tables:**
  - `document_templates`: `id`, `group` (`customer | property | tenancy | offer | property_sale | accounts | email_notification`), `name`, `description`, `body_html`, `page_size` (`A4 | Letter`), `orientation` (`portrait | landscape`), `is_default`, `active`, `created_by_user_id`, timestamps.
  - `documents`: `id`, `branch_id`, `kind` (`generated | uploaded`), `template_id` (nullable), `title`, `linked_entity_type` (`customer | property | tenancy | offer | property_sale | issue`), `linked_entity_id` (uuid), `body_html` (for generated/blank editable docs), `storage_key` (for uploaded files or rendered PDFs), `filename`, `mime_type`, `size_bytes`, `public_token` (unique 32-char hex nullable), `public_token_expires_at`, `created_by_user_id`, timestamps.
  - `esign_envelopes`: `id`, `branch_id`, `document_id`, `linked_entity_type`, `linked_entity_id`, `subject`, `message`, `status` (`created | in_progress | completed | voided | declined`), `sent_at`, `completed_at`, `signed_pdf_storage_key`, `audit_certificate_storage_key`, timestamps.
  - `esign_signers`: `id`, `envelope_id`, `customer_id` (nullable), `name`, `email`, `role` (`tenant | guarantor | landlord | vendor | buyer | agency`), `sign_order`, `token` (unique secret signing token), `status` (`pending | viewed | signed | declined`), `viewed_at`, `signed_at`, `signed_ip`, `signed_user_agent`, `signature_data_url`.

### `P2-DOC-02` Effect `TemplateMergeService` & PDF Renderer

- **Deliverables:**
  - Typed merge-field registry per template group:
    - **Customer:** `{{customer.fullName}}`, `{{customer.salutation}}`, `{{customer.address}}`, `{{customer.email}}`, `{{customer.phone}}`
    - **Property:** `{{property.fullAddress}}`, `{{property.price}}`, `{{property.bedrooms}}`, `{{property.tenure}}`, `{{property.councilTaxBand}}`, `{{property.epcBand}}`, `{{property.roomsTable}}`, `{{property.primaryPhoto}}`
    - **Tenancy:** `{{tenancy.startDate}}`, `{{tenancy.endDate}}`, `{{tenancy.rent}}`, `{{tenancy.deposit}}`, `{{tenancy.tdpScheme}}`, `{{tenancy.tenantsList}}`, `{{tenancy.guarantorsList}}`, `{{landlord.fullName}}`
    - **Offer / Sale:** `{{offer.amount}}`, `{{buyer.fullName}}`, `{{vendor.fullName}}`, `{{vendorSolicitor.company}}`, `{{buyerSolicitor.company}}`, `{{sale.exchangeDate}}`, `{{sale.completionDate}}`
    - **Agency / Branch:** `{{agency.companyName}}`, `{{branch.name}}`, `{{branch.address}}`, `{{branch.phone}}`, `{{today}}`
  - Safe HTML sanitization + Handlebars-like strict substitution (unrecognized placeholders flagged in preview, never silently broken).
  - Server-side HTML → PDF rendering service (Playwright/Chromium or dedicated PDF renderer in `apps/worker`/`apps/api`) storing rendered PDFs in `@proply/storage`.

### `P2-DOC-03` Effect `DocumentService` & `EsignService`

- **Deliverables:**
  - Generate document from template for any of the 5 record types (`customer`, `property`, `tenancy`, `offer`, `property_sale`), create blank editable document, edit & re-save generated document, upload hosted PDF/file via presigned S3 upload.
  - Generate revocable encrypted public share link (`/doc/$token` and `/doc/$token/pdf`) + email document link to customer.
  - In-house E-Signing workflow (`created → in_progress → completed`):
    - Send signing invites sequentially or in parallel.
    - Record signer view + drawn/typed signature + IP + timestamp + SHA-256 document hash.
    - Once all signers complete, stamp signature block + tamper-evident audit certificate onto final PDF and store in `@proply/storage`.

---

## Agency & Public UI Screens (`apps/agency`, `apps/resident`)

### `P2-DOC-04` Admin Template Groups & Rich Merge-Field Template Editor

- **Routes:** `/documents/templates`, `/documents/templates/$group`, `/documents/templates/$templateId/edit`
- **Features:**
  - Group list (Customer, Property, Tenancy, Offer, Property Sale, Accounts, Notifications).
  - Rich editor with clickable **"Insert Merge Field"** sidebar picker grouped by entity, page size/orientation settings, live **"Print Preview"** with sample record data, duplicate & delete actions.

### `P2-DOC-05` Record Documents Tab, Choose Template & Document Editor

- **Embedded across:** Customer, Property, Tenancy, Offer, and Property Sale detail views.
- **Features:**
  - Buttons: `Create from Template` (opens group-filtered template picker), `Create Blank Document`, `Upload File / PDF` (drag-and-drop S3 upload).
  - Document view/edit screen (`/documents/$documentId`): edit generated HTML, Print Preview, Download PDF, Share Encrypted Link, Email Document Link, and "Send for E-Signature" button.

### `P2-DOC-06` Public Document View, PDF Download & E-Signing Screens (`apps/resident`)

- **Routes (`apps/resident`):**
  - `/doc/$token` — Clean agency-branded read-only document viewer + Download PDF button.
  - `/sign/$token` — Guided e-signing screen: read full document, scroll/consent checkbox, draw or type signature, submit → immediate confirmation & download signed copy.
- **Agency Envelopes list (`/documents/envelopes`):** Filter by status (`Created`, `In Progress`, `Completed`, `Voided`), resend reminder, void envelope, download signed PDF + audit certificate.
