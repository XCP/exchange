import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  // Its badge sits on the bottom bar. Errors still show without it.
  devIndicators: false,
  async headers() {
    return [
      { source: "/.well-known/:path*", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] },
      { source: "/.well-known/wallet-app.json", headers: [{ key: "Content-Type", value: "application/json; charset=utf-8" }] },
      { source: "/wallet-app/:path*", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] },
    ];
  },
  reactCompiler: true,
  // /swap used to be the atomic-swap surface; it now belongs to the pool+book
  // swap widget, so the old paths move to /atomic permanently. Listing links
  // were shared and indexed, so these have to keep resolving.
  async redirects() {
    return [
      // One address for the site. A wallet is connected to one of them, not to both.
      { source: '/:path((?!api/).*)', has: [{ type: 'host', value: 'www.xcpdex.com' }], destination: 'https://xcpdex.com/:path', permanent: false },
      // These two keep working because they are literal paths, matched ahead
      // of the deep-link catch-all below them.
      { source: '/swap/sell', destination: '/atomic/sell', permanent: true },
      { source: '/swap/buy/:id', destination: '/atomic/buy/:id', permanent: true },
      // NOTE: there is deliberately no /swap/:asset -> /atomic/:asset rule.
      // That segment now means "swap this asset", and a redirect would
      // swallow every deep link the form produces. An old atomic listing
      // link like /swap/PEPECASH lands on the swap form for PEPECASH, which
      // is a reasonable destination rather than a 404.
      // Dispensing split into the two sides it always had, each with its own
      // URL so a share carries the side. Buying is the common case.
      // The browse surfaces live under one Explore tab set. Exact paths only
      // — /pool/:lp_asset is a detail page and stays where it is.
      // A collection used to be a query on the list; it has a page of its own now.
      { source: '/explore/:list(orders|dispensers)', has: [{ type: 'query', key: 'v', value: '(?<collection>[\\w-]+)' }], destination: '/explore/:list/:collection', permanent: false },
      // Addresses from earlier versions of the site, still followed from elsewhere.
      { source: '/asset/:asset', destination: '/:asset', permanent: false },
      { source: '/market/:base([^_/]+)_:quote', destination: '/:base', permanent: false },
      { source: '/markets/:asset', destination: '/:asset', permanent: false },
      // Bitcoin is not an asset of its own here, only what others are paid for with.
      { source: '/BTC', destination: '/price/BTC', permanent: false },
      { source: '/address/:address', destination: '/portfolio/:address', permanent: false },
      { source: '/trade', destination: '/explore/orders', permanent: true },
      { source: '/dispensers', destination: '/explore/dispensers', permanent: true },
      { source: '/pool', destination: '/explore/pools', permanent: true },
      // There is no separate "create a pool" step: the first deposit into a
      // pair that has none IS the creation, and /liquidity already handles
      // that case. Config redirects run before the filesystem, so this beats
      // the /pool/[lp_asset] forwarder below.
      { source: '/pool/create', destination: '/liquidity/deposit', permanent: true },
      { source: '/explore', destination: '/explore/orders', permanent: false },
      // Pages few people opened, now part of the ones they do. Temporary, so a
      // browser does not hold on to them if one is brought back.
      { source: '/explore/assets', destination: '/', permanent: false },
      { source: '/explore/markets', destination: '/', permanent: false },
      { source: '/deals', destination: '/explore/dispensers', permanent: false },
      { source: '/mempool', destination: '/#mempool', permanent: false },
      { source: '/positions', destination: '/portfolio#pools', permanent: false },
      { source: '/launches', destination: '/explore/pools#launches', permanent: false },
      { source: '/explore/fairminters', destination: '/explore/pools#launches', permanent: false },
      { source: '/explore/launches', destination: '/explore/pools#launches', permanent: false },
      // Nothing is called "dispense" any more: the two sides of it are /buy
      // and /sell, and the inventory is a browse surface. Bare goes to the
      // inventory; naming an asset is an intent to buy from one.
      { source: '/dispense', destination: '/explore/dispensers', permanent: true },
      { source: '/dispense/:asset', destination: '/buy/:asset', permanent: true },
    ]
  },
  turbopack: {
    root: path.resolve(process.cwd(), "../.."),
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'cdn.xcp.io' },
    ],
  },
};

export default nextConfig;
