import { z } from "zod";
import { centerCards, dashboardToday, dashboardWeek } from "@/lib/dashboard";
import { apiError, userFor } from "@/lib/session";

// The home dashboard's one door (lib/dashboard.ts decides what each person sees). "today" changes with every call, so it
// is never kept; "week" moves slowly, so the browser may keep it 5 minutes. The address carries the person and their
// view, so on a shared device one person's figures are never handed to the next.
// "centers" is Admin home's cards (administrators only), asked for once each time Admin home opens.
const query = z.object({ part: z.enum(["today", "week", "centers"]) });

export async function GET(req: Request) {
  try {
    const user = await userFor(req);
    const { part } = query.parse(Object.fromEntries(new URL(req.url).searchParams));
    if (part === "centers") return Response.json({ cards: await centerCards(user) }, { headers: { "Cache-Control": "no-store" } });
    if (part === "today") return Response.json(await dashboardToday(user), { headers: { "Cache-Control": "no-store" } });
    return Response.json(await dashboardWeek(user), { headers: { "Cache-Control": "private, max-age=300" } });
  } catch (e) { return apiError(e); }
}
