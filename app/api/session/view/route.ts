import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { sessions } from "@/db/schema";
import { sessionCookieName } from "@/lib/login";
import { checkView, viewChoices } from "@/lib/org";
import { apiError, AppError, cookieValue, tokenHash, userFor } from "@/lib/session";

// An administrator's choice of institution and center, made on Admin home (or with the switcher inside the app). Kept on
// this session only: the next sign-in starts on Admin home again.

// Admin home: every institution and its centers (names only). Administrators only.
export async function GET(request: Request) {
  try {
    return Response.json({ institutions: await viewChoices(await userFor(request)) });
  } catch (e) { return apiError(e); }
}

const id = z.string().trim().min(1).max(64);
// { institutionId: null } is all institutions; a centerId narrows to one center of that institution. `within`: the
// switcher inside the app, which may only move between centers of the institution already open (Admin home, which
// sends no `within`, can open any).
const choice = z.object({ institutionId: id.nullable(), centerId: id.nullable().default(null), within: z.boolean().default(false) });

export async function PUT(request: Request) {
  try {
    const user = await userFor(request);
    const { within, ...asked } = choice.parse(await request.json());
    if (within && (!user.view?.chosen || !user.view.institutionId || asked.institutionId !== user.view.institutionId))
      throw new AppError("Go to Admin home to open another institution.", 400);
    const view = await checkView(user, asked);
    const token = cookieValue(request, sessionCookieName)!;
    await getDb().update(sessions).set({ viewInstitutionId: view.institutionId, viewCenterId: view.centerId, viewChosen: true })
      .where(eq(sessions.tokenHash, await tokenHash(token)));
    return Response.json({ view: { chosen: true, ...view } });
  } catch (e) { return apiError(e); }
}
