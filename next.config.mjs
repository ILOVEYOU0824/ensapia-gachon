import { loadEnvLocal } from './scripts/env-local.mjs';

// 로컬에서는 .env.local 값을 시스템 환경 변수보다 우선해요. (배포 환경에는 .env.local이 없음)
loadEnvLocal();

/** @type {import('next').NextConfig} */
const nextConfig = { reactStrictMode: true };
export default nextConfig;
