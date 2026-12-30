import { adminDatabaseUrl } from "../../src/server/db/env";

type Env = Partial<Record<string, string | undefined>>;
type Branch = { id: string; name: string; default?: boolean; protected?: boolean };

/**
 * Why the database the admin client would use isn't Neon's `dev` branch, or
 * null when it is. Neon itself says which branch the host belongs to, since a
 * preview's database is a copy of production's and nothing inside it tells
 * them apart. Anything unclear counts as not dev.
 */
export async function notDevBranch(env: Env = process.env, ask: typeof fetch = fetch): Promise<string | null> {
  if (env.VERCEL) return "this is running on Vercel";
  if (!env.NEON_API_KEY || !env.NEON_PROJECT_ID) return "NEON_API_KEY and NEON_PROJECT_ID aren't set, so the branch can't be checked";
  const project = `https://console.neon.tech/api/v2/projects/${env.NEON_PROJECT_ID}`;
  const read = async (path: string) => {
    const response = await ask(`${project}/${path}`, { headers: { Authorization: `Bearer ${env.NEON_API_KEY}`, Accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`Neon answered ${response.status}`);
    return response.json();
  };
  try {
    const host = new URL(adminDatabaseUrl(env)).hostname.replace("-pooler.", ".");
    const [{ endpoints }, { branches }] = (await Promise.all([read("endpoints"), read("branches")])) as [
      { endpoints: { host: string; branch_id: string }[] },
      { branches: Branch[] },
    ];
    const branch = branches.find((b) => b.id === endpoints.find((e) => e.host === host)?.branch_id);
    if (!branch) return "the database isn't in this Neon project";
    if (branch.name !== "dev" || branch.default) return `the database is the ${branch.name} branch`;
    return null;
  } catch (error) {
    return `the branch couldn't be checked (${error instanceof Error ? error.message : String(error)})`;
  }
}
