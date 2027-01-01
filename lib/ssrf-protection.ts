/**
 * SSRF (Server-Side Request Forgery) protection utilities
 */

import { lookup } from "node:dns/promises"
import { BlockList, isIP, type LookupFunction } from "node:net"
import { Agent } from "undici"

// Two lists: an IPv4 address would match the IPv4-mapped IPv6 range
const PRIVATE_IPV4 = new BlockList()
const PRIVATE_IPV6 = new BlockList()
for (const [net, bits] of [
    ["0.0.0.0", 8],
    ["10.0.0.0", 8],
    ["100.64.0.0", 10], // CGNAT, used by some cloud internal networks
    ["127.0.0.0", 8], // loopback
    ["169.254.0.0", 16], // link-local, cloud metadata services
    ["172.16.0.0", 12],
    ["192.168.0.0", 16],
] as const) {
    PRIVATE_IPV4.addSubnet(net, bits, "ipv4")
    // The same address behind NAT64, which networks without IPv4 use to
    // reach public IPv4 addresses: those stay allowed
    PRIVATE_IPV6.addSubnet(`64:ff9b::${net}`, 96 + bits, "ipv6")
}
for (const [net, bits] of [
    ["::", 96], // unspecified, loopback and old IPv4-compatible addresses
    ["::ffff:0:0", 96], // IPv4-mapped
    ["64:ff9b:1::", 48], // NAT64 inside a private network
    ["2001::", 32], // Teredo, holds an IPv4 address
    ["2002::", 16], // 6to4, holds an IPv4 address
    ["fc00::", 7], // unique-local
    ["fe80::", 10], // link-local
    ["fec0::", 10], // site-local, the old unique-local
] as const) {
    PRIVATE_IPV6.addSubnet(net, bits, "ipv6")
}

/**
 * Check if an IP address (IPv4 or IPv6) belongs to a private/internal range.
 * Works for both user-supplied literal IPs and DNS-resolved addresses.
 */
function isPrivateIp(ip: string): boolean {
    const addr = ip.replace(/^\[|\]$/g, "").split("%")[0]
    return isIP(addr) === 6
        ? PRIVATE_IPV6.check(addr, "ipv6")
        : isIP(addr) === 4 && PRIVATE_IPV4.check(addr, "ipv4")
}

/**
 * String-only check against well-known private hostnames and literal IPs.
 * Fast path that avoids a DNS lookup for obvious cases.
 */
function isPrivateHostname(hostname: string): boolean {
    const host = hostname
        .toLowerCase()
        .replace(/^\[|\]$/g, "")
        .replace(/\.$/, "")

    if (
        host === "localhost" ||
        host === "127.0.0.1" ||
        host === "::1" ||
        host === "::"
    ) {
        return true
    }

    if (host === "169.254.169.254" || host === "metadata.google.internal") {
        return true
    }

    if (
        host.endsWith(".local") ||
        host.endsWith(".internal") ||
        host.endsWith(".localhost")
    ) {
        return true
    }

    // Literal IP supplied directly in the URL
    return isPrivateIp(host)
}

/**
 * Why a URL must not be fetched, or null for a public address. "private": it
 * points to a private/internal network (localhost, private IPs, link-local,
 * AWS metadata service). "unresolved": its host name has no DNS answer,
 * which is blocked as well; told apart so that a mistyped address is not
 * reported to the user as a private one.
 *
 * Resolves the hostname via DNS and validates every returned address, so
 * public-looking names that map to internal IPs (e.g. "127-0-0-1.sslip.io")
 * are caught even though they pass the string-only check.
 */
export async function blockedUrlReason(
    urlString: string,
): Promise<"private" | "unresolved" | null> {
    let hostname: string
    try {
        hostname = new URL(urlString).hostname
    } catch {
        return "private" // Invalid URL - block it
    }

    // Fast path: obvious string matches and literal IPs.
    if (isPrivateHostname(hostname)) return "private"

    // Resolve DNS and reject if any address is private (or none returned).
    const stripped = hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "")
    try {
        const addresses = await lookup(stripped, { all: true })
        if (addresses.length === 0) return "unresolved"
        return addresses.some(({ address }) => isPrivateIp(address))
            ? "private"
            : null
    } catch {
        return "unresolved" // DNS failure - block it
    }
}

/** Whether a URL must not be fetched (see blockedUrlReason) */
export async function isPrivateUrl(urlString: string): Promise<boolean> {
    return (await blockedUrlReason(urlString)) !== null
}

/** The DNS lookup of a socket that may only connect to public addresses */
export const publicOnlyLookup: LookupFunction = (
    hostname,
    options,
    callback,
) => {
    lookup(hostname, { ...options, all: true }).then(
        (addresses) => {
            if (addresses.length === 0) {
                callback(new Error(`${hostname} did not resolve`), [])
            } else if (addresses.some(({ address }) => isPrivateIp(address))) {
                callback(
                    new Error(`${hostname} resolves to a private address`),
                    [],
                )
            } else if (options.all) {
                callback(null, addresses)
            } else {
                callback(null, addresses[0].address, addresses[0].family)
            }
        },
        (error) => callback(error, []),
    )
}

/**
 * A fetch `dispatcher` whose connections go to public addresses only.
 * isPrivateUrl resolves a host name for its check and fetch resolves it
 * again to connect, so a DNS server could answer the check with a public
 * address and the connection with a private one (DNS rebinding). This checks
 * the addresses the socket is about to use. Undefined when Node sends fetch
 * through the environment's proxy (NODE_USE_ENV_PROXY, which the desktop app
 * sets): the proxy resolves the names, and a dispatcher of ours would go
 * around it.
 */
export const publicOnlyDispatcher =
    process.env.NODE_USE_ENV_PROXY === "1"
        ? undefined
        : new Agent({ connect: { lookup: publicOnlyLookup } })

/**
 * Whether private URLs are allowed (defaults to true)
 * Set ALLOW_PRIVATE_URLS=false to block private URLs
 * Read per call so admin-panel changes apply without restart
 */
export function allowPrivateUrls(): boolean {
    return process.env.ALLOW_PRIVATE_URLS !== "false"
}

/** A redirect the guard below refused; its text is safe to show */
export class RedirectRefusedError extends Error {
    constructor(message = "Redirects are not allowed for custom base URLs") {
        super(message)
        this.name = "RedirectRefusedError"
    }
}

const MAX_REDIRECTS = 5
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

// Dropped when a redirect goes to another origin: those fetch drops, the
// key headers of providers that do not use Authorization (Anthropic,
// Google, Azure) and this site's access code (EdgeOne's function checks it)
const CREDENTIAL_HEADERS = [
    "authorization",
    "proxy-authorization",
    "cookie",
    "x-api-key",
    "x-goog-api-key",
    "api-key",
    "x-access-code",
]

/**
 * A fetch for requests to a base URL the client chose. With private URLs
 * blocked, a public URL could still redirect the request to an internal
 * host, so redirects are refused, and its name could resolve to one when
 * the socket opens, so the connection is checked as well. With private URLs
 * allowed but the quota on (DYNAMODB_QUOTA_TABLE), a request to a private
 * address counts as the server's: a public URL's redirects are followed only
 * to public addresses, or it could reach the server's own network uncounted.
 * Undefined otherwise.
 */
export function redirectGuardedFetch(): typeof fetch | undefined {
    const blockAll = !allowPrivateUrls()
    if (!blockAll && !process.env.DYNAMODB_QUOTA_TABLE) return undefined
    return async (input, init) => {
        let url = input instanceof Request ? input.url : String(input)
        let next: RequestInit | undefined =
            input instanceof Request
                ? {
                      ...init,
                      method: init?.method ?? input.method,
                      headers: init?.headers ?? new Headers(input.headers),
                      body:
                          init?.body !== undefined
                              ? init.body
                              : input.body
                                ? await input.arrayBuffer()
                                : undefined,
                      signal:
                          init?.signal !== undefined
                              ? init.signal
                              : input.signal,
                  }
                : init
        // A request to a private address already counts as the server's; only
        // an explicitly private origin (not an unresolved name) gets that
        // exemption, and public origins bind socket DNS from hop 0.
        const startsPrivate =
            !blockAll && (await blockedUrlReason(url)) === "private"
        const dispatcher =
            blockAll || !startsPrivate ? publicOnlyDispatcher : undefined
        for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
            const response = await fetch(url, {
                ...next,
                redirect: "manual",
                dispatcher,
            } as RequestInit)
            const location = response.headers.get("location")
            if (!REDIRECT_STATUSES.has(response.status) || !location) {
                return response
            }
            response.body?.cancel().catch(() => {})
            if (blockAll) throw new RedirectRefusedError()
            const from = new URL(url)
            url = new URL(location, url).toString()
            if (!startsPrivate && (await isPrivateUrl(url))) {
                throw new RedirectRefusedError(
                    "Redirects to private addresses are not allowed",
                )
            }
            // The rest as fetch itself does it. Another origin gets no
            // credentials (the user's key, EdgeOne's cookies)
            const headers = new Headers(next?.headers)
            if (new URL(url).origin !== from.origin) {
                for (const name of CREDENTIAL_HEADERS) headers.delete(name)
            }
            next = { ...next, headers }
            // 303, and 301 or 302 after a POST, go on as a GET without the
            // body
            const method = (next.method ?? "GET").toUpperCase()
            if (
                response.status === 303 ||
                ((response.status === 301 || response.status === 302) &&
                    method === "POST")
            ) {
                for (const name of [
                    "content-type",
                    "content-length",
                    "content-encoding",
                    "content-language",
                    "content-location",
                ]) {
                    headers.delete(name)
                }
                next = { ...next, method: "GET", body: undefined }
            }
        }
        throw new RedirectRefusedError("Too many redirects")
    }
}
