import { DefaultChatTransport, type UIMessageChunk } from "ai"
import type { ChatUIMessage } from "@/lib/chat-message"

/** Resolves after the tasks already waiting (React's renders, clicks).
 * Unlike a timer, a message is not slowed down in a background tab. */
function nextTask(): Promise<void> {
    return new Promise((resolve) => {
        const { port1, port2 } = new MessageChannel()
        port1.onmessage = () => {
            port1.close()
            resolve()
        }
        port2.postMessage(null)
    })
}

/**
 * The chat transport, with breaks for the page while an answer is read.
 *
 * Some models send a whole drawing at once. Its thousands of chunks are then
 * read in one go, and the page does nothing else for seconds: it freezes, and
 * after 50 updates without a break React ends the answer with "Maximum update
 * depth exceeded" (error #185).
 */
export class ChatTransport extends DefaultChatTransport<ChatUIMessage> {
    protected processResponseStream(
        stream: Parameters<
            DefaultChatTransport<ChatUIMessage>["processResponseStream"]
        >[0],
    ): ReadableStream<UIMessageChunk> {
        let breakAt = performance.now() + 50
        return super.processResponseStream(stream).pipeThrough(
            new TransformStream<UIMessageChunk, UIMessageChunk>({
                async transform(chunk, controller) {
                    const start = performance.now()
                    if (start >= breakAt) {
                        await nextTask()
                        // The page redraws in a break, which takes long for a
                        // large diagram: read four times as long, so breaks
                        // take a fifth of the time at most. Two seconds hold
                        // 13 updates (one per 150 ms), far from React's 50.
                        const end = performance.now()
                        const pause = Math.max(50, (end - start) * 4)
                        breakAt = end + Math.min(pause, 2000)
                    }
                    controller.enqueue(chunk)
                },
            }),
        )
    }
}
