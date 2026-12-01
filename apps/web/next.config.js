/** @type {import('next').NextConfig} */
module.exports = {
  output: 'standalone',
  reactStrictMode: true,
  transpilePackages: ['@pkb/contracts'],
  // Interview Check moved out of the English section; review cards filed earlier link to the old path.
  async redirects() {
    return [
      { source: '/english/interview', destination: '/interview', permanent: true },
      { source: '/english/interview/:id', destination: '/interview/:id', permanent: true },
    ];
  },
  // Monorepo: let the standalone build trace files from the workspace root.
  experimental: { outputFileTracingRoot: require('path').join(__dirname, '../../') },
};
