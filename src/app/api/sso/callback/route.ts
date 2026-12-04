import crypto from "crypto";
import { NextResponse } from "next/server";
import { encode } from "next-auth/jwt";
import bcrypt from "bcryptjs";
import dbConnect from "@/lib/db";
import User from "@/models/User";
import { invalidateUserSessionCache } from "@/lib/authOptions";
import { verifyPanelJwt, signGateCookie } from "@/lib/ssoGate";
import {
  SUPERADMIN_DISPLAY_NAME,
  SUPERADMIN_DEFAULT_TITLE,
  formatStaffDisplayName,
  formatStaffDisplayTitle,
} from "@/lib/staffIdentity";

function getPublicOrigin(req: Request, url: URL): string {
  if (process.env.NEXTAUTH_URL) {
    return process.env.NEXTAUTH_URL.replace(/\/+$/, "");
  }
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || url.protocol.replace(":", "") || "https";
  const host = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || req.headers.get("host") || url.host;
  return `${proto}://${host}`;
}

function mapPanelRoleToVakifRole(userRole?: string, legacyRole?: string): "superadmin" | "manager" | "personnel" {
  if (userRole === "superadmin" || userRole === "admin" || legacyRole === "panel_admin") {
    return "superadmin";
  }
  if (userRole === "manager" || legacyRole === "panel_manager") {
    return "manager";
  }
  return "personnel";
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const publicOrigin = getPublicOrigin(req, url);
  const secret = process.env.PANEL_SSO_SECRET;

  if (!secret) {
    return NextResponse.redirect(`${publicOrigin}/login`);
  }

  const token = url.searchParams.get("token");
  if (!token) {
    return NextResponse.redirect(`${publicOrigin}/yetkisiz-erisim`);
  }

  const hostHeader = req.headers.get("x-forwarded-host") || req.headers.get("host") || url.host;
  const payload = await verifyPanelJwt(token, secret, hostHeader);

  if (!payload) {
    return NextResponse.redirect(`${publicOrigin}/yetkisiz-erisim`);
  }

  const username = (payload.username || "").trim().toLowerCase();
  if (!username) {
    return NextResponse.redirect(`${publicOrigin}/yetkisiz-erisim`);
  }

  const email = (payload.email || payload.sub || "edirnesydv@gmail.com").toLowerCase();
  const mappedRole = mapPanelRoleToVakifRole(payload.userRole, payload.role);
  const rawFullName = (payload.name || username).trim();
  const fullName = formatStaffDisplayName(rawFullName, mappedRole, email);

  const { cookieValue, maxAge } = await signGateCookie(
    {
      email,
      uid: payload.uid,
      username,
      sid: payload.sid,
      tv: payload.tv,
      sessionExp: payload.sessionExp,
      mode: payload.mode,
    },
    secret
  );

  await dbConnect();

  const escapedUsername = username.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let user = await User.findOne({
    email: { $regex: new RegExp(`^${escapedUsername}$`, "i") },
  });

  if (!user) {
    user = await User.findOne({
      email: { $regex: new RegExp(`^${escapedUsername}@`, "i") },
    });
  }

  if (!user && username === "gokhan") {
    user =
      (await User.findOne({ email: { $regex: /^gokhansucsuz@gmail\.com$/i } })) ||
      (await User.findOne({ role: "superadmin" }));
  }

  if (!user) {
    const allUsers = await User.find();
    const targetNameLower = fullName.toLocaleLowerCase("tr-TR");
    for (const candidate of allUsers) {
      if (
        candidate.name &&
        String(candidate.name).trim().toLocaleLowerCase("tr-TR") === targetNameLower
      ) {
        user = candidate;
        break;
      }
    }
  }

  if (!user) {
    const randomPassword = crypto.randomBytes(24).toString("hex");
    const hashedPassword = await bcrypt.hash(randomPassword, 10);
    user = await User.create({
      name: fullName,
      email: username,
      password: hashedPassword,
      role: mappedRole,
      title: mappedRole === "superadmin" ? SUPERADMIN_DEFAULT_TITLE : "",
    });
  } else {
    let changed = false;
    if (user.role !== mappedRole) {
      user.role = mappedRole;
      changed = true;
    }
    if (mappedRole === "superadmin") {
      if (user.name !== SUPERADMIN_DISPLAY_NAME) {
        user.name = SUPERADMIN_DISPLAY_NAME;
        changed = true;
      }
      const normalizedTitle = formatStaffDisplayTitle(user.title, mappedRole, user.name, user.email);
      if (user.title !== normalizedTitle) {
        user.title = normalizedTitle;
        changed = true;
      }
    }
    if (changed) {
      await user.save();
    }
    invalidateUserSessionCache(user._id.toString());
  }

  void import("@/models/Log")
    .then(({ default: Log }) =>
      Log.create({
        userId: user._id,
        action: "VakıfPanel SSO Girişi",
        details: `${fullName} (@${username}) VakıfPanel üzerinden "${mappedRole === "superadmin" ? SUPERADMIN_DISPLAY_NAME : mappedRole === "manager" ? "Müdür" : "Personel"}" yetkisiyle doğrudan bağlandı.`,
      })
    )
    .catch(() => {});

  const nextAuthSecret = process.env.NEXTAUTH_SECRET || secret;
  const sessionCookieMaxAge = Math.max(maxAge, 30 * 24 * 3600);
  const sessionJwt = await encode({
    token: {
      id: user._id.toString(),
      sub: user._id.toString(),
      name: formatStaffDisplayName(user.name || fullName, mappedRole, user.email),
      email: user.email,
      role: mappedRole,
      username,
      googleVerified: true,
      ssoSid: payload.sid || "",
    },
    secret: nextAuthSecret,
    maxAge: sessionCookieMaxAge,
  });

  const isSecure = publicOrigin.startsWith("https://") || process.env.NODE_ENV === "production";
  const sessionCookieName = isSecure
    ? "__Secure-next-auth.session-token"
    : "next-auth.session-token";

  const res = NextResponse.redirect(`${publicOrigin}/dashboard`);
  res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
  res.cookies.set("vakif_panel_gate", cookieValue, {
    httpOnly: true,
    secure: isSecure,
    sameSite: "lax",
    path: "/",
    maxAge,
  });
  res.cookies.set(sessionCookieName, sessionJwt, {
    httpOnly: true,
    secure: isSecure,
    sameSite: "lax",
    path: "/",
    maxAge: sessionCookieMaxAge,
  });

  return res;
}
