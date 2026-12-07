import { loginTestMode } from "@/lib/login-server";
import { testLoginCode } from "@/lib/login";

// Public: tells the sign-in page whether codes are in test mode (and only then, the test code).
export async function GET() {
  const testMode = loginTestMode();
  return Response.json(testMode ? { testMode, code: testLoginCode } : { testMode });
}
