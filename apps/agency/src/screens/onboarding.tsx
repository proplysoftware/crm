import { useNavigate } from "@tanstack/react-router"

import { FirstRun } from "@proply/ui/components/first-run"

export function FirstRunScreen() {
  const navigate = useNavigate()
  return (
    <FirstRun
      className="h-dvh"
      productName="Proply"
      domain="proply.app"
      defaultWorkspaceName=""
      onFinish={() => void navigate({ to: "/sales/properties" })}
    />
  )
}
