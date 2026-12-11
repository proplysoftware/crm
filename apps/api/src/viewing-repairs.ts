import { intakeMaintenance } from "@proply/core/maintenance"
import { makeRaiseLocksmith } from "@proply/core/viewing"

export const raiseLocksmith = makeRaiseLocksmith(intakeMaintenance)
