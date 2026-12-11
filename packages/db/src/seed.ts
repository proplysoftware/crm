import { db, pool } from "./client"
import {
  branches,
  brands,
  organisations,
  packTemplates,
  parties,
  properties,
  propertyOwners,
  staffMemberships,
  testimonials,
  valuerProfiles,
} from "./schema"

const AUTH_URL = process.env.BETTER_AUTH_URL ?? "http://localhost:4000"
const DEMO_PASSWORD = "proply-demo-password"

const ORG_ID = "org_demo"
const BRAND_ID = "brd_demo"
const ISLINGTON = "br_demo_islington"
const HACKNEY = "br_demo_hackney"

interface DemoUser {
  readonly key: "admin" | "north" | "south"
  readonly email: string
  readonly name: string
}

const DEMO_USERS: ReadonlyArray<DemoUser> = [
  { key: "admin", email: "demo@proply.test", name: "Alex Morgan" },
  { key: "north", email: "sam.patel@proply.test", name: "Sam Patel" },
  { key: "south", email: "jo.reid@proply.test", name: "Jo Reid" },
]

const BLOCK_ORDER = [
  "appointment",
  "valuer",
  "track_record",
  "local_market",
  "what_we_know",
  "how_we_market",
  "help_us_prepare",
  "next_steps",
]

const NEXT_STEPS =
  "At the visit we look around, ask about your plans and answer your questions. Your written proposal follows after the visit. There is no obligation."

const TEMPLATE_COPY = {
  sales: {
    introCopy: "Thank you for booking a valuation. This page tells you what to expect.",
    marketingCopy:
      "We market your home on the main property portals and our website, with professional photos and a floor plan.",
    managementCopy: "If you decide to let instead of sell, we can manage that too.",
  },
  lettings: {
    introCopy: "Thank you for booking a rental valuation. This page tells you what to expect.",
    marketingCopy:
      "We advertise your property on the main portals and our website, and we reference every applicant.",
    managementCopy:
      "Choose let only, rent collection or full management. With full management we handle repairs, inspections and safety certificates.",
  },
  sales_and_lettings: {
    introCopy:
      "Thank you for booking a valuation. We will give you a sale figure and a rental figure to compare.",
    marketingCopy: "We market homes for sale and to let on the main portals and our website.",
    managementCopy: "If you let, choose let only, rent collection or full management.",
  },
} as const

async function findUserId(email: string): Promise<string | undefined> {
  const row = await db.query.user.findFirst({ where: { email } })
  return row?.id
}

async function ensureUser(user: DemoUser): Promise<string> {
  const existing = await findUserId(user.email)
  if (existing !== undefined) return existing
  let response: Response
  try {
    response = await fetch(`${AUTH_URL}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: AUTH_URL },
      body: JSON.stringify({ email: user.email, password: DEMO_PASSWORD, name: user.name }),
    })
  } catch {
    throw new Error(
      `Could not reach Better Auth at ${AUTH_URL}. Start the API first: pnpm --filter @proply/api dev`,
    )
  }
  if (!response.ok) {
    throw new Error(
      `Sign-up for ${user.email} failed with ${response.status}: ${await response.text()}`,
    )
  }
  const created = await findUserId(user.email)
  if (created === undefined) throw new Error(`Sign-up for ${user.email} did not create a user`)
  return created
}

async function seed() {
  const userIds = new Map<DemoUser["key"], string>()
  for (const user of DEMO_USERS) userIds.set(user.key, await ensureUser(user))
  const userId = (key: DemoUser["key"]): string => {
    const id = userIds.get(key)
    if (id === undefined) throw new Error(`Missing demo user ${key}`)
    return id
  }

  await db
    .insert(organisations)
    .values({ id: ORG_ID, name: "Proply Demo Estates" })
    .onConflictDoNothing()

  await db
    .insert(branches)
    .values([
      {
        id: ISLINGTON,
        organisationId: ORG_ID,
        name: "Islington",
        phone: "020 7946 0001",
        email: "islington@proply.test",
        senderName: "Proply Demo Estates",
        replyToEmail: "islington@proply.test",
        minimumSalesFeePercent: 1.2,
        minimumLettingsFeePercent: 10,
      },
      {
        id: HACKNEY,
        organisationId: ORG_ID,
        name: "Hackney",
        phone: "020 7946 0002",
        email: "hackney@proply.test",
        senderName: "Proply Demo Estates",
        replyToEmail: "hackney@proply.test",
        proposalApproval: "always",
      },
    ])
    .onConflictDoNothing()

  await db
    .insert(brands)
    .values({ id: BRAND_ID, organisationId: ORG_ID, name: "Proply Demo Estates" })
    .onConflictDoNothing()

  await db
    .insert(staffMemberships)
    .values([
      {
        userId: userId("admin"),
        organisationId: ORG_ID,
        role: "admin",
        branchIds: [ISLINGTON, HACKNEY],
        permissions: ["nominated_officer", "approve_proposals"],
      },
      {
        userId: userId("north"),
        organisationId: ORG_ID,
        role: "valuer",
        branchIds: [ISLINGTON],
        permissions: [],
      },
      {
        userId: userId("south"),
        organisationId: ORG_ID,
        role: "valuer",
        branchIds: [HACKNEY],
        permissions: [],
      },
    ])
    .onConflictDoNothing()

  await db
    .insert(valuerProfiles)
    .values([
      {
        userId: userId("admin"),
        organisationId: ORG_ID,
        displayName: "Alex Morgan",
        bio: "Branch director covering Islington and Hackney.",
        qualifications: ["MNAEA"],
        languages: ["English"],
        yearsInArea: 12,
        areasCovered: ["N1", "E8", "E9"],
      },
      {
        userId: userId("north"),
        organisationId: ORG_ID,
        displayName: "Sam Patel",
        bio: "Sales and lettings valuer for Islington.",
        qualifications: ["MARLA"],
        languages: ["English", "Gujarati"],
        yearsInArea: 6,
        areasCovered: ["N1", "N5", "N7"],
      },
      {
        userId: userId("south"),
        organisationId: ORG_ID,
        displayName: "Jo Reid",
        bio: "Sales valuer for Hackney and Victoria Park.",
        qualifications: [],
        languages: ["English"],
        yearsInArea: 4,
        areasCovered: ["E8", "E9"],
      },
    ])
    .onConflictDoNothing()

  await db
    .insert(packTemplates)
    .values(
      (["sales", "lettings", "sales_and_lettings"] as const).map((valuationType) => ({
        id: `tpl_demo_${valuationType}`,
        organisationId: ORG_ID,
        brandId: BRAND_ID,
        valuationType,
        blockOrder: BLOCK_ORDER,
        disabledBlocks: [],
        nextStepsCopy: NEXT_STEPS,
        showIndicativeRange: false,
        ...TEMPLATE_COPY[valuationType],
      })),
    )
    .onConflictDoNothing()

  await db
    .insert(testimonials)
    .values([
      {
        id: "tst_demo_1",
        organisationId: ORG_ID,
        text: "Sam explained every step and found us a buyer in three weeks.",
        attribution: "H. Carter, Canonbury",
        givenOn: "2026-09-14",
        consentRecorded: true,
        staffUserId: userId("north"),
      },
      {
        id: "tst_demo_2",
        organisationId: ORG_ID,
        text: "Clear advice on rent and safety certificates before we let our flat.",
        attribution: "P. Shah, Hackney",
        givenOn: "2026-10-02",
        consentRecorded: true,
        staffUserId: userId("south"),
      },
    ])
    .onConflictDoNothing()

  await db
    .insert(parties)
    .values([
      {
        id: "pty_demo_carter",
        organisationId: ORG_ID,
        kind: "person",
        displayName: "Helen Carter",
        email: "helen.carter@example.com",
        phone: "07700 900101",
        marketingConsent: true,
      },
      {
        id: "pty_demo_tom_shah",
        organisationId: ORG_ID,
        kind: "person",
        displayName: "Tom Shah",
        email: "tom.shah@example.com",
        phone: "07700 900102",
      },
      {
        id: "pty_demo_priya_shah",
        organisationId: ORG_ID,
        kind: "person",
        displayName: "Priya Shah",
        email: "priya.shah@example.com",
        phone: "07700 900103",
      },
      {
        id: "pty_demo_northgate",
        organisationId: ORG_ID,
        kind: "company",
        displayName: "Northgate Homes Ltd",
        email: "office@northgate.example.com",
        phone: "020 7946 0103",
      },
    ])
    .onConflictDoNothing()

  await db
    .insert(properties)
    .values([
      {
        id: "prop_demo_canonbury",
        organisationId: ORG_ID,
        branchId: ISLINGTON,
        line1: "12 Canonbury Grove",
        town: "London",
        postcode: "N1 2HR",
        latitude: 51.5426,
        longitude: -0.0921,
        propertyType: "terraced",
        bedrooms: 3,
        tenure: "freehold",
      },
      {
        id: "prop_demo_upper_street",
        organisationId: ORG_ID,
        branchId: ISLINGTON,
        line1: "Flat 4",
        line2: "21 Upper Street",
        town: "London",
        postcode: "N1 0PN",
        latitude: 51.5362,
        longitude: -0.1033,
        propertyType: "flat",
        bedrooms: 2,
        tenure: "leasehold",
      },
      {
        id: "prop_demo_mare_street",
        organisationId: ORG_ID,
        branchId: HACKNEY,
        line1: "8 Mare Street",
        town: "London",
        postcode: "E8 4RP",
        latitude: 51.5355,
        longitude: -0.0577,
        propertyType: "end_terrace",
        bedrooms: 4,
        tenure: "freehold",
      },
      {
        id: "prop_demo_victoria_park",
        organisationId: ORG_ID,
        branchId: HACKNEY,
        line1: "33 Victoria Park Road",
        town: "London",
        postcode: "E9 7HD",
        latitude: 51.5381,
        longitude: -0.0442,
        propertyType: "semi_detached",
        bedrooms: 3,
        tenure: "freehold",
      },
    ])
    .onConflictDoNothing()

  await db
    .insert(propertyOwners)
    .values([
      { propertyId: "prop_demo_canonbury", partyId: "pty_demo_carter", sharePercent: 100 },
      { propertyId: "prop_demo_upper_street", partyId: "pty_demo_northgate", sharePercent: 100 },
      { propertyId: "prop_demo_mare_street", partyId: "pty_demo_tom_shah", sharePercent: 50 },
      { propertyId: "prop_demo_mare_street", partyId: "pty_demo_priya_shah", sharePercent: 50 },
      { propertyId: "prop_demo_victoria_park", partyId: "pty_demo_priya_shah", sharePercent: 100 },
    ])
    .onConflictDoNothing()

  console.log("Seeded Proply Demo Estates with branches Islington and Hackney.")
  for (const user of DEMO_USERS) console.log(`Sign in as ${user.email} with ${DEMO_PASSWORD}`)
}

try {
  await seed()
} finally {
  await pool.end()
}
