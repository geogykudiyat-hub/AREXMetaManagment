import { orgLogo } from "@/lib/org";
import { apiError, userFor } from "@/lib/session";

// A center's logo. The address carries ?v=<hash of the picture>, so the browser keeps it for a year and asks
// again only when the logo changes (one small download per person per logo).
export async function GET(request: Request) {
  try {
    const user = await userFor(request);
    // ?c=<center>: administrators any center's, staff only their own centers' (checked in lib/org.ts).
    const center = new URL(request.url).searchParams.get("c") ?? "";
    const logo = /^[0-9a-f-]{36}$/i.test(center) ? await orgLogo(user, center) : null;
    if (!logo) return new Response(null, { status: 404, headers: { "Cache-Control": "private, max-age=60" } });
    return new Response(new Uint8Array(logo.logo!), { headers: {
      "Content-Type": logo.type!, "Cache-Control": "private, max-age=31536000, immutable", ETag: `"${logo.hash}"`,
      "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'",
    } });
  } catch (e) { return apiError(e); }
}
