import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { sessions } from "@/db/schema";
import { sessionCookieName } from "@/lib/login";
import { checkView, viewChoices } from "@/lib/org";
import { apiError, cookieValue, tokenHash, userFor } from "@/lib/session";

// An administrator's choice of institution and center, made on Admin home. Kept on
// this session only: the next sign-in starts on Admin home again.

// Admin home: every institution and its centers (names only). Administrators only.
export async function GET(request: Request) {
  try {
    return Response.json({ institutions: await viewChoices(await userFor(request)) });
  } catch (e) { return apiError(e); }
}

const id = z.string().trim().min(1).max(64);
// { institutionId: null } is all institutions; a centerId narrows to one center of that institution.
const choice = z.object({ institutionId: id.nullable(), centerId: id.nullable().default(null) });

export async function PUT(request: Request) {
  try {
    const user = await userFor(request);
    const asked = choice.parse(await request.json());
    const view = await checkView(user, asked);
    const token = cookieValue(request, sessionCookieName)!;
    await getDb().update(sessions).set({ viewInstitutionId: view.institutionId, viewCenterId: view.centerId, viewChosen: true })
      .where(eq(sessions.tokenHash, await tokenHash(token)));
    return Response.json({ view: { chosen: true, ...view } });
  } catch (e) { return apiError(e); }
}
