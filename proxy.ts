import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { configured, url, key } from "./lib/config";
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  let signedIn = false;
  if (configured) {
    const db = createServerClient(url!, key!, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(items, headers) {
          for (const { name, value } of items) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of items)
            response.cookies.set(name, value, options);
          if (headers)
            for (const [name, value] of Object.entries(headers))
              response.headers.set(name, value);
        },
      },
    });
    // Refresh cookies here. The data layer verifies identity before every protected read or write.
    const { data } = await db.auth.getSession();
    signedIn = Boolean(data.session);
  }
  if (
    !signedIn &&
    request.method === "GET" &&
    request.nextUrl.pathname !== "/login"
  ) {
    const login = NextResponse.redirect(new URL("/login", request.url));
    for (const cookie of response.cookies.getAll()) login.cookies.set(cookie);
    response = login;
  }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
export const config = {
  matcher: ["/", "/login", "/onboarding", "/moderation", "/post/:path*", "/profile/:path*", "/api/profile-image", "/messages/:path*", "/settings"],
};
