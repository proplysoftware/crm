# Phase 1 — Diary, Viewings, Valuations, Follow-Ups & Tasks

Detailed breakdown for **Wave 1C (`P1-DRY-*`)**.

---

## Data Model & Backend (`packages/db`, `packages/contracts`, `packages/core`, `apps/api`)

### `P1-DRY-01` Diary Events & Tasks Schema

- **Tables:**
  - `diary_events`:
    - `id`, `branch_id`, `assigned_user_id`, `event_type` (`viewing | valuation | inspection | appointment | other`), `subject` (varchar 80, required), `start_at` (timestamptz, required), `end_at` (timestamptz, required), `all_day` (boolean default false), `busy` (boolean default true).
    - Links: `property_id` (required for `viewing` & `valuation`), `applicant_customer_id` (nullable), `tenancy_id` (nullable), `meeting_place` (varchar 80).
    - Confirmation: `status` (`unconfirmed | confirmed | cancelled`), `notify_applicant` (boolean), `notify_property_owner` (boolean).
    - Follow-up: `follow_up_enabled` (boolean default true), `follow_up_days` (int default 2), `follow_up_due_at` (timestamptz computed), `outcome` (`awaiting_follow_up | not_known | further_viewing | made_offer | not_interested | no_show`), `feedback_notes` (text, max 2000 chars).
    - Timestamps & `created_by_user_id`.
  - `tasks`:
    - `id`, `branch_id`, `assigned_user_id`, `created_by_user_id`, `subject` (varchar 80, required), `description` (text, max 2000 chars), `due_at` (timestamptz, required), `priority` (`low | normal | high`), `status` (`open | completed`), `completed_at`, `completed_by_user_id`.
    - Polymorphic record link (optional, cleanly indexed): `linked_entity_type` (`customer | property | tenancy | issue | offer | property_sale`), `linked_entity_id` (uuid).
    - Timestamps.

### `P1-DRY-02` Effect `DiaryService` & Validation Rules

- **Deliverables:**
  - Strict validation: `end_at > start_at` (unless `all_day = true`, where start/end dates match or span full days); `property_id` required for `viewing` and `valuation`; `follow_up_days >= 0` when `follow_up_enabled = true`; `feedback_notes` max 2000 chars.
  - Conflict detection warning (soft warning when `assigned_user_id` has overlapping `busy = true` events — non-blocking unless configured).
  - Confirmation email queue hooks (`notify_applicant`, `notify_property_owner`) via outbox.
  - Automatic activity entries written to linked Property and Customer feeds when a Viewing/Valuation is booked, confirmed, cancelled, or given feedback.
  - Read-only **iCal (`.ics`) feed endpoint** (`/calendar/:token.ics`) with per-user revocable secret token so negotiators can subscribe in Apple/Google/Outlook Calendar.

### `P1-DRY-03` Effect `TaskService`

- **Deliverables:**
  - Create, edit, reassign, complete/reopen, and delete tasks.
  - Query filters: My Tasks, Branch Tasks, Overdue, Due Today, Upcoming, Completed, and Record-scoped tasks (`customer`, `property`, `tenancy`, `issue`, `offer`, `property_sale`).
  - Emits `DomainEvent("entity.changed", { entity: "diary", id })` for live updates across tabs.

---

## Agency UI Screens (`apps/agency`)

### `P1-DRY-04` Add / Edit Event Drawer & Applicant/Property Pickers

- **Features:**
  - Type radio (`Viewing`, `Valuation`, `Inspection`, `Other`) — auto-fills default subject and enforces required Property picker on Viewing/Valuation.
  - Date + 5-minute time selectors (default next whole hour, end = start + 30 mins) + All-Day toggle.
  - Inline searchable **Applicant Picker** (filterable by Sales vs Letting applicants) and **Property Picker** (filterable by For Sale vs To Let) with quick clear (`X`) button.
  - Meeting Place, Status (`Unconfirmed | Confirmed | Cancelled`), Email confirmation checkboxes (Applicant, Vendor/Landlord), Follow-up toggle + days input, Follow-up Outcome select, Feedback textarea.
  - Context shortcuts from Property ("Add Viewing", "Add Valuation") and Customer ("Book Viewing") pre-populating links.

### `P1-DRY-05` Personal Day, Personal Week & Branch Day Calendar Screens

- **Routes:** `/diary/day`, `/diary/week`, `/diary/branch`
- **Features:**
  - **Personal Day:** Hourly grid (`08:00–20:00`) + all-day strip, mini month navigator, click-to-create slot, color-coded by event type & confirmation status, shows `"meet at <meetingPlace>"`.
  - **Personal Week:** 7-day grid with quick event popover and drag-to-reschedule.
  - **Branch Day:** Side-by-side columns for every active user in the selected branch so reception/managers can book into any negotiator's diary.
  - **"Subscribe to Diary" modal:** Displays personal `.ics` URL with Copy button and Regenerate Token button.

### `P1-DRY-06` Viewing Follow-Ups Queue Screen

- **Route:** `/diary/follow-ups`
- **Features:**
  - Lists past events where `follow_up_enabled = true`, filterable by Outcome (`Awaiting Follow Up` default), Negotiator, Branch, and Date range.
  - Inline quick-update popover to record Outcome (`Further Viewing`, `Made Offer`, `Not Interested`, `No Show`) + Feedback notes and one-click "Book Further Viewing" or "Record Offer" actions.

### `P1-DRY-07` Tasks Screen & Record-Level Diary/Task Tabs

- **Route:** `/diary/tasks`
- **Features:**
  - Filter tabs: `Overdue`, `Due Today`, `Upcoming`, `All Open`, `Completed`; filter by Assignee, Branch, Priority, Linked Entity Type.
  - One-click complete checkbox with instant optimistic update + realtime sync.
  - Shared `RecordDiaryTab` and `RecordTasksTab` embedded inside Property, Customer, Tenancy, Offer, and Property Sale detail views.

### `P1-DRY-08` Agency Home ("Today") Dashboard Screen

- **Route:** `/`
- **Widgets (live-updating via `useRealtimeInvalidation`):**
  - Today's Diary appointments card
  - Overdue & Today's Tasks card
  - Pending Viewing Follow-Ups card
  - Open Enquiries & Urgent Property Issues cards
  - Letting Reminders card (upcoming renewals, inspections, unprotected deposits)
