/**
 * API endpoint for VLM-based diagram validation.
 * Accepts a PNG image and answers with the validation result as JSON.
 */

import { generateText, NoObjectGeneratedError, Output } from "ai"
import { checkAccessCode, rejectCrossSite } from "@/lib/access-code"
import { getValidationModel } from "@/lib/ai-providers"
import {
    checkAndIncrementRequest,
    isQuotaEnabled,
    recordTokenUsage,
} from "@/lib/dynamo-quota-manager"
import { getTelemetryConfig } from "@/lib/langfuse"
import { getUserIdFromRequest } from "@/lib/user-id"
import { VALIDATION_SYSTEM_PROMPT } from "@/lib/validation-prompts"
import { ValidationResultSchema } from "@/lib/validation-schema"

export const maxDuration = 30

// Data URL length cap (~3.75 MB of PNG), well above a normal diagram capture
const MAX_IMAGE_DATA_LENGTH = 5 * 1024 * 1024

// Leave headroom above the small JSON reply so thinking/reasoning models do
// not exhaust the cap before emitting structured output (unused cap is free).
const VALIDATION_MAX_OUTPUT_TOKENS = 4096

interface ValidateDiagramRequest {
    imageData: string // Base64 PNG data URL
    sessionId?: string
}

// A check that did not run is an error, never "valid": the chat shows the
// result on the diagram's card, and "valid" there must mean a model looked
// at the screenshot. The diagram is drawn before the check, so the user
// loses nothing. The card shows its own text for the code, in the page's
// language (dict.validation); `error` is for other callers and the logs.
const notChecked = (code: string, error: string) =>
    Response.json({ error, code }, { status: 503 })

export async function POST(req: Request): Promise<Response> {
    const crossSite = rejectCrossSite(req)
    if (crossSite) return crossSite
    // Uses the server's model credentials, so require the access code
    const accessError = checkAccessCode(req)
    if (accessError) return accessError

    try {
        // Check if VLM validation is enabled (default: true)
        const enableValidation = process.env.ENABLE_VLM_VALIDATION !== "false"
        if (!enableValidation) {
            return notChecked(
                "checksDisabled",
                "Screenshot checks are turned off on this server.",
            )
        }

        const body: ValidateDiagramRequest = await req.json()
        const { imageData, sessionId } = body

        if (!imageData) {
            return Response.json(
                { error: "Missing imageData" },
                { status: 400 },
            )
        }

        // Validate image data format
        if (!imageData.startsWith("data:image/")) {
            return Response.json(
                { error: "Invalid image data format" },
                { status: 400 },
            )
        }

        if (imageData.length > MAX_IMAGE_DATA_LENGTH) {
            return Response.json(
                { error: "Image data too large" },
                { status: 413 },
            )
        }

        // It runs the server's vision model: with the quota on, the daily
        // and per-minute token limits apply, and its tokens are counted. Not
        // the request limit, which is for chats: the day's last chat still
        // gets its check, and a check does not count as a chat.
        const userId = getUserIdFromRequest(req)
        const countsQuota = isQuotaEnabled() && userId !== "anonymous"
        if (countsQuota) {
            const quotaCheck = await checkAndIncrementRequest(
                userId,
                {
                    requests: 0,
                    tokens: Number(process.env.DAILY_TOKEN_LIMIT) || 200000,
                    tpm: Number(process.env.TPM_LIMIT) || 20000,
                },
                0,
            )
            if (!quotaCheck.allowed) {
                return Response.json(
                    {
                        error: quotaCheck.error,
                        type: quotaCheck.type,
                        used: quotaCheck.used,
                        limit: quotaCheck.limit,
                    },
                    { status: 429 },
                )
            }
        }

        // Get the validation model
        let model
        try {
            model = getValidationModel()
        } catch (error) {
            console.warn(
                "[validate-diagram] Validation model not available:",
                error,
            )
            return notChecked(
                "noCheckModel",
                "This server has no model for screenshot checks (VALIDATION_MODEL or AI_MODEL).",
            )
        }

        // Parse timeout with validation (minimum 1000ms, default 10000ms)
        const timeout =
            Math.max(
                1000,
                parseInt(process.env.VALIDATION_TIMEOUT || "10000", 10),
            ) || 10000

        const result = await generateText({
            model,
            output: Output.object({ schema: ValidationResultSchema }),
            system: VALIDATION_SYSTEM_PROMPT,
            messages: [
                {
                    role: "user",
                    content: [
                        {
                            type: "image",
                            image: imageData,
                        },
                        {
                            type: "text",
                            text: "Please analyze this diagram for visual quality issues.",
                        },
                    ],
                },
            ],
            maxOutputTokens: VALIDATION_MAX_OUTPUT_TOKENS,
            // Ends with the request: the user pressed Stop, or left
            abortSignal: req.signal,
            timeout,
            // Its usage and cost show in Langfuse next to the chat's
            experimental_telemetry: getTelemetryConfig({
                functionId: "validate-diagram",
                sessionId,
                userId,
            }),
        })
        if (countsQuota) {
            await recordTokenUsage(userId, result.totalUsage.totalTokens ?? 0)
        }
        let output
        try {
            output = result.output
        } catch (outputError) {
            console.error("[validate-diagram] Failed to parse output:", {
                sessionId,
                finishReason: result.finishReason,
                usage: result.totalUsage,
                error:
                    outputError instanceof Error
                        ? outputError.message
                        : String(outputError),
            })
            return notChecked(
                "checkFailed",
                "The model could not check the screenshot.",
            )
        }
        if (sessionId) {
            console.log(
                `[validate-diagram] Session ${sessionId}: valid=${output.valid}, issues=${output.issues.length}`,
            )
        }
        return Response.json(output)
    } catch (error) {
        // Log with session context if available
        const errorMessage =
            error instanceof Error ? error.message : String(error)
        if (NoObjectGeneratedError.isInstance(error)) {
            console.error("[validate-diagram] Error:", {
                error: errorMessage,
                finishReason: error.finishReason,
                usage: error.usage,
            })
        } else {
            console.error("[validate-diagram] Error:", errorMessage)
        }

        // The model's own words stay in the log: on the server's key they
        // can name its account
        return notChecked(
            "checkFailed",
            "The model could not check the screenshot.",
        )
    }
}
