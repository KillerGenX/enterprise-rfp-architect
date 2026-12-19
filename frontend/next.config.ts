import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Static export deploys cleanly to Cloudflare Pages with zero server runtime friction
  output: "export",
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
