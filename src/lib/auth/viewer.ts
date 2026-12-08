/** The signed-in visitor as the browser is allowed to know it: never a token. */
export type Viewer = {
  login: string;
  name: string | null;
  /** Always an `https://avatars.githubusercontent.com/…` address. */
  avatar: string;
};

/** Query parameter the callback adds to the return address when sign-in did not complete. */
export const AUTH_NOTICE_PARAM = "auth";
export type AuthNotice = "cancelled" | "failed";

/** Custom header on sign-out; browsers refuse to send it cross-site without a CORS preflight. */
export const AUTH_INTENT_HEADER = "x-wrap-intent";
