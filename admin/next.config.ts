import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Deploy sebagai container Docker terpisah dari webapp (IDCloudHost VPS).
  output: "standalone",
};

export default nextConfig;
