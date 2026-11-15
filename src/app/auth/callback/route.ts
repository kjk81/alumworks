import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isLive } from "@/lib/supabase/env";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  if (isLive() && code) {
    const sb = await createClient();
    const { error } = await sb.auth.exchangeCodeForSession(code);
    const next = searchParams.get("next") ?? "";
    if (!error) return NextResponse.redirect(`${origin}${/^\/(?!\/)/.test(next) ? next : "/feed"}`);
  }
  return NextResponse.redirect(`${origin}/login?error=link`);
}
