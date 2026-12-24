import type { InferUITools, LanguageModelUsage, UIMessage } from "ai"
import type { chatTools } from "@/lib/chat-tools"
import type { MessageDiagram } from "@/lib/diagram-context"
import type { SelectedCell } from "@/stores/canvas-store"

/** Shapes sent with a user message (also kept in its metadata, where
 * isEdge names a connector as one; messages saved before it have none) */
export type MessageSelection = (Pick<SelectedCell, "id" | "label"> &
    Partial<Pick<SelectedCell, "isEdge">>)[]

/** Tokens and model time of an answer, over all the requests of its turn */
export interface ReplyUsage {
    inputTokens: number
    outputTokens: number
    /** Of the input, read from the provider's prompt cache */
    cacheReadTokens: number
    /** Of the output, spent thinking */
    reasoningTokens: number
    durationMs: number
    /**
     * USD at the official price; null once a request of the turn had no
     * known price. Null rather than left out: the chat merges an answer's
     * metadata, which would keep an earlier, partial cost.
     */
    costUsd?: number | null
}

export interface ChatMessageMetadata {
    /** On a user message: what it told the model about the canvas */
    diagram?: MessageDiagram
    selectedCells?: MessageSelection
    /** The page the selected shapes are on (null: the first page);
     * messages saved before it was kept have none */
    selectionPageId?: string | null
    usage?: ReplyUsage
    /** On an answer: the Langfuse trace of its latest request, which a vote
     * on it scores */
    traceId?: string
}

/**
 * The answer's usage with one more request added. A request whose provider
 * reported no usage adds no tokens, and leaves the cost unknown. The cost
 * stays known only while every request of the turn had a price.
 */
export function addReplyUsage(
    before: ReplyUsage | undefined,
    usage: LanguageModelUsage,
    durationMs: number,
    costUsd?: number,
): ReplyUsage | undefined {
    if (usage.inputTokens === undefined && usage.outputTokens === undefined)
        return before && { ...before, costUsd: null }
    // An answer saved before costs were kept has none: unknown too
    const costBefore = before ? before.costUsd : 0
    const cost =
        costUsd !== undefined && typeof costBefore === "number"
            ? costBefore + costUsd
            : null
    return {
        inputTokens: (before?.inputTokens ?? 0) + (usage.inputTokens ?? 0),
        outputTokens: (before?.outputTokens ?? 0) + (usage.outputTokens ?? 0),
        cacheReadTokens:
            (before?.cacheReadTokens ?? 0) +
            (usage.inputTokenDetails.cacheReadTokens ?? 0),
        reasoningTokens:
            (before?.reasoningTokens ?? 0) +
            (usage.outputTokenDetails.reasoningTokens ?? 0),
        durationMs: (before?.durationMs ?? 0) + durationMs,
        costUsd: cost,
    }
}

/**
 * A failed request or an answer that drew nothing, shown in the chat with
 * what to do: an assistant message with this as its only part. The server
 * ignores data parts, so it never reaches the model.
 */
export interface ChatNotice {
    text: string
    /** Show a button that opens model settings, on the provider that refused */
    openModelConfig?: boolean
    providerId?: string
    /** The server wants an access code: Settings opens on it, and the card
     * has no Report button (as with openModelConfig, the user can fix it) */
    accessCode?: boolean
    /** The user's last actions when it happened, for its report */
    actions?: string[]
    /** The user stopped the answer: a plain line with Retry, no error card */
    stopped?: boolean
}

export interface GeneratedImageData {
    image: string
    prompt: string
}

export type ChatToolName = keyof InferUITools<typeof chatTools>

export type ChatUIMessage = UIMessage<
    ChatMessageMetadata,
    { notice: ChatNotice; "generated-image": GeneratedImageData },
    InferUITools<typeof chatTools>
>

export function noticeMessage(notice: ChatNotice): ChatUIMessage {
    return {
        id: `notice-${Date.now()}`,
        role: "assistant",
        parts: [{ type: "data-notice", data: notice }],
    }
}

/** The notice a message carries, if it is one */
export function noticeOf(message: ChatUIMessage): ChatNotice | undefined {
    const part = message.parts.find((p) => p.type === "data-notice")
    return part?.data
}

export function generatedImageMessage(data: GeneratedImageData): ChatUIMessage {
    return {
        id: `drawgen-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        role: "assistant",
        parts: [{ type: "data-generated-image", data }],
    }
}

/** The generated image a message carries, if it is one */
export function generatedImageOf(
    message: ChatUIMessage,
): GeneratedImageData | undefined {
    const part = message.parts.find((p) => p.type === "data-generated-image")
    return part?.data
}
