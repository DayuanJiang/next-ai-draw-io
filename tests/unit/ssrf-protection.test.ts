import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
    blockedUrlReason,
    isPrivateUrl,
    publicOnlyDispatcher,
    publicOnlyLookup,
    redirectGuardedFetch,
} from "@/lib/ssrf-protection"

// Mock DNS so tests are deterministic and never hit the network.
const lookupMock = vi.hoisted(() => vi.fn())
vi.mock("node:dns/promises", () => ({
    default: { lookup: lookupMock },
    lookup: lookupMock,
}))

describe("isPrivateUrl", () => {
    beforeEach(() => {
        lookupMock.mockReset()
    })

    it("blocks private IPv6 URLs (string-only fast path, no DNS)", async () => {
        expect(await isPrivateUrl("http://[::1]/")).toBe(true)
        expect(await isPrivateUrl("http://[0:0:0:0:0:0:0:1]/")).toBe(true)
        expect(await isPrivateUrl("http://[::]/")).toBe(true)
        expect(await isPrivateUrl("http://[::ffff:127.0.0.1]/")).toBe(true)
        expect(await isPrivateUrl("http://[fc00::1]/")).toBe(true)
        expect(await isPrivateUrl("http://[fd12:3456:789a::1]/")).toBe(true)
        expect(await isPrivateUrl("http://[fe80::1]/")).toBe(true)
        expect(await isPrivateUrl("http://[fe9f::1]/")).toBe(true)
        expect(await isPrivateUrl("http://[febf::1]/")).toBe(true)
        expect(lookupMock).not.toHaveBeenCalled()
    })

    it("blocks IPv6 addresses that lead to a private IPv4 address", async () => {
        for (const address of [
            "2002:a9fe:a9fe::", // 6to4, 169.254.169.254
            "2002:7f00:1::",
            "2001:0:4136:e378:8000:63bf:5601:5601", // Teredo
            "64:ff9b::a9fe:a9fe", // NAT64, 169.254.169.254
            "64:ff9b::10.1.2.3",
            "64:ff9b::c0a8:101",
            "64:ff9b:1::a9fe:a9fe",
            "::7f00:1", // IPv4-compatible
            "fec0::1",
        ]) {
            expect(await isPrivateUrl(`http://[${address}]/`), address).toBe(
                true,
            )
        }
        expect(lookupMock).not.toHaveBeenCalled()
    })

    it("allows public IPv6 addresses, also those of IPv4 behind NAT64", async () => {
        for (const address of [
            "2606:4700:4700::1111",
            "2001:4860:4860::8888",
            "64:ff9b::808:808", // 8.8.8.8
        ]) {
            lookupMock.mockResolvedValue([{ address, family: 6 }])
            expect(await isPrivateUrl("http://v6.example/"), address).toBe(
                false,
            )
        }
    })

    it("blocks literal private IPv4 without DNS", async () => {
        expect(await isPrivateUrl("http://127.0.0.1/")).toBe(true)
        expect(await isPrivateUrl("http://10.0.0.5/")).toBe(true)
        expect(await isPrivateUrl("http://192.168.1.1/")).toBe(true)
        expect(await isPrivateUrl("http://169.254.169.254/")).toBe(true)
        expect(await isPrivateUrl("http://0.0.0.0/")).toBe(true)
        // 100.64.0.0/10 CGNAT (RFC 6598), routable in some cloud internal nets
        expect(await isPrivateUrl("http://100.64.0.1/")).toBe(true)
        expect(await isPrivateUrl("http://100.127.255.255/")).toBe(true)
        expect(lookupMock).not.toHaveBeenCalled()
    })

    it("treats CGNAT boundaries correctly", async () => {
        // 100.63.x and 100.128.x are outside 100.64.0.0/10 → public
        lookupMock.mockResolvedValue([{ address: "100.63.255.255", family: 4 }])
        expect(await isPrivateUrl("http://just-below.example/")).toBe(false)
        lookupMock.mockResolvedValue([{ address: "100.128.0.1", family: 4 }])
        expect(await isPrivateUrl("http://just-above.example/")).toBe(false)
    })

    it("blocks a hostname that resolves to a private IPv6 address", async () => {
        lookupMock.mockResolvedValue([{ address: "fd00::1", family: 6 }])
        expect(await isPrivateUrl("http://v6.example.com/")).toBe(true)
    })

    it("allows public URLs that resolve to public IPs", async () => {
        lookupMock.mockResolvedValue([{ address: "93.184.216.34", family: 4 }])
        expect(await isPrivateUrl("https://example.com/article")).toBe(false)
    })

    it("blocks public-looking hostnames that resolve to a private IP (DNS-rebinding-style bypass)", async () => {
        // e.g. 127-0-0-1.sslip.io resolves to 127.0.0.1
        lookupMock.mockResolvedValue([{ address: "127.0.0.1", family: 4 }])
        expect(await isPrivateUrl("http://127-0-0-1.sslip.io/")).toBe(true)
    })

    it("blocks when any resolved address is private", async () => {
        lookupMock.mockResolvedValue([
            { address: "93.184.216.34", family: 4 },
            { address: "10.1.2.3", family: 4 },
        ])
        expect(await isPrivateUrl("http://mixed.example.com/")).toBe(true)
    })

    it("blocks when DNS resolution fails", async () => {
        lookupMock.mockRejectedValue(new Error("ENOTFOUND"))
        expect(await isPrivateUrl("http://does-not-resolve.example/")).toBe(
            true,
        )
    })

    it("tells a name without a DNS answer from a private address", async () => {
        // A mistyped address must not be reported as a private one
        lookupMock.mockRejectedValue(new Error("ENOTFOUND"))
        expect(await blockedUrlReason("http://typo.example/")).toBe(
            "unresolved",
        )
        lookupMock.mockResolvedValue([{ address: "10.1.2.3", family: 4 }])
        expect(await blockedUrlReason("http://intranet.example/")).toBe(
            "private",
        )
        expect(await blockedUrlReason("http://127.0.0.1/")).toBe("private")
        lookupMock.mockResolvedValue([{ address: "93.184.216.34", family: 4 }])
        expect(await blockedUrlReason("https://example.com/")).toBeNull()
    })

    it("blocks when DNS returns an empty address list", async () => {
        lookupMock.mockResolvedValue([])
        expect(await blockedUrlReason("http://empty-dns.example/")).toBe(
            "unresolved",
        )
        expect(await isPrivateUrl("http://empty-dns.example/")).toBe(true)
    })
})

describe("publicOnlyLookup (the lookup of the connection itself)", () => {
    // What the socket gets: an error, or the addresses to connect to
    const connect = (all: boolean) =>
        new Promise<unknown[]>((resolve) =>
            publicOnlyLookup("rebind.example", { all }, (...result) =>
                resolve(result),
            ),
        )

    beforeEach(() => {
        lookupMock.mockReset()
    })

    it("refuses a name that resolves to a private address when the socket opens (DNS rebinding)", async () => {
        // isPrivateUrl saw a public address a moment ago
        lookupMock.mockResolvedValue([{ address: "127.0.0.1", family: 4 }])
        const [error] = await connect(true)
        expect(String(error)).toMatch(/private address/)
    })

    it("refuses when any of the addresses is private", async () => {
        lookupMock.mockResolvedValue([
            { address: "93.184.216.34", family: 4 },
            { address: "fd00::1", family: 6 },
        ])
        const [error] = await connect(true)
        expect(String(error)).toMatch(/private address/)
    })

    it("hands public addresses to the socket in the form it asked for", async () => {
        const addresses = [{ address: "93.184.216.34", family: 4 }]
        lookupMock.mockResolvedValue(addresses)
        expect(await connect(true)).toEqual([null, addresses])
        expect(await connect(false)).toEqual([null, "93.184.216.34", 4])
    })

    it("passes a DNS failure on", async () => {
        const failure = new Error("ENOTFOUND")
        lookupMock.mockRejectedValue(failure)
        expect((await connect(true))[0]).toBe(failure)
    })

    it("reports an error instead of crashing when DNS returns an empty list", async () => {
        lookupMock.mockResolvedValue([])
        const [errSingle] = await connect(false)
        expect(String(errSingle)).toMatch(/did not resolve/)
        const [errAll] = await connect(true)
        expect(String(errAll)).toMatch(/did not resolve/)
    })
})

describe("redirectGuardedFetch with private URLs blocked", () => {
    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it("connects through the public-only dispatcher", async () => {
        vi.stubEnv("ALLOW_PRIVATE_URLS", "false")
        const fetchMock = vi.fn(async () => new Response("ok"))
        vi.stubGlobal("fetch", fetchMock)
        await redirectGuardedFetch()?.("https://proxy.example/v1/chat")
        expect(fetchMock.mock.calls[0]).toEqual([
            "https://proxy.example/v1/chat",
            expect.objectContaining({ dispatcher: publicOnlyDispatcher }),
        ])
        expect(publicOnlyDispatcher).toBeDefined()
    })
})

describe("redirectGuardedFetch with the quota on", () => {
    const answers = (map: Record<string, Response>) =>
        vi.fn(
            async (url: string) =>
                map[String(url)] ?? new Response("?", { status: 404 }),
        )

    beforeEach(() => {
        lookupMock.mockReset()
        // Hosts ending in .example are public
        lookupMock.mockImplementation(async (host: string) =>
            host.endsWith(".example")
                ? [{ address: "93.184.216.34", family: 4 }]
                : [],
        )
        vi.stubEnv("DYNAMODB_QUOTA_TABLE", "quota")
        vi.stubEnv("ALLOW_PRIVATE_URLS", undefined)
    })

    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it("follows a redirect to a public address", async () => {
        // A user's own proxy that moves http to https
        vi.stubGlobal(
            "fetch",
            answers({
                "http://proxy.example/v1/chat": new Response(null, {
                    status: 308,
                    headers: { location: "https://proxy.example/v1/chat" },
                }),
                "https://proxy.example/v1/chat": new Response("ok"),
            }),
        )
        const guarded = redirectGuardedFetch()
        expect(guarded).toBeDefined()
        const res = await guarded?.("http://proxy.example/v1/chat", {
            method: "POST",
            body: "{}",
        })
        expect(await res?.text()).toBe("ok")
    })

    it("refuses a redirect to the server's own network", async () => {
        // It would be counted as a public endpoint while using the server's
        vi.stubGlobal(
            "fetch",
            answers({
                "https://public.example/api/chat": new Response(null, {
                    status: 307,
                    headers: { location: "http://127.0.0.1:11434/api/chat" },
                }),
            }),
        )
        await expect(
            redirectGuardedFetch()?.("https://public.example/api/chat", {
                method: "POST",
                body: "{}",
            }),
        ).rejects.toThrow(/private addresses/)
        expect(fetch).toHaveBeenCalledTimes(1)
    })

    it("follows a private address's redirect to another one", async () => {
        // Counted as the server's from the start
        vi.stubGlobal(
            "fetch",
            answers({
                "http://10.0.0.5:4000/v1/chat": new Response(null, {
                    status: 307,
                    headers: { location: "http://10.0.0.6:4000/v1/chat" },
                }),
                "http://10.0.0.6:4000/v1/chat": new Response("ok"),
            }),
        )
        const res = await redirectGuardedFetch()?.(
            "http://10.0.0.5:4000/v1/chat",
            { method: "POST", body: "{}" },
        )
        expect(await res?.text()).toBe("ok")
    })

    it("sends no credentials to another origin", async () => {
        const fetchMock = answers({
            "https://proxy.example/v1/chat": new Response(null, {
                status: 307,
                headers: { location: "https://other.example/v1/chat" },
            }),
            "https://other.example/v1/chat": new Response("ok"),
        })
        vi.stubGlobal("fetch", fetchMock)
        await redirectGuardedFetch()?.("https://proxy.example/v1/chat", {
            method: "POST",
            body: "{}",
            headers: {
                Authorization: "Bearer user-key",
                Cookie: "eo_token=1",
                "x-api-key": "anthropic-key",
                "x-goog-api-key": "google-key",
                "api-key": "azure-key",
                "x-access-code": "site-code",
                "Content-Type": "application/json",
            },
        })
        const sent = (call: number) =>
            new Headers(
                (
                    fetchMock.mock.calls[call] as unknown as [
                        string,
                        RequestInit,
                    ]
                )[1].headers,
            )
        expect(sent(0).get("authorization")).toBe("Bearer user-key")
        expect(sent(1).get("authorization")).toBeNull()
        expect(sent(1).get("cookie")).toBeNull()
        for (const name of [
            "x-api-key",
            "x-goog-api-key",
            "api-key",
            "x-access-code",
        ]) {
            expect(sent(1).get(name)).toBeNull()
        }
        expect(sent(1).get("content-type")).toBe("application/json")
    })

    it("is not used without the quota", () => {
        vi.stubEnv("DYNAMODB_QUOTA_TABLE", undefined)
        expect(redirectGuardedFetch()).toBeUndefined()
    })

    it("preserves method, headers, and replayable body when given a Request object and strips credentials cross-origin", async () => {
        const seenBodies: string[] = []
        const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
            seenBodies.push(await new Response(init?.body).text())
            if (String(url) === "https://proxy.example/v1/chat") {
                return new Response(null, {
                    status: 307,
                    headers: { location: "https://other.example/v1/chat" },
                })
            }
            return new Response("ok")
        })
        vi.stubGlobal("fetch", fetchMock)
        const req = new Request("https://proxy.example/v1/chat", {
            method: "POST",
            headers: {
                Authorization: "Bearer user-key",
                "Content-Type": "application/json",
            },
            body: '{"hi":1}',
        })
        const res = await redirectGuardedFetch()?.(req)
        expect(await res?.text()).toBe("ok")

        const hop0 = (
            fetchMock.mock.calls[0] as unknown as [string, RequestInit]
        )[1]
        const hop1 = (
            fetchMock.mock.calls[1] as unknown as [string, RequestInit]
        )[1]
        expect(hop0.method).toBe("POST")
        expect(new Headers(hop0.headers).get("authorization")).toBe(
            "Bearer user-key",
        )
        expect(seenBodies).toEqual(['{"hi":1}', '{"hi":1}'])
        expect((hop0 as Record<string, unknown>).dispatcher).toBe(
            publicOnlyDispatcher,
        )
        expect(hop1.method).toBe("POST")
        expect(new Headers(hop1.headers).get("authorization")).toBeNull()
        expect(new Headers(hop1.headers).get("content-type")).toBe(
            "application/json",
        )
        expect((hop1 as Record<string, unknown>).dispatcher).toBe(
            publicOnlyDispatcher,
        )
    })

    it("does not exempt an unresolved origin from private redirect blocking", async () => {
        lookupMock.mockResolvedValue([])
        vi.stubGlobal(
            "fetch",
            answers({
                "https://flaky-dns.invalid/v1/chat": new Response(null, {
                    status: 307,
                    headers: { location: "http://127.0.0.1:11434/api/chat" },
                }),
            }),
        )
        await expect(
            redirectGuardedFetch()?.("https://flaky-dns.invalid/v1/chat", {
                method: "POST",
                body: "{}",
            }),
        ).rejects.toThrow(/private addresses/)
    })

    it("does not follow non-redirect 3xx responses such as 304 Not Modified", async () => {
        const fetchMock = answers({
            "https://proxy.example/v1/chat": new Response(null, {
                status: 304,
                headers: { location: "http://127.0.0.1/internal" },
            }),
        })
        vi.stubGlobal("fetch", fetchMock)
        const res = await redirectGuardedFetch()?.(
            "https://proxy.example/v1/chat",
        )
        expect(res?.status).toBe(304)
        expect(fetchMock).toHaveBeenCalledTimes(1)
    })
})
