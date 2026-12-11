import { createRootRoute, Outlet } from "@tanstack/react-router"

import { ToastProvider } from "@proply/ui/components/toast"

export const Route = createRootRoute({
  component: function RootLayout() {
    return (
      <ToastProvider>
        <div className="min-h-screen bg-background text-foreground">
          <Outlet />
        </div>
      </ToastProvider>
    )
  },
})
