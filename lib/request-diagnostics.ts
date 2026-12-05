/**
 * What the browser knew when a chat request failed. It goes with the
 * error's record and tells a request that never got an answer (the device
 * was offline, the connection was dead) from an answer cut half way:
 * Safari reports both with the same words, "Load failed".
 */
export interface RequestDiagnostics {
    /** navigator.onLine at the time of the failure */
    online: boolean
    /** Protocol of the page's latest finished request to this site
     * ("h2", "h3"); the failed request itself has none */
    protocol?: string
    /** The server had started to answer: the response's headers arrived */
    answerStarted: boolean
    /** The page was in the background at some time during the request */
    hidden: boolean
    /** From the start of the request to the failure */
    ms: number
    /** The browser's estimate of the network (Chrome and its relatives
     * only): its kind ("4g", "3g") and the round trip time in ms */
    network?: string
    rtt?: number
}

// The latest chat request; the chat sends one at a time
let startedAt: number | undefined
let answerStarted = false
let hidden = false

if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") hidden = true
    })
}

/** fetch for the chat's requests: notes when one starts and when the
 * server starts to answer it */
export const watchedFetch: typeof fetch = async (input, init) => {
    startedAt = performance.now()
    answerStarted = false
    hidden = document.visibilityState === "hidden"
    const response = await fetch(input, init)
    answerStarted = true
    return response
}

/** The state of the latest chat request, for the record of its failure */
export function requestDiagnostics(): RequestDiagnostics | undefined {
    if (startedAt === undefined) return undefined
    const connection = (
        navigator as { connection?: { effectiveType?: string; rtt?: number } }
    ).connection
    return {
        online: navigator.onLine,
        protocol: latestProtocol(),
        answerStarted,
        hidden,
        ms: Math.round(performance.now() - startedAt),
        network: connection?.effectiveType,
        rtt: connection?.rtt,
    }
}

function latestProtocol(): string | undefined {
    const entries = [
        ...performance.getEntriesByType("navigation"),
        ...performance.getEntriesByType("resource"),
    ] as PerformanceResourceTiming[]
    return entries
        .filter(
            (entry) =>
                entry.nextHopProtocol && entry.name.startsWith(location.origin),
        )
        .at(-1)?.nextHopProtocol
}
