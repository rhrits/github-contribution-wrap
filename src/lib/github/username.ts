/** GitHub login rules: 1-39 chars, alphanumeric or single hyphens, no leading/trailing hyphen. */
export const USERNAME_PATTERN = /^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/;

/** Trims whitespace, a leading "@", and a pasted profile URL down to the bare login. */
export function normalizeUsername(value: string): string {
  let login = value.trim();
  const fromUrl = login.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/?#\s]+)/i);
  if (fromUrl) login = fromUrl[1];
  return login.replace(/^@+/, "").trim();
}

export function isValidUsername(value: string): boolean {
  return USERNAME_PATTERN.test(normalizeUsername(value));
}
