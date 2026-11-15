import type { NextRequest } from "next/server";
import { syncAllCalendars } from "@/lib/import/sync";
import { createAdminClient } from "@/lib/server/admin";

export const maxDuration = 60;

/** Stop starting new calendar syncs after this long, so the run finishes inside maxDuration. */
const SYNC_BUDGET_MS = 45_000;

// Daily calendar sync. The database jobs (recurring meetups, "happening soon" nudges) run hourly in pg_cron: supabase/cron.sql.
// Vercel Cron sends `Authorization: Bearer $CRON_SECRET` when CRON_SECRET is set on the project.
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { results, error } = await syncAllCalendars(createAdminClient(), { deadline: Date.now() + SYNC_BUDGET_MS });
  return Response.json({ calendars: results, errors: error ? [error] : [] });
}
