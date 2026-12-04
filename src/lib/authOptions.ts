import { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import GoogleProvider from "next-auth/providers/google";
import dbConnect from "@/lib/db";
import User from "@/models/User";
import bcrypt from "bcryptjs";
import {
  SUPERADMIN_DISPLAY_NAME,
  SUPERADMIN_DEFAULT_TITLE,
  formatStaffDisplayName,
  formatStaffDisplayTitle,
} from "@/lib/staffIdentity";

type SessionUserCacheEntry = {
  expiresAt: number;
  name: string;
  role: string;
  title: string;
  authorizedModules: string[];
  isAuthorized: boolean;
  canManageSystem: boolean;
};

const globalAuthCache = globalThis as unknown as {
  __vakifSessionUserCache?: Map<string, SessionUserCacheEntry>;
};

const sessionUserCache =
  globalAuthCache.__vakifSessionUserCache ||
  (globalAuthCache.__vakifSessionUserCache = new Map<string, SessionUserCacheEntry>());

const SESSION_USER_CACHE_TTL_MS = 5 * 60 * 1000; // 5 dakika (yetki değişiminde anında temizlenir)

export function invalidateUserSessionCache(userId?: string) {
  if (userId) sessionUserCache.delete(String(userId));
  else sessionUserCache.clear();
  void import("@/lib/permissions")
    .then((m) => m.invalidatePermissionsCache(userId))
    .catch(() => {});
}

export const authOptions: NextAuthOptions = {
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID as string,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET as string,
    }),
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Şifre", type: "password" },
        loginType: { label: "Giriş Tipi", type: "text" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          throw new Error("Lütfen e-posta ve şifrenizi giriniz");
        }

        await dbConnect();

        const cleanEmail = credentials.email.trim();
        let user = await User.findOne({ email: cleanEmail });
        if (!user) {
          const escaped = cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          user = await User.findOne({ email: { $regex: new RegExp(`^${escaped}$`, "i") } });
        }

        if (!user) {
          throw new Error("Kullanıcı bulunamadı");
        }

        const isPasswordMatch = await bcrypt.compare(credentials.password, user.password);

        if (!isPasswordMatch) {
          throw new Error("Hatalı şifre");
        }

        // Giriş tipi kontrolü
        const isSuperAdminLogin = credentials.loginType === "superadmin";
        
        if (isSuperAdminLogin && user.role !== "superadmin") {
          throw new Error("Bu alandan sadece Gökhan SUÇSUZ (Sistem Yöneticisi) giriş yapabilir.");
        }
        
        if (!isSuperAdminLogin && user.role === "superadmin") {
          throw new Error("Yönetici girişi için /sa-login sayfasını kullanınız.");
        }

        const resolvedName = formatStaffDisplayName(user.name, user.role, user.email);
        const resolvedTitle = formatStaffDisplayTitle(user.title, user.role, resolvedName, user.email);

        // Süper Admin kaydında eski "Süper Admin" adı veya boş unvan varsa güvenli şekilde güncelle
        if (
          user.role === "superadmin" &&
          (user.name !== SUPERADMIN_DISPLAY_NAME || !user.title || user.title === "Personel")
        ) {
          user.name = SUPERADMIN_DISPLAY_NAME;
          user.title = resolvedTitle;
          void user.save().catch(() => {});
        }

        // Mevcut personelin aktif şifresini AES-256-GCM şifreli alanda güncel tut
        if (user.role !== "superadmin" && user.passwordVisible !== credentials.password) {
          user.passwordVisible = credentials.password;
          void user.save().catch(() => {});
        }
        
        void import("@/models/Log")
          .then(({ default: Log }) =>
            Log.create({
              userId: user._id,
              action: "Sisteme Giriş Yaptı",
              details: `${user.role === "superadmin" ? SUPERADMIN_DISPLAY_NAME : user.role === "manager" ? "Müdür" : "Personel"} (Şifre ile) olarak giriş yapıldı.`,
            })
          )
          .catch(() => {});

        return {
          id: user._id.toString(),
          name: resolvedName,
          email: user.email,
          role: user.role,
        };
      },
    }),
  ],
  callbacks: {
    async signIn({ user, account }) {
      if (account?.provider === "google") {
        if (user.email !== "edirnesydv@gmail.com") {
          throw new Error("Sisteme sadece yetkili Google hesabı (edirnesydv@gmail.com) ile erişim sağlanabilir.");
        }
        // Google girişi başarılı, sadece kapıyı açıyoruz.
        return true;
      }
      return true;
    },
    async jwt({ token, user, account }) {
      if (account?.provider === "google") {
        token.googleVerified = true;
        // Eski rolleri sıfırlayalım ki tam yetkili gibi girmesin
        delete token.role;
        delete token.id;
      } else if (user) {
        token.role = user.role;
        token.id = user.id;
        token.name = formatStaffDisplayName(user.name, user.role, user.email);
        token.loginTime = Math.floor(Date.now() / 1000);
        if ((user as any).username) {
          token.username = (user as any).username;
        }
      }

      if (token.role === "superadmin" || token.name) {
        token.name = formatStaffDisplayName(
          token.name as string,
          token.role as string,
          token.email as string
        );
      }

      // VakıfPanel harici alt sistemlerde bağımsız saat kısıtı uygulanmaz;
      // oturum sonlandırma merkezi VakıfPanel üzerinden yönetilir.
      return token;
    },
    async session({ session, token }) {
      // Token süresi dolmuşsa veya yetkiler silinmişse oturumu geçersiz kıl
      if (!token || !token.id || !token.role) {
        return {
          ...session,
          user: undefined,
          expires: new Date(0).toISOString(),
        } as any;
      }

      if (token.googleVerified) {
        (session as any).googleVerified = true;
      }
      if (token.role && session.user) {
        session.user.role = token.role as string;
        session.user.id = token.id as string;
        session.user.name = formatStaffDisplayName(
          session.user.name || (token.name as string),
          token.role as string,
          session.user.email || (token.email as string)
        );
        try {
          const uid = String(token.id);
          const cached = sessionUserCache.get(uid);
          if (cached && cached.expiresAt > Date.now()) {
            session.user.role = cached.role;
            session.user.name = formatStaffDisplayName(
              cached.name || session.user.name,
              cached.role,
              session.user.email
            );
            (session.user as any).title = formatStaffDisplayTitle(
              cached.title,
              cached.role,
              session.user.name,
              session.user.email
            );
            session.user.authorizedModules = cached.authorizedModules as any;
            session.user.isAuthorized = cached.isAuthorized;
            session.user.canManageSystem = cached.canManageSystem;
            return session;
          }

          await dbConnect();
          const dbUser = (await User.findById(token.id)
            .select("name email role title canManageApplications authorizedModules")
            .lean()) as {
            name?: string;
            email?: string;
            role?: string;
            title?: string;
            canManageApplications?: boolean;
            authorizedModules?: string[];
          } | null;
          if (dbUser) {
            const { ALL_PERMISSION_MODULE_KEYS, resolveUserAuthorizedModules } = await import(
              "@/lib/permissions"
            );
            const liveRole = dbUser.role || (token.role as string);
            const liveName = formatStaffDisplayName(
              dbUser.name || session.user.name,
              liveRole,
              dbUser.email || session.user.email
            );
            const liveTitle = formatStaffDisplayTitle(
              dbUser.title,
              liveRole,
              liveName,
              dbUser.email || session.user.email
            );
            const authorizedModules =
              liveRole === "superadmin" || liveRole === "manager"
                ? [...ALL_PERMISSION_MODULE_KEYS]
                : resolveUserAuthorizedModules(dbUser);
            const isAuthorized =
              liveRole === "superadmin" ||
              liveRole === "manager" ||
              authorizedModules.length > 0;
            const canManageSystem =
              liveRole === "superadmin" || liveRole === "manager" || isAuthorized;
            session.user.role = liveRole;
            session.user.name = liveName;
            (session.user as any).title = liveTitle;
            session.user.authorizedModules = authorizedModules;
            session.user.isAuthorized = isAuthorized;
            session.user.canManageSystem = canManageSystem;
            sessionUserCache.set(uid, {
              expiresAt: Date.now() + SESSION_USER_CACHE_TTL_MS,
              name: liveName,
              role: liveRole,
              title: liveTitle,
              authorizedModules,
              isAuthorized,
              canManageSystem,
            });
          } else {
            if (token.role === "superadmin") {
              session.user.name = SUPERADMIN_DISPLAY_NAME;
              (session.user as any).title = SUPERADMIN_DEFAULT_TITLE;
            }
            session.user.authorizedModules = [];
            session.user.isAuthorized = token.role === "superadmin";
            session.user.canManageSystem =
              token.role === "superadmin" || token.role === "manager";
          }
        } catch {
          if (token.role === "superadmin") {
            session.user.name = SUPERADMIN_DISPLAY_NAME;
            (session.user as any).title = SUPERADMIN_DEFAULT_TITLE;
          }
          session.user.authorizedModules = [];
          session.user.isAuthorized = token.role === "superadmin";
          session.user.canManageSystem =
            token.role === "superadmin" || token.role === "manager";
        }
      }
      return session;
    },
  },
  pages: {
    signIn: "/login",
  },
  session: {
    strategy: "jwt",
    maxAge: 30 * 24 * 60 * 60, // VakıfPanel merkezi kapı yönetimli
  },
  jwt: {
    maxAge: 30 * 24 * 60 * 60, // VakıfPanel merkezi kapı yönetimli
  },
  secret: process.env.NEXTAUTH_SECRET,
};
