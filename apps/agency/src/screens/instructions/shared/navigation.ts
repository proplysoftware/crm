import { useRouter } from "@tanstack/react-router"

const VALUATION_DETAIL_PREFIX = "/valuations/"

export function useOpenValuation(): (valuationId: string) => void {
  const router = useRouter()
  return (valuationId) => {
    router.history.push(`${VALUATION_DETAIL_PREFIX}${encodeURIComponent(valuationId)}`)
  }
}

export function docsLink(path: string): string | null {
  const base = import.meta.env.VITE_DOCS_URL
  if (!base || !URL.canParse(path, base)) return null
  return new URL(path, base).toString()
}
