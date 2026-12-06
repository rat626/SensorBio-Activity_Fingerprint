// GET /api/app/config: public settings the iPhone app reads when it starts, so the Clerk
// publishable key does not have to be committed to the public repository.
//
// It answers with the publishable key only. See lib/server/appConfig.ts.

import { json } from "@/lib/server/account";
import { appConfig } from "@/lib/server/appConfig";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return json(appConfig());
}
