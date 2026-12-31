import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { SWRProvider } from "@/lib/swr-provider";
import { WalletProvider } from "@/lib/wallet/wallet-context";
import { SatsProvider } from "@/lib/sats-context";
import { DisplayPreferencesProvider } from "@/lib/display-preferences";
import { TopBar } from "@/components/top-bar";
import { Footer } from "@/components/footer";
import { StatusBar } from '@/components/status-bar'
import { FathomAnalytics } from "./fathom";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://xcpdex.com"),
  title: { default: "Trade XCP on Bitcoin | XCP DEX", template: "%s | XCP DEX" },
  description: "Buy and sell XCP, Rare Pepes and every other Counterparty token on Bitcoin, through orders, dispensers and pools.",
  openGraph: {
    siteName: "XCP DEX",
    type: "website",
    locale: "en_US",
    images: [{ url: "/og.png", width: 1200, height: 630 }],
  },
  twitter: {
    card: "summary_large_image",
  },
  robots: { index: true, follow: true },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`dark ${geistSans.variable} ${geistMono.variable}`}>
      <head>
        {/* Every page's data comes from origins the document never references,
            so the browser cannot discover them until React has hydrated and a
            hook fires — measured at 1560ms on the homepage, at which point each
            one pays a cold DNS + TCP + TLS handshake before its first byte.
            Opening the sockets while the JS is still downloading takes that
            handshake off the critical path.

            Only origins used on EVERY page belong here: a preconnect the page
            does not use holds a socket open for ten seconds for nothing. These
            four are all reached from the root layout — the DEX API everywhere,
            mempool.space and api.xcp.io from TopBar's useNetworkInfo, and
            Counterparty from WalletProvider's balance calls. api.xcp.fun is
            homepage-only, so it gets the cheaper DNS-only hint. */}
        <link rel="preconnect" href="https://api.xcpdex.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://mempool.space" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://api.xcp.io" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://api.counterparty.io:4000" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://api.xcp.fun" />
      </head>
      <body
        className="bg-zinc-950 pb-[calc(2.5rem+env(safe-area-inset-bottom))] text-zinc-100 antialiased"
      >
        <FathomAnalytics />
        <SWRProvider>
          <SatsProvider>
          <DisplayPreferencesProvider>
            <WalletProvider>
              <TopBar />
              {children}
              <Footer />
              <StatusBar />
            </WalletProvider>
          </DisplayPreferencesProvider>
          </SatsProvider>
        </SWRProvider>
      </body>
    </html>
  );
}
