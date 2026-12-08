import type { QueryClient } from "@tanstack/react-query"
import { useEffect } from "react"

import type { DomainEvent } from "@proply/contracts/events"

/**
 * Subscribes to the Proply realtime event stream (SSE / Effect RPC stream)
 * and invalidates matching TanStack Query keys when committed Postgres
 * changes arrive.
 */
export function useRealtimeInvalidation(apiOrigin: string, queryClient: QueryClient) {
  useEffect(() => {
    const source = new EventSource(`${apiOrigin}/events`, {
      withCredentials: true,
    })

    source.onmessage = (message) => {
      try {
        const event = JSON.parse(message.data) as DomainEvent
        if (event.kind === "entity.changed") {
          void queryClient.invalidateQueries({ queryKey: [event.entity] })
          void queryClient.invalidateQueries({ queryKey: [event.entity, event.id] })
        } else if (event.kind === "chat.message") {
          void queryClient.invalidateQueries({ queryKey: ["chat", event.threadId] })
        }
      } catch {
        // Ignore malformed frames
      }
    }

    return () => {
      source.close()
    }
  }, [apiOrigin, queryClient])
}
