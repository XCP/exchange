import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

describe("xcpdex Worker runtime", () => {
  it("loads in workerd and returns a bounded 404", async () => {
    const response = await exports.default.fetch("https://api.xcpdex.com/not-a-route");
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("404 Not Found");
  });

  it("serves the generated API contract through the production Worker entrypoint", async () => {
    const response = await exports.default.fetch("https://api.xcpdex.com/openapi.json");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    const contract = await response.json<{ info: { title: string } }>();
    expect(contract.info.title).toBe("XCP DEX Market Data API");
  });

  it("tracks distinct visitors in SitePresence without pre-hello N+1 flashes or closing-socket leaks", async () => {
    const connect = async () => {
      const res = await exports.default.fetch("https://api.xcpdex.com/ws/presence", {
        headers: { Upgrade: "websocket" },
      });
      expect(res.status).toBe(101);
      const ws = res.webSocket!;
      const counts: number[] = [];
      ws.addEventListener("message", (evt) => {
        const parsed = JSON.parse(String(evt.data)) as { type?: string; count?: number };
        if (parsed.type === "count" && typeof parsed.count === "number") counts.push(parsed.count);
      });
      ws.accept();
      return { ws, counts };
    };

    const waitFor = async (predicate: () => boolean) => {
      for (let i = 0; i < 40; i++) {
        if (predicate()) return;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error("Timed out waiting for SitePresence update");
    };

    const tab1 = await connect();
    await waitFor(() => tab1.counts.length >= 1);
    // Before hello, room had 0 visitors — newcomer sees 0 (not 1).
    expect(tab1.counts[0]).toBe(0);

    tab1.ws.send(JSON.stringify({ type: "hello", id: "visitor-1" }));
    await waitFor(() => tab1.counts.at(-1) === 1);

    // Second tab of the same visitor sees 1 (not 2!) before hello, and stays 1 after hello.
    const tab2 = await connect();
    await waitFor(() => tab2.counts.length >= 1);
    expect(tab2.counts[0]).toBe(1);
    const tab1EventsBeforeTab2Hello = tab1.counts.length;
    tab2.ws.send(JSON.stringify({ type: "hello", id: "visitor-1" }));
    await waitFor(() => tab2.counts.length >= 2);
    expect(tab2.counts.at(-1)).toBe(1);
    // tab1 should NOT receive a redundant broadcast when distinct headcount stayed 1.
    expect(tab1.counts.length).toBe(tab1EventsBeforeTab2Hello);

    // Second distinct visitor joins -> count becomes 2.
    const visitor2 = await connect();
    visitor2.ws.send(JSON.stringify({ type: "hello", id: "visitor-2" }));
    await waitFor(() => tab1.counts.at(-1) === 2 && visitor2.counts.at(-1) === 2);

    // Visitor 2 closes -> count drops to 1 immediately (closing socket excluded).
    visitor2.ws.close(1000, "bye");
    await waitFor(() => tab1.counts.at(-1) === 1);

    tab2.ws.close(1000, "bye");
    tab1.ws.close(1000, "bye");
  });
});
