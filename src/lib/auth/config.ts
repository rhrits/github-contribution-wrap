/** Server-only: optional "Sign in with GitHub" configuration. Missing or weak values switch the feature off. */

export type AuthConfig = {
  clientId: string;
  clientSecret: string;
  /** Key material for the encrypted cookies. */
  secret: string;
};

/** Shorter secrets are refused so a placeholder value cannot protect a real session. */
const MIN_SECRET_LENGTH = 32;

/** The only permission ever requested: read-only access to the signed-in user's profile data. */
export const OAUTH_SCOPE = "read:user";

export function authConfig(env: Record<string, string | undefined> = process.env): AuthConfig | null {
  const clientId = env.GITHUB_CLIENT_ID?.trim();
  const clientSecret = env.GITHUB_CLIENT_SECRET?.trim();
  const secret = env.AUTH_SECRET?.trim();
  if (!clientId || !clientSecret || !secret || secret.length < MIN_SECRET_LENGTH) return null;
  return { clientId, clientSecret, secret };
}

export function authEnabled(): boolean {
  return authConfig() !== null;
}
