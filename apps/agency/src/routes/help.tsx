import { createFileRoute, useCanGoBack, useRouter } from "@tanstack/react-router"

import { HelpCentre } from "@proply/ui/components/help-centre"

export const Route = createFileRoute("/help")({
  component: HelpRoute,
})

function HelpRoute() {
  const router = useRouter()
  const canGoBack = useCanGoBack()

  const goBack = () => {
    if (canGoBack) {
      router.history.back()
      return
    }
    void router.navigate({ to: "/sales/properties" })
  }

  return (
    <HelpCentre
      backAction={{ label: "Back to Proply", onClick: goBack }}
      className="h-dvh"
      productName="Proply"
    />
  )
}
