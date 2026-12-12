import type { QueryClient } from "@tanstack/react-query"
import { Option, Schema } from "effect"
import { useEffect } from "react"

import { DomainEvent } from "@proply/contracts/events"

const decodeEvent = Schema.decodeUnknownOption(Schema.fromJsonString(DomainEvent))

export function useRealtimeInvalidation(apiOrigin: string, queryClient: QueryClient) {
  useEffect(() => {
    const source = new EventSource(`${apiOrigin}/events`, {
      withCredentials: true,
    })

    const handleMessage = (message: MessageEvent<string>) => {
      const decoded = decodeEvent(message.data)
      if (Option.isNone(decoded)) return
      const event = decoded.value
      if (event.kind === "entity.changed") {
        if (["diary", "listing", "key_set", "tenancy"].includes(event.entity))
          void queryClient.invalidateQueries({ queryKey: ["viewing"] })
        void queryClient.invalidateQueries({ queryKey: [event.entity] })
        void queryClient.invalidateQueries({ queryKey: [`${event.entity}s`] })
      } else if (event.kind === "chat.message") {
        void queryClient.invalidateQueries({ queryKey: ["chat", event.threadId] })
      }
    }

    source.addEventListener("message", handleMessage)

    return () => {
      source.removeEventListener("message", handleMessage)
      source.close()
    }
  }, [apiOrigin, queryClient])
}
