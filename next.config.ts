import type { NextConfig } from 'next';

const config: NextConfig = {
  // libsql has a native part and must not be bundled.
  serverExternalPackages: ['@libsql/client', 'libsql', 'exceljs'],
  poweredByHeader: false,
  // Spreadsheets and up to 4 statement PDFs per upload are bigger than the 1 MB default.
  experimental: { serverActions: { bodySizeLimit: '90mb' } },
};

export default config;
