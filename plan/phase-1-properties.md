# Phase 1 — Properties, Units, Listings & Media Vault

Detailed breakdown for **Wave 1B (`P1-PROP-*`)**. Designed so a physical property holds permanent address/room/media/history records while sale and letting listings attach cleanly without ever destroying tenancy data.

---

## Data Model & Backend (`packages/db`, `packages/contracts`, `packages/core`, `packages/storage`, `apps/api`)

### `P1-PROP-01` Properties, Listings, Rooms, Media, Coordinates & Change History Schema

- **Tables:**
  - `property_types`: `id`, `name`, `portal_category`, `rightmove_code`, `zoopla_type`, `active`, `sort_order`.
  - `properties`:
    - Ownership & org: `id`, `branch_id`, `assigned_user_id`, `owner_customer_id`, `portfolio_id` (nullable), `reference` (varchar 40).
    - Address: `building_name` (varchar 40), `building_number` (varchar 40), `street` (varchar 40, required), `locality` (varchar 40), `town` (varchar 40, required), `county` (varchar 40), `postcode` (varchar 10, required), `country_code` (char 2 default `'GB'`), `display_address` (computed or custom override).
    - Physical attributes: `property_type_id`, `bedrooms` (int 0–30), `bathrooms` (int 0–20), `receptions` (int 0–20), `floor_area_sqm` (numeric), `area_id`, `furnishing` (`not_specified | furnished | part_furnished | unfurnished | flexible`), `new_home` (boolean), `match_option_ids` (`uuid[]`).
    - UK Material Information: `tenure` (`leasehold | freehold | share_of_freehold | commonhold | ast | periodic`), `tenure_unexpired_years` (int nullable), `annual_ground_rent_pence` (bigint nullable), `annual_service_charge_pence` (bigint nullable), `council_tax_band` (`A..I | TBC | exempt`), `epc_current_rating` (int 1–100), `epc_potential_rating` (int 1–100), `epc_current_band` (`A..G`), `epc_potential_band` (`A..G`), `epc_expiry_date`, `epc_certificate_number`, `utilities_json` (water, heating, electricity, sewerage, broadband, parking, accessibility, flood/coastal risks).
    - Descriptions: `summary_description`, `full_description`, `key_features` (`text[]`), `internal_notes`.
    - Coordinates: `latitude` (numeric), `longitude` (numeric), `coordinates_overridden` (boolean).
    - Lifecycle: `archived_at`, timestamps.
  - `property_listings`:
    - `id`, `property_id`, `kind` (`sale | letting`), `status` (`new_valuation | valuation_completed | available | withdrawn | under_offer | sold_stc | let_stc | sold | let`), `board_status` (`not_set | not_required | required | installed | removed | sold_let | under_offer`), `on_market` (boolean), `market_from_date`, `market_to_date`, `price_pence` (bigint), `currency_code` (default `'GBP'`), `price_qualifier` (`none | poa | guide_price | fixed_price | oieo | oiro`), `price_label`, `rent_frequency` (`monthly | weekly | quarterly | yearly`), `let_type` (`not_specified | long_term | short_term | commercial`), `available_from_date`, `deposit_pence` (bigint nullable), `fee_type` (`percentage | fixed`), `fee_value` (numeric), `letting_minimum_balance_pence` (bigint default 0), `is_active` (boolean), timestamps.
  - `property_rooms`: `id`, `property_id`, `floor` (`basement | ground | first | second | third | loft | external | other`), `name`, `length_m` (numeric), `width_m` (numeric), `size_label` (custom/formatted imperial + metric), `description`, `sort_order`, timestamps.
  - `property_media`: `id`, `property_id`, `kind` (`photo | floorplan | brochure_pdf | epc_graph`), `storage_key`, `filename`, `mime_type`, `size_bytes`, `width`, `height`, `caption`, `sort_order`, `is_primary` (boolean), `uploaded_by_user_id`, timestamps.
  - `property_change_log`: `id`, `property_id`, `listing_id`, `user_id`, `field` (`price | status | market_state | board_status | archive`), `old_value`, `new_value`, `changed_at`.
- **Indexes:** GIN `pg_trgm` on concatenated address + postcode + reference; indexes on `(branch_id, archived_at)` and `(property_id, kind, sort_order)`.

### `P1-PROP-02` Effect `PropertyService` — Address Validation, State Machines & Change Log

- **Deliverables:**
  - Server-side address & UK validation rules: require at least one of `building_name` or `building_number`, require `street`, `town`, `postcode`, require `council_tax_band` on marketable properties, validate non-negative `price`, `fee` (`0–100%` when percentage), `annual_ground_rent`, `annual_service_charge`, `tenure_unexpired_years`, `deposit`.
  - **Effective Market State calculation:** `effectivelyOnMarket = !archived && listing.onMarket && (today >= marketFromDate) && (!marketToDate || today <= marketToDate)`.
  - **Archive / Restore rules:** Archiving sets `archived_at`, automatically takes active listings off the market, logs to `property_change_log`, hides from default lists/matching/portals; Restore clears `archived_at` (leaving listings off-market until explicitly re-marketed).
  - Automatic `property_change_log` recording on every price, status, board status, and market-state change.
  - Emits `DomainEvent("entity.changed", { entity: "property", id })` on every commit.

### `P1-PROP-03` Effect `PropertyMediaService` — Presigned S3 Uploads, Reordering & Gallery

- **Packages:** `packages/storage`, `packages/core`, `apps/api`
- **Upload Process:**
  1. Client calls `propertyMedia.requestUpload({ propertyId, kind, filename, mimeType, sizeBytes })`.
  2. Server enforces RBAC + branch scope, validates allowed MIME types (`image/jpeg`, `image/png`, `image/webp` for photos/floorplans/EPC graph; `application/pdf` for brochures) and max file size (e.g. 15MB images, 25MB PDFs), generates scoped S3 key `properties/{propertyId}/{kind}/{uuid}.{ext}`, and returns short-lived presigned PUT URL + upload token.
  3. Client uploads directly to S3 with progress reporting (supports single and multi-file parallel uploads).
  4. Client calls `propertyMedia.confirmUpload({ uploadToken, caption, width, height })` → server verifies object exists in S3, assigns next `sort_order`, marks `is_primary = true` if first photo, logs activity, emits realtime event.
  5. Presigned GET URLs (or authorized proxy endpoint) for viewing/downloading; never expose raw bucket credentials.
- **Reorder & Edit:**
  - `propertyMedia.reorder({ propertyId, kind, orderedIds })` updates `sort_order` in a single atomic transaction and updates `is_primary` to position 1.
  - `propertyMedia.updateCaption({ mediaId, caption })` and `propertyMedia.delete({ mediaId })` (deletes DB record + removes object from S3).

---

## Agency UI Screens (`apps/agency`)

### `P1-PROP-04` Property Address & Core Details Form Screen

- **Routes:** `/properties/new` (with optional `?ownerId=&kind=sale|letting`), `/properties/$propertyId/edit`
- **Sections (clean card/tabbed form with `@tanstack/react-form`):**
  1. **Owner & Assignment:** Owner (Vendor/Landlord) searchable picker (with inline "Create Owner" option), Branch, Assigned Negotiator, Portfolio, Reference Number.
  2. **Property Address Details:** Building Name, Building Number (with "one of name or number required" validation), Street, Locality, Town/City, County, Postcode + UK Postcode Lookup button, Country, Display Address preview/override.
  3. **Core Specs & Type:** Property Type (with quick Setup link), Bedrooms (0–30), Bathrooms (0–20), Receptions, Floor Area (sq m / sq ft live conversion), Area, Furnishing, Resale vs New Home, Match Options checkboxes.
  4. **Listing, Pricing & Marketing (`#marketing`):** Sale and/or Letting listing cards — Status select (`New Valuation`, `Valuation Completed`, `Available`, `Under Offer`, `Sold/Let STC`, `Sold/Let`, `Withdrawn`), Board Status, On-Market toggle + From/To date range, Asking Price / Rent (`£` MoneyInput), Currency, Price Qualifier, Price Label, Fee (% or Fixed), Letting Type, Available From date, Deposit, Letting Minimum Balance.
  5. **UK Material Information & Descriptions:** Tenure, Unexpired Years, Annual Ground Rent, Annual Service Charge, Council Tax Band, EPC Current/Potential Score & Band + Expiry Date, Utilities/Parking/Flood fields, Summary, Full Description, Key Features bullet editor.

### `P1-PROP-05` Property Rooms / Units Management Screen (Tab)

- **Route:** `/properties/$propertyId/rooms`
- **Features:**
  - Rooms grouped visually by **Floor** (`Basement`, `Ground`, `First`, `Second`, `Third`, `Loft`, `External`).
  - Add / Edit Room drawer: Floor, Room Name, Length & Width (auto-formatted both metric `4.20m × 3.50m` and imperial `13'9" × 11'6"`), Description.
  - Reorder up/down or drag-and-drop within each floor + Delete room with confirmation.

### `P1-PROP-06` Property Photo Upload, Multi-Upload, Drag-and-Drop Reorder & Gallery Screen (Tab)

- **Route:** `/properties/$propertyId/media`
- **Sections:**
  - **Photos:**
    - Multi-file drag-and-drop dropzone + "Add Photos" picker showing per-file upload progress bars, MIME/size validation errors, and retry.
    - Grid view with drag-and-drop reordering (`Save Order` / auto-save), "Main Photo" badge on position 1, inline caption editing, delete button, and full-screen Lightbox Gallery viewer.
  - **Floorplans:**
    - Upload floorplan images/PDFs, caption, drag-and-drop reorder, preview modal, delete.
  - **PDF Brochures:**
    - Upload custom PDF brochures + quick button to generate brochure from template (wired in Phase 2).
  - **EPC Graph:**
    - Display uploaded EPC graph image or auto-rendered SVG EPC rating bar chart from `epc_current_rating` / `epc_potential_rating`, plus upload/replace EPC certificate PDF.

### `P1-PROP-07` Property Map & Coordinates Override Screen

- **Route:** `/properties/$propertyId/map`
- **Features:**
  - Interactive map showing property pin + optional Street View toggle.
  - "Geocode from Address" action + draggable map marker + manual Latitude / Longitude inputs with "Manual override" checkbox and Save button.

### `P1-PROP-08` Sales & Lettings Property Lists, Filters, Board Status & Print List

- **Routes:** `/sales/properties`, `/lettings/properties`, `/properties/archived`
- **Features:**
  - Search by Address / Postcode / Reference; filters for Bedrooms, Property Type, Status, Branch, On-Market state, Price range, Available From (lettings).
  - Sortable columns: Address, Beds, Type, Price, Status badge, Branch, On-Market indicator, Created, Available From.
  - Row checkboxes + bulk actions ("Print Summary List", "Update Board Status").
  - Dedicated **Board Status Overview** screen (`/properties/boards`) showing all properties requiring board install/update/removal.

### `P1-PROP-09` Property Summary Shell, Change History & Tabs

- **Route:** `/properties/$propertyId`
- **Header:** Position-1 hero photo thumbnail (opens gallery), Full Address, Sale/Letting badges + status chip + On-Market pill (`On Market since ...` / `Off Market`), Quick Actions (`Edit Property`, `Put On / Take Off Market`, `Edit Map`, `Change History`, `Archive / Restore`).
- **Tabs:** `Activity & Notes`, `Diary`, `Rooms`, `Media`, `Matches`, `Documents`, `Compliance / Reports`, `Tenancies`, `Issues / Maintenance`, `Offers`, `Property Sales`.
- **Change History screen (`/properties/$propertyId/history`):** Immutable table of Date / User / Field / Old → New values for all price, status, and marketing changes.

### `P1-PROP-10` Property Types Configuration Screen

- **Route:** `/settings/property-types`
- **Features:** Manage active property types, sort order, and portal type mapping fields (ready for Phase 4 feeds).
