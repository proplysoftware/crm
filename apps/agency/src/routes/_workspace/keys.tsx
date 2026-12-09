import { createFileRoute } from "@tanstack/react-router"

import { KeyRegister } from "@proply/ui/components/key-register"

import { AGENCY_USER } from "../../config/navigation"
import { KEY_DEFAULT_BRANCH, KEY_HOLDERS, KEY_SETS } from "../../data/keys"

export const Route = createFileRoute("/_workspace/keys")({
  component: KeysRoute,
})

function KeysRoute() {
  return (
    <KeyRegister
      branchName={KEY_DEFAULT_BRANCH}
      currentUser={AGENCY_USER.name}
      holders={KEY_HOLDERS}
      keySets={KEY_SETS}
    />
  )
}
