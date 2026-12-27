import {
    APICallError,
    InvalidToolInputError,
    LoadAPIKeyError,
    NoSuchToolError,
    RetryError,
    ToolCallRepairError,
} from "ai"
import { inspect } from "util"

/**
 * What went wrong with a model call, for a hint the user can act on. The
 * provider's own message always goes along, because a guess can be wrong.
 */
type LLMErrorCode =
    | "invalid_api_key"
    | "forbidden"
    | "model_not_found"
    // Nothing at the address answers as a model API
    | "wrong_base_url"
    | "insufficient_quota"
    | "rate_limited"
    | "context_too_long"
    | "images_unsupported"
    // The model reads images, but not this one
    | "image_unreadable"
    // More picture data in one request than the model takes
    | "images_too_large"
    | "tools_unsupported"
    | "output_truncated"
    | "provider_unavailable"
    | "cannot_connect"
    | "timeout"
    // A reply that is not a model API's: a web page, broken JSON
    | "bad_response"
    // A 403 on the server's own key, e.g. a daily spend cap blocked it
    | "server_key_forbidden"
    | "unknown"

interface LLMError {
    type: "provider"
    code: LLMErrorCode
    message: string
}

// Texts that name the cause more precisely than the status code: a quota
// error can come as 403 or 429, a context or image error as a plain 400
const SPECIFIC_TEXTS: Array<[RegExp, LLMErrorCode]> = [
    [
        // Not "too many tokens": that is Bedrock's throttling message
        /context length|context window|maximum context|prompt is too long|input is too long|too many input tokens/i,
        "context_too_long",
    ],
    [
        // Bedrock, for a picture that is damaged or in a format it cannot
        // read: "image processing failed: cannot measure image dimensions:
        // The image format could not be determined"
        /image processing failed|image format could not be determined/i,
        "image_unreadable",
    ],
    [
        // Bedrock, for an OpenAI model (GPT-6 Luna) whose request holds more
        // picture data than it takes: "The model returned the following
        // errors: The provided request is not valid". It names no cause; in
        // the demo's log every request it refused had pictures.
        /The provided request is not valid/i,
        "images_too_large",
    ],
    [
        // OpenRouter: "No endpoints found that support image input"
        /image content block|image_url|does not support image|image input is not supported|support image input/i,
        "images_unsupported",
    ],
    [
        /does not support tools|tool use is not supported|tools? (?:are|is) not supported|function calling is not supported/i,
        "tools_unsupported",
    ],
    // Bedrock, when the output limit cut the tool call's JSON short
    [/toolUse\.input is invalid/i, "output_truncated"],
    // Bedrock, for a model id without the inference profile prefix (first)
    // or one it does not know, both as a plain 400
    [
        /on-demand throughput isn.t supported|model identifier is invalid/i,
        "model_not_found",
    ],
    // A wrong key that does not come as 401: Google answers 400, AWS 403
    // for a wrong access key ID (first) or secret access key
    [
        /API key not valid|API_KEY_INVALID|security token included in the request is invalid|request signature we calculated does not match/i,
        "invalid_api_key",
    ],
    [
        /insufficient[_ ]quota|insufficient balance|exceeded your current quota|credit balance is too low|余额不足/i,
        "insufficient_quota",
    ],
]

const STATUS_CODES: Record<number, LLMErrorCode> = {
    401: "invalid_api_key",
    402: "insufficient_quota",
    // Not "invalid key": a valid key can lack access to a model or region
    403: "forbidden",
    404: "model_not_found",
    408: "timeout",
    // A retired model
    410: "model_not_found",
    413: "context_too_long",
    429: "rate_limited",
}

const GENERAL_TEXTS: Array<[RegExp, LLMErrorCode]> = [
    [
        /model[_ ]not[_ ]found|model .{0,300}does not exist|unknown model|no such model/i,
        "model_not_found",
    ],
    [
        /invalid[_ ]api[_ ]key|incorrect api key|unauthorized/i,
        "invalid_api_key",
    ],
    // "too many tokens": Bedrock's throttling
    [/rate limit|too many requests|too many tokens/i, "rate_limited"],
    [
        /Cannot connect to API|ECONNREFUSED|ENOTFOUND|ECONNRESET|ETIMEDOUT|fetch failed/i,
        "cannot_connect",
    ],
    [
        // The SDK's words for a 200 it cannot read, e.g. a base URL that
        // points at a website, or at an API that answers with other JSON
        /Response stream ended without a finish reason|JSON parsing failed|Invalid JSON response|Type validation failed/i,
        "bad_response",
    ],
]

/** Secrets a provider may echo back: API keys, Bearer tokens, key=value */
function redact(text: string): string {
    return (
        text
            .replace(/\b(sk|pk|rk|ak)-[A-Za-z0-9_-]{8,}/g, "$1-[redacted]")
            .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [redacted]")
            .replace(/\bAKIA[0-9A-Z]{16}\b/g, "[redacted]")
            .replace(
                /\b(api[_-]?key|access[_-]?key|secret|token|password|signature)(["']?\s*[:=]\s*["']?)[^\s"',&}]+/gi,
                "$1$2[redacted]",
            )
            // "Incorrect API key provided: <key>": some gateways echo the
            // whole key. OpenAI masks it with asterisks, which may stay.
            .replace(
                /(API key provided:\s*)[^\s*"']+(?=[\s"']|$)/gi,
                "$1[redacted]",
            )
    )
}

/**
 * An error as text for the server log, without the secrets a provider may
 * echo back: on a user's own key that is the user's key
 */
export function logText(error: unknown): string {
    return redact(typeof error === "string" ? error : inspect(error))
}

function problemDetail(body: string): string | undefined {
    try {
        const detail = JSON.parse(body)?.detail
        return typeof detail === "string" ? detail : undefined
    } catch {
        return undefined
    }
}

/**
 * The error text for the chat stream: what went wrong with the provider as
 * JSON for the hint, or the text the model must read to fix a tool call.
 * On the server's keys the provider's own text stays in the server log:
 * it can name the server's account, role or internal hosts.
 */
export function streamErrorText(error: unknown, hideDetails = false): string {
    // The SDK passes an invalid tool call's error as a plain string. Other
    // strings come from providers (DeepSeek's SDK sends stream errors so).
    if (
        typeof error === "string" &&
        /^(Invalid input for tool|Model tried to call unavailable tool)/.test(
            error,
        )
    ) {
        return error
    }
    if (isToolCallError(error)) return (error as Error).message
    const classified = classifyLLMError(error)
    if (hideDetails) {
        console.error("[chat] Provider error:", logText(error))
        if (classified.code === "forbidden") {
            // The hint says all the user can do; there is no message to add
            classified.code = "server_key_forbidden"
            classified.message = ""
        } else {
            classified.message = "The provider returned an error."
        }
    }
    return JSON.stringify(classified)
}

/**
 * Model and tool errors the SDK sends back to the model as the tool result,
 * so it can fix its call. Their text has to stay as it is.
 */
export function isToolCallError(error: unknown): boolean {
    return (
        InvalidToolInputError.isInstance(error) ||
        NoSuchToolError.isInstance(error) ||
        ToolCallRepairError.isInstance(error)
    )
}

export function classifyLLMError(error: unknown): LLMError {
    // After the SDK's retries, the last attempt says what happened
    const e = RetryError.isInstance(error) ? error.lastError : error
    // Errors sent inside the stream can be plain objects like OpenRouter's
    // { code: 503, message }
    const plain = e as {
        message?: unknown
        code?: unknown
        statusCode?: number
    }
    const raw =
        e instanceof Error
            ? e.message
            : typeof plain?.message === "string"
              ? plain.message
              : String(e)
    const body = APICallError.isInstance(e) ? (e.responseBody ?? "") : ""
    // A problem+json body names the reason the SDK left out (NVIDIA: "Gone")
    const detail = problemDetail(body)
    const message = redact(detail ? `${raw}: ${detail}` : raw).slice(0, 500)
    const text = `${raw} ${body}`
    const status = APICallError.isInstance(e)
        ? e.statusCode
        : (plain?.statusCode ??
          (typeof plain?.code === "number" ? plain.code : undefined))

    const find = (rules: Array<[RegExp, LLMErrorCode]>) =>
        rules.find(([pattern]) => pattern.test(text))?.[1]
    // A 404 that is not in the provider's error format (no data) and names
    // no model comes from the address, most often a base URL without its
    // /v1. By the status alone it would be "model not found", which sends
    // the user to check a model ID that is right.
    const wrongAddress =
        APICallError.isInstance(e) &&
        e.statusCode === 404 &&
        e.data === undefined &&
        !/model/i.test(text)
    const code =
        (e instanceof Error && e.name === "TimeoutError" && "timeout") ||
        (LoadAPIKeyError.isInstance(e) && "invalid_api_key") ||
        find(SPECIFIC_TEXTS) ||
        (wrongAddress && "wrong_base_url") ||
        (status && STATUS_CODES[status]) ||
        (status && status >= 500 && "provider_unavailable") ||
        find(GENERAL_TEXTS) ||
        "unknown"
    return { type: "provider", code, message }
}
