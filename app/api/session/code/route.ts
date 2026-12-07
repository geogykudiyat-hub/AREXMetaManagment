import { z } from "zod";
import { getDb } from "@/db";
import { apiError } from "@/lib/session";
import { createSession, rememberDevice, resendChallenge, verifyChallenge } from "@/lib/login-server";

const challengeId = z.string().min(20).max(100);

// Step 2: the 6-digit code. A verified code trusts this browser for 30 days, until another account signs in on it.
export async function POST(request: Request) {
  try {
    const input = z.object({ challengeId, code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code.") }).parse(await request.json());
    const db = getDb();
    const person = await verifyChallenge(db, input.challengeId, input.code);
    return createSession(db, request, person, [await rememberDevice(db, request, person)]);
  } catch (e) { return apiError(e); }
}

// Sends a new code for the same sign-in.
export async function PUT(request: Request) {
  try {
    const input = z.object({ challengeId }).parse(await request.json());
    return Response.json(await resendChallenge(getDb(), input.challengeId));
  } catch (e) { return apiError(e); }
}
