import { expect, test } from "vitest";
import { supabaseOrigin } from "../../supabase.build";
const old = (role: string) => `x.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.y`, URL_ = "https://abc.supabase.co";
test("the public key passes, and no settings means no accounts", () => { expect(supabaseOrigin()).toBeNull(); expect(supabaseOrigin("", "")).toBeNull(); expect(supabaseOrigin(URL_, "sb_publishable_1")).toBe(URL_); expect(supabaseOrigin(`${URL_}/`, old("anon"))).toBe(URL_); });
test("a secret key stops the build", () => { for (const k of ["sb_secret_1", old("service_role"), " sb_secret_1"]) expect(() => supabaseOrigin(URL_, k)).toThrow(/secret key/); });
test("half a setting or a wrong address stops it too", () => { expect(() => supabaseOrigin(URL_)).toThrow(/VITE_SUPABASE_KEY is missing/); expect(() => supabaseOrigin("", "k")).toThrow(/VITE_SUPABASE_URL is missing/); for (const u of ["abc", "http://abc.supabase.co", `${URL_}/rest/v1`]) expect(() => supabaseOrigin(u, "k")).toThrow(/should look like/); });
