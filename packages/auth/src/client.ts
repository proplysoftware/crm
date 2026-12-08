import { createAuthClient } from "better-auth/react"

export function makeAuthClient(baseURL?: string) {
  return createAuthClient({
    baseURL,
    fetchOptions: {
      credentials: "include",
    },
  })
}

export const authClient = makeAuthClient()
export const { signIn, signUp, signOut, useSession } = authClient
