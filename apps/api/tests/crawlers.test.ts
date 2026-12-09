import assert from "node:assert/strict";
import { test } from "node:test";
import { isBlockedScraper, isValidAssetParam } from "../src/lib/crawlers";
import { handleDispenserStats } from "../src/routes/dispenser-stats";
import { handleAssetPoolVenue, handlePool } from "../src/routes/pools";

test("isBlockedScraper blocks bulk scrapers while allowing search engines and browsers", () => {
  for (const ua of [
    "Mozilla/5.0 (compatible; Baiduspider-render/2.0; +http://www.baidu.com/search/spider.html)",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) (compatible; meta-webindexer/1.1)",
    "Mozilla/5.0 AppleWebKit/537.36 (compatible; Reflectionbot/1.0)",
    "Mozilla/5.0 (compatible; SERankingBacklinksBot/1.0)",
    "Mozilla/5.0 AppleWebKit/537.36 (compatible; Amazonbot/0.1)",
  ]) {
    assert.equal(isBlockedScraper(ua), true, ua);
  }

  for (const ua of [
    "",
    null,
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-SearchBot/1.0)",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/154.0.0.0 Safari/537.36",
  ]) {
    assert.equal(isBlockedScraper(ua), false, String(ua));
  }
});

test("isValidAssetParam accepts Counterparty assets and rejects scanner probes", () => {
  for (const valid of ["XCP", "PEPECASH", "A15223394218372012000", "RARE.PEPE", "FOO.bar-1_2"]) {
    assert.equal(isValidAssetParam(valid), true, valid);
  }
  for (const invalid of ["", ".ENV.GCP", "%2F.ENV.AZURE", "../etc/passwd", "foo bar", "A\u0000B", "trailing."]) {
    assert.equal(isValidAssetParam(invalid), false, invalid);
  }
});

test("pool and dispenser-stats routes reject invalid asset probes before touching D1", async () => {
  const failingDb = {
    prepare() {
      throw new Error("DB must not be queried for invalid asset params");
    },
  } as unknown as D1Database;

  const url = new URL("https://api.xcpdex.com/pools/.ENV.GCP");
  assert.equal((await handlePool(url, failingDb, ".ENV.GCP")).status, 400);
  assert.equal((await handleAssetPoolVenue(url, failingDb, "%2F.ENV")).status, 400);
  assert.equal((await handleDispenserStats(url, failingDb, "../etc/passwd")).status, 400);
});
