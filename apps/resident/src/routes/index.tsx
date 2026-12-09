import { createFileRoute } from "@tanstack/react-router"

import { Button } from "@proply/ui/components/button"

export const Route = createFileRoute("/")({
  component: function Home() {
    return (
      <main className="mx-auto flex max-w-2xl flex-col gap-4 px-6 py-16">
        <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">
          Proply · resident
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">Resident & Landlord Portal</h1>
        <p className="text-muted-foreground">
          Tenants, landlords, and tokenized repair/approval links.
        </p>
        <div>
          <Button>Get started</Button>
        </div>
      </main>
    )
  },
})
