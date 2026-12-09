import { createFileRoute } from "@tanstack/react-router"

import { Button } from "@proply/ui/components/button"

export const Route = createFileRoute("/")({
  component: function Home() {
    return (
      <main className="mx-auto flex max-w-2xl flex-col gap-4 px-6 py-16">
        <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">
          Proply · contractor
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">Contractor Portal</h1>
        <p className="text-muted-foreground">
          Job coordination, scheduling, quotes, attachments, and invoicing.
        </p>
        <div>
          <Button>Get started</Button>
        </div>
      </main>
    )
  },
})
