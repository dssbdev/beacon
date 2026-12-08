import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["pg"],
  // Bottom-right keeps the dev badge off the sidebar's profile card: it lands on the empty tail of the daily rail.
  devIndicators: { position: "bottom-right" },
};

export default nextConfig;
