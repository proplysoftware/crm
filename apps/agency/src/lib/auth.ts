import { queryOptions } from "@tanstack/react-query"

import { apiOrigin, rpc } from "./rpc"

export const AUTH_LIMITS = {
  passwordMinLength: 8,
} as const

const HTTP_STATUS = {
  unauthorized: 401,
  forbidden: 403,
  unprocessable: 422,
  tooManyRequests: 429,
} as const

export type AuthResult = { ok: true } | { ok: false; error: string }

const UNREACHABLE = "Can't reach the server. Check your connection and try again."

async function postAuth(path: string, body: Record<string, string>): Promise<Response | null> {
  try {
    return await fetch(`${apiOrigin}/api/auth/${path}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  } catch {
    return null
  }
}

export async function signInWithEmail(email: string, password: string): Promise<AuthResult> {
  const response = await postAuth("sign-in/email", { email, password })
  if (!response) return { ok: false, error: UNREACHABLE }
  if (response.ok) return { ok: true }
  if (response.status === HTTP_STATUS.unauthorized) {
    return { ok: false, error: "That email and password do not match." }
  }
  if (response.status === HTTP_STATUS.forbidden) {
    return { ok: false, error: "Verify your email address before signing in." }
  }
  if (response.status === HTTP_STATUS.tooManyRequests) {
    return { ok: false, error: "Too many attempts. Wait a minute and try again." }
  }
  return { ok: false, error: "Sign-in failed. Try again." }
}

export async function signUpWithEmail(
  name: string,
  email: string,
  password: string,
): Promise<AuthResult> {
  const response = await postAuth("sign-up/email", { name, email, password })
  if (!response) return { ok: false, error: UNREACHABLE }
  if (response.ok) return { ok: true }
  if (response.status === HTTP_STATUS.unprocessable) {
    return { ok: false, error: "An account with this email already exists. Sign in instead." }
  }
  if (response.status === HTTP_STATUS.tooManyRequests) {
    return { ok: false, error: "Too many attempts. Wait a minute and try again." }
  }
  return {
    ok: false,
    error: `Sign-up failed. Use a valid email and a password of at least ${AUTH_LIMITS.passwordMinLength} characters.`,
  }
}

export async function signOut(): Promise<void> {
  await postAuth("sign-out", {})
}

export const workspaceStatusQuery = queryOptions({
  queryKey: ["workspaceStatus"],
  queryFn: () => rpc.setup((client) => client.WorkspaceStatus()),
  retry: false,
})
