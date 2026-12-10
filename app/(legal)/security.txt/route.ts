import { legalDetails } from "@/lib/site";

// The standard place security researchers look (RFC 9116), also at /.well-known/security.txt (next.config.ts).
// Built once and served from the cache. Expires a year after each build, so a deploy keeps it current.
export const dynamic = "force-static";

export function GET() {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "localhost:3000";
  const policy = `https://${host}/security`;
  const lines = [
    legalDetails.contactEmail ? `Contact: mailto:${legalDetails.contactEmail}` : `Contact: ${policy}`,
    `Expires: ${new Date(Date.now() + 365 * 86_400_000).toISOString().replace(/\.\d+Z$/, "Z")}`,
    `Policy: ${policy}`,
    "Preferred-Languages: en",
  ];
  return new Response(lines.join("\n") + "\n", { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
