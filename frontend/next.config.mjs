const isProduction = process.env.NODE_ENV === "production";

/**
 * Адрес backend для прокси /api/v1/*. rewrites() вычисляются при `next build`, поэтому в Docker
 * BACKEND_URL нужно передавать при сборке образа (ARG BACKEND_URL), а не при запуске контейнера.
 * Адрес должен быть доступен из контейнера frontend (например, http://backend:8080 в сети compose);
 * localhost внутри контейнера указывает на сам контейнер frontend.
 */
const backendUrl = process.env.BACKEND_URL?.replace(/\/$/, "");
if (isProduction && !backendUrl) {
  throw new Error("BACKEND_URL не задан: прокси /api/v1 не знает, куда отправлять запросы. Передайте его при сборке, например --build-arg BACKEND_URL=http://backend:8080");
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  output: "standalone",
  // Браузер ходит на /api/v1/* своего же origin, Next.js проксирует запросы на backend: CORS не нужен.
  async rewrites() {
    return [{ source: "/api/v1/:path*", destination: `${backendUrl || "http://localhost:8080"}/api/v1/:path*` }];
  },
};
export default nextConfig;
