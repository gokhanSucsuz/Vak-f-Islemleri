import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  compress: true,
  poweredByHeader: false,
  experimental: {
    optimizePackageImports: ["lucide-react", "recharts", "date-fns"],
  },
  async headers() {
    return [
      {
        // Global güvenlik başlıkları (Clickjacking, MIME sniffing, COOP/CORP, HSTS, Permissions-Policy)
        source: "/:path*",
        headers: [
          {
            // Yalnızca VakıfPanel süper uygulaması (*.vakifyonetim.space) dahili modül olarak gömebilir
            key: "Content-Security-Policy",
            value:
              "frame-ancestors 'self' https://www.vakifyonetim.space https://vakifyonetim.space https://*.vakifyonetim.space",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), geolocation=(self), fullscreen=(self), microphone=(), focus-without-user-activation=()",
          },
          {
            key: "Cross-Origin-Opener-Policy",
            value: "same-origin-allow-popups",
          },
          {
            key: "Cross-Origin-Resource-Policy",
            value: "same-site",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains",
          },
        ],
      },
      {
        // KVKK: Kişisel veri taşıyan API yanıtları tarayıcı/proxy önbelleğine yazılmaz
        source: "/api/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "private, no-store, no-cache, must-revalidate",
          },
          {
            key: "Pragma",
            value: "no-cache",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
