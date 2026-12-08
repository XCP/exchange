import { NextResponse } from "next/server";

const BLOCKED_COMMERCIAL_CRAWLER =
  /(?:AhrefsBot|SemrushBot|MJ12bot|DotBot|SERankingBacklinksBot|DataForSeoBot|BLEXBot|Bytespider|PetalBot)/i;

const SCANNER_PROBE_PATH =
  /(?:^\/(?:\.env|\.git|wp-(?:admin|content|includes|login|json)|xmlrpc\.php|phpmyadmin|cgi-bin)|\.php$)/i;

export function middleware(request: Request) {
  const { pathname } = new URL(request.url);
  if (SCANNER_PROBE_PATH.test(pathname)) {
    return new NextResponse("Not Found", {
      status: 404,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "public, max-age=86400",
        "x-robots-tag": "noindex, nofollow",
      },
    });
  }

  if (!BLOCKED_COMMERCIAL_CRAWLER.test(request.headers.get("user-agent") ?? "")) {
    return NextResponse.next();
  }

  return new NextResponse("Forbidden", {
    status: 403,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
    },
  });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)"],
};
