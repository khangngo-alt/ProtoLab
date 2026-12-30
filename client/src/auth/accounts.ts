/** Which accounts this build of the site has: the local server's, or none, when every visitor is a guest. */
export const ACCOUNTS: "local" | "none" = import.meta.env.VITE_ACCOUNTS === "none" ? "none" : "local";
