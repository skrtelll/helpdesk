/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  output: "standalone",
};

// Только npm run dev: локальный compose не содержит nginx.
// Если переменная не задана, маршрутизация остаётся за внешним reverse proxy.
if (process.env.NODE_ENV === "development" && process.env.HELPDESK_DEV_API_ORIGIN) {
  const backend = new URL(process.env.HELPDESK_DEV_API_ORIGIN);
  if (!["http:", "https:"].includes(backend.protocol) || backend.username || backend.password ||
      backend.pathname !== "/" || backend.search || backend.hash) {
    throw new Error("HELPDESK_DEV_API_ORIGIN должен быть HTTP(S)-origin без пути и credentials");
  }
  nextConfig.rewrites = async () => [
    { source: "/api/v1/:path*", destination: `${backend.origin}/api/v1/:path*` },
  ];
}

export default nextConfig;
