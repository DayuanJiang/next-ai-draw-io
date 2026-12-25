import type { UIMessageChunk } from "ai"
import { describe, expect, it } from "vitest"
import { ChatTransport } from "@/lib/chat-transport"

const CHUNKS = 100

/** Answers with all chunks at once, as some models send a drawing */
async function burst() {
    const chunks = Array.from({ length: CHUNKS }, (_, i) => ({
        type: "text-delta",
        id: "t",
        delta: String(i),
    }))
    const body = chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("")
    const transport = new ChatTransport({
        fetch: async () => new Response(body),
    })
    return transport.sendMessages({
        chatId: "chat",
        messages: [],
        trigger: "submit-message",
        messageId: undefined,
        abortSignal: undefined,
    })
}

describe("ChatTransport", () => {
    it("lets other tasks run while a burst of chunks is read", async () => {
        const reader = (await burst()).getReader()
        const received: UIMessageChunk[] = []
        let readWhenTaskRan: number | undefined
        const { port1, port2 } = new MessageChannel()
        port1.onmessage = () => {
            readWhenTaskRan = received.length
            port1.close()
        }
        port2.postMessage(null)

        for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            received.push(value)
            // The page's work on one chunk
            const end = performance.now() + 3
            while (performance.now() < end) {}
        }

        expect(received).toHaveLength(CHUNKS)
        expect(received.at(-1)).toMatchObject({ delta: String(CHUNKS - 1) })
        expect(readWhenTaskRan).toBeLessThan(CHUNKS)
    })
})
