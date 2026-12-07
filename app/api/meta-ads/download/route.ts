import { z } from "zod";
import { metaAudienceCsv } from "@/lib/meta-ads";
import { apiError, userFor } from "@/lib/session";

// The customer audience as a CSV of scrambled phone numbers, for Ads Manager (administrators only).
export async function GET(req: Request) {
  try {
    const user = await userFor(req);
    const center = z.string().uuid().parse(new URL(req.url).searchParams.get("center"));
    return new Response(await metaAudienceCsv(user, center), { headers: {
      "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="customer-audience.csv"', "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
    } });
  } catch (e) { return apiError(e); }
}
