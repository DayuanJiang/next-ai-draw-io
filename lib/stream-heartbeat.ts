const PING = new TextEncoder().encode(": keep-alive\n\n")

/**
 * The response with an SSE comment written whenever it has sent nothing for
 * `quietMs`. Some providers send a tool call's input only once it is
 * complete, so a big diagram can leave the stream silent for minutes, and
 * proxies close a response that sends nothing for a while (Cloudflare after
 * 125 s, a load balancer after its idle timeout). The SDK's parser skips
 * comment lines.
 */
export function withHeartbeat(response: Response, quietMs = 20_000): Response {
    if (!response.body) return response
    let timer: ReturnType<typeof setInterval> | undefined
    let lastSent = Date.now()
    // Pings go only between events, never inside one split across chunks
    let trailingNewlines = 2
    let atEventEnd = true
    const reader = response.body.getReader()
    const body = new ReadableStream<Uint8Array>({
        start(controller) {
            timer = setInterval(() => {
                if (!atEventEnd || Date.now() - lastSent < quietMs) return
                lastSent = Date.now()
                try {
                    controller.enqueue(PING)
                } catch {
                    // The client went: the stream is cancelled
                    clearInterval(timer)
                }
            }, quietMs / 4)
        },
        async pull(controller) {
            try {
                const { done, value } = await reader.read()
                if (done) {
                    clearInterval(timer)
                    controller.close()
                    return
                }
                lastSent = Date.now()
                if (value.length > 0) {
                    let count = 0
                    for (
                        let i = value.length - 1;
                        i >= 0 && value[i] === 10 && count < 2;
                        i--
                    ) {
                        count++
                    }
                    trailingNewlines =
                        count === value.length
                            ? Math.min(2, trailingNewlines + count)
                            : count
                }
                atEventEnd = trailingNewlines >= 2
                controller.enqueue(value)
            } catch (err) {
                clearInterval(timer)
                controller.error(err)
            }
        },
        cancel(reason) {
            clearInterval(timer)
            return reader.cancel(reason)
        },
    })
    return new Response(body, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
    })
}
