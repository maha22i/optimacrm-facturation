import type { NextConfig } from "next";

// Backend appelé par le proxy de développement (en production, nginx relaie
// /api/client et /uploads vers le backend sur la même adresse que le portail).
const API_PROXY_TARGET = process.env.API_PROXY_TARGET || 'http://localhost:3001';

const nextConfig: NextConfig = {
  output: 'standalone',
  // Portail d'un tenant en local : http://<slug>.localhost:3002
  allowedDevOrigins: ['*.localhost'],
  async rewrites() {
    if (process.env.NODE_ENV === 'production') return [];
    return [
      { source: '/api/client/:path*', destination: `${API_PROXY_TARGET}/api/client/:path*` },
      { source: '/uploads/:path*', destination: `${API_PROXY_TARGET}/uploads/:path*` },
    ];
  },
};

export default nextConfig;
