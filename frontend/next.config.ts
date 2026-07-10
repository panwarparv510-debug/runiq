import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

const nextConfig: NextConfig = {
  ...(isDev && {
    allowedDevOrigins: [
      "192.168.29.139",
      "192.168.29.*",
      "192.168.*",
    ],
  }),
};

export default nextConfig;
