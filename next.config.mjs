/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["bcryptjs", "nodemailer", "node-cron", "@prisma/client", "prisma"],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
