import { withAuth } from "next-auth/middleware";
import { getToken } from "next-auth/jwt";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { clearAllAuthCookies, decodeGateUsername, verifyGateCookie } from "@/lib/ssoGate";

const authMiddleware = withAuth(
  function middleware(req) {
    const path = req.nextUrl.pathname;
    const role = req.nextauth.token?.role;

    if (
      (path.startsWith("/dashboard/users") || path.startsWith("/dashboard/logs")) &&
      role !== "superadmin"
    ) {
      return NextResponse.redirect(new URL("/dashboard", req.url));
    }

    if (path.startsWith("/dashboard/settings") && role === "manager") {
      return NextResponse.redirect(new URL("/dashboard", req.url));
    }
  },
  {
    callbacks: {
      authorized: ({ token }) => !!token?.role && !!token?.id,
    },
  }
);

const PROTECTED_APP_PATHS = [
  "/dashboard",
  "/api/transactions",
  "/api/baby-food",
  "/api/in-kind-aid",
  "/api/petitions",
  "/api/presentations",
  "/api/application-files",
  "/api/logs",
  "/api/admin",
];

function getBaseOrigin(req: NextRequest): string {
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
  const host = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || req.headers.get("host");
  return (
    process.env.NEXTAUTH_URL?.replace(/\/+$/, "") ||
    (host ? `${proto}://${host}` : req.nextUrl.origin)
  );
}

export default async function middleware(req: NextRequest, event: any) {
  const { pathname } = req.nextUrl;
  const ssoSecret = process.env.PANEL_SSO_SECRET;
  const baseOrigin = getBaseOrigin(req);
  const gateCookie = req.cookies.get("vakif_panel_gate")?.value;

  // PANEL_SSO_SECRET tanımlıysa doğrudan URL erişimini ve süresi bitmiş/çıkış yapılmış panel oturumlarını engelle
  if (ssoSecret) {
    const isGateValid = gateCookie ? await verifyGateCookie(gateCookie, ssoSecret) : false;

    if (!isGateValid) {
      const rawPanel = (
        process.env.PANEL_URL ||
        process.env.PANEL_INTERNAL_URL ||
        "https://www.vakifyonetim.space"
      )
        .trim()
        .replace(/\/+$/, "");
      const panelUrl =
        rawPanel === "https://vakifyonetim.space"
          ? "https://www.vakifyonetim.space"
          : rawPanel;

      if (pathname.startsWith("/api/")) {
        const apiRes = NextResponse.json(
          {
            error: "Merkezi Panel oturumunuz sonlandırıldı veya doğrudan erişim engellendi.",
            code: "PANEL_SESSION_ENDED",
            redirectTo: panelUrl,
          },
          { status: 403 }
        );
        return clearAllAuthCookies(apiRes);
      }
      const redirectRes = NextResponse.redirect(panelUrl);
      return clearAllAuthCookies(redirectRes);
    }
  }

  const nextAuthSecret = process.env.NEXTAUTH_SECRET || ssoSecret;
  const sessionToken = nextAuthSecret
    ? await getToken({ req, secret: nextAuthSecret }).catch(() => null)
    : null;
  const gateUsername = decodeGateUsername(gateCookie);
  const tokenUsername = typeof sessionToken?.username === "string" ? sessionToken.username.toLowerCase() : "";

  // Başka bir VakıfPanel kullanıcısı geçiş yaptıysa eski oturumu temizle
  if (gateUsername && sessionToken?.id && tokenUsername && tokenUsername !== gateUsername) {
    const cleanRes = NextResponse.redirect(`${baseOrigin}/login`);
    cleanRes.cookies.set("next-auth.session-token", "", { path: "/", maxAge: 0 });
    cleanRes.cookies.set("__Secure-next-auth.session-token", "", { path: "/", secure: true, maxAge: 0 });
    return cleanRes;
  }

  // Aktif oturumu olan kullanıcıyı tekrar login ekranına sokmadan doğrudan ana panele yönlendir
  if (
    (pathname === "/" || pathname === "/login" || pathname === "/sa-login") &&
    sessionToken?.id &&
    sessionToken?.role &&
    (!gateUsername || !tokenUsername || tokenUsername === gateUsername)
  ) {
    return NextResponse.redirect(`${baseOrigin}/dashboard`);
  }

  const requiresAuth = PROTECTED_APP_PATHS.some((prefix) => pathname.startsWith(prefix));
  if (requiresAuth) {
    return (authMiddleware as any)(req, event);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|logo-sydv.jpg|logo-vakif.jpg|api/sso/callback|api/sso/logout|api/sso/status|yetkisiz-erisim).*)",
  ],
};
