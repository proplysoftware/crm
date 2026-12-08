import { trace } from "@opentelemetry/api"

export function getTracer(serviceName: string) {
  return trace.getTracer(serviceName)
}
