import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// The module keeps the state of the latest request: each test loads it anew
async function load() {
    vi.resetModules()
    return import("@/lib/request-diagnostics")
}

function setVisibility(state: "visible" | "hidden") {
    Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => state,
    })
    document.dispatchEvent(new Event("visibilitychange"))
}

describe("what the record of a failed chat request says about the request", () => {
    beforeEach(() => setVisibility("visible"))
    afterEach(() => vi.unstubAllGlobals())

    it("has nothing to say before the first request", async () => {
        const { requestDiagnostics } = await load()
        expect(requestDiagnostics()).toBeUndefined()
    })

    it("says the server never answered when the request is refused", async () => {
        const { watchedFetch, requestDiagnostics } = await load()
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => {
                throw new TypeError("Failed to fetch")
            }),
        )
        await expect(watchedFetch("/api/chat")).rejects.toThrow(
            "Failed to fetch",
        )
        expect(requestDiagnostics()).toMatchObject({
            online: true,
            answerStarted: false,
            hidden: false,
        })
        expect(requestDiagnostics()?.ms).toBeGreaterThanOrEqual(0)
    })

    it("says the answer had started once the response arrived", async () => {
        const { watchedFetch, requestDiagnostics } = await load()
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response("data")),
        )
        await watchedFetch("/api/chat")
        expect(requestDiagnostics()?.answerStarted).toBe(true)
    })

    it("remembers that the page went to the background during the request", async () => {
        const { watchedFetch, requestDiagnostics } = await load()
        let fail: (error: Error) => void = () => {}
        vi.stubGlobal(
            "fetch",
            vi.fn(
                () =>
                    new Promise<Response>((_, reject) => {
                        fail = reject
                    }),
            ),
        )
        const pending = watchedFetch("/api/chat")
        setVisibility("hidden")
        setVisibility("visible")
        fail(new TypeError("Load failed"))
        await expect(pending).rejects.toThrow("Load failed")
        expect(requestDiagnostics()?.hidden).toBe(true)
    })

    it("starts again with each request", async () => {
        const { watchedFetch, requestDiagnostics } = await load()
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response("data")),
        )
        await watchedFetch("/api/chat")
        setVisibility("hidden")
        setVisibility("visible")
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => {
                throw new TypeError("Failed to fetch")
            }),
        )
        await expect(watchedFetch("/api/chat")).rejects.toThrow()
        expect(requestDiagnostics()).toMatchObject({
            answerStarted: false,
            hidden: false,
        })
    })

    it("reports that the browser is offline", async () => {
        const { watchedFetch, requestDiagnostics } = await load()
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => {
                throw new TypeError("Failed to fetch")
            }),
        )
        vi.spyOn(navigator, "onLine", "get").mockReturnValue(false)
        await expect(watchedFetch("/api/chat")).rejects.toThrow()
        expect(requestDiagnostics()?.online).toBe(false)
        vi.restoreAllMocks()
    })
})
