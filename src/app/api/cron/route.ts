import type { NextRequest } from "next/server";
import { syncAllCalendars } from "@/lib/import/sync";
import { createAdminClient } from "@/lib/server/admin";

export const maxDuration = 60;

// Scheduled work: sync external calendars, roll recurring meetups forward, send "happening soon" nudges.
// Vercel Cron sends `Authorization: Bearer $CRON_SECRET` when CRON_SECRET is set on the project.
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const admin = createAdminClient();
  const calendars = await syncAllCalendars(admin);
  const series = await admin.rpc("materialize_all_series");
  const soon = await admin.rpc("notify_happening_soon");
  return Response.json({
    calendars,
    occurrencesCreated: series.data ?? 0,
    errors: [series.error?.message, soon.error?.message].filter(Boolean),
  });
}
