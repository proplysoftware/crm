import { QueryClientProvider } from "@tanstack/react-query"
import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import { createQueryClient } from "@proply/client/query"
import { Button } from "@proply/ui/components/button"

import "./styles.css"

const queryClient = createQueryClient()

const rootRoute = createRootRoute({
  component: () => (
    <div className="min-h-screen bg-background text-foreground">
      <Outlet />
    </div>
  ),
})

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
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

const routeTree = rootRoute.addChildren([indexRoute])
const router = createRouter({ routeTree })

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}

const rootElement = document.getElementById("root")
if (rootElement) {
  createRoot(rootElement).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  )
}
