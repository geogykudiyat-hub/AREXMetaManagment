import { staffNames } from "@/lib/org";
import { apiError, userFor } from "@/lib/session";

// Names of the people enquiries can belong to, so screens show "Asha" rather than a number. Names only: no e-mails, and
// only people of the asker's own institution. Rarely changes, so the browser may keep it for 10 minutes.
export async function GET(request: Request) {
  try {
    const user = await userFor(request);
    return Response.json({ staff: await staffNames(user) }, { headers: { "Cache-Control": "private, max-age=600" } });
  } catch (e) { return apiError(e); }
}
