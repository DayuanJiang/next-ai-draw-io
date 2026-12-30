// @vitest-environment node
import { MockLanguageModelV3 } from "ai/test"
import { afterEach, describe, expect, it, vi } from "vitest"
import { POST as validateDiagram } from "@/app/api/validate-diagram/route"
import en from "@/lib/i18n/dictionaries/en.json"
import ja from "@/lib/i18n/dictionaries/ja.json"
import zh from "@/lib/i18n/dictionaries/zh.json"
import zhHant from "@/lib/i18n/dictionaries/zh-Hant.json"

const RESULT = {
    valid: false,
    issues: [
        {
            type: "overlap",
            severity: "critical",
            description: "Box A covers box B",
        },
    ],
    suggestions: ["Move box B to the right"],
}

// A vision model that answers with the result as JSON text; told to wait,
// it answers only once its call is aborted; missing, the server has none
const model = vi.hoisted(() => ({
    waitForAbort: false,
    missing: false,
    exhaustThinking: false,
    lastOptions: null as Record<string, any> | null,
}))
vi.mock("@/lib/ai-providers", () => ({
    getValidationModel: () => {
        if (model.missing) throw new Error("No validation model configured.")
        return new MockLanguageModelV3({
            doGenerate: (async (options: Record<string, any>) => {
                model.lastOptions = options
                if (model.waitForAbort) {
                    const signal = options.abortSignal as
                        | AbortSignal
                        | undefined
                    await new Promise((_, reject) => {
                        if (signal?.aborted) reject(signal.reason)
                        signal?.addEventListener("abort", () =>
                            reject(signal.reason),
                        )
                    })
                }
                if (model.exhaustThinking) {
                    return {
                        content: [],
                        finishReason: { unified: "length", raw: "max_tokens" },
                        usage: {
                            inputTokens: { total: 500 },
                            outputTokens: { total: 4096 },
                        },
                        warnings: [],
                    }
                }
                return {
                    content: [{ type: "text", text: JSON.stringify(RESULT) }],
                    finishReason: { unified: "stop", raw: "stop" },
                    usage: {
                        inputTokens: { total: 1 },
                        outputTokens: { total: 1 },
                    },
                    warnings: [],
                }
            }) as any,
        })
    },
}))

// The quota, off unless a test turns it on
const quota = vi.hoisted(() => ({
    enabled: false,
    allowed: true,
    checks: [] as Array<{ limits: any; increment?: number }>,
    recorded: [] as number[],
}))
vi.mock("@/lib/dynamo-quota-manager", () => ({
    isQuotaEnabled: () => quota.enabled,
    checkAndIncrementRequest: async (
        _ip: string,
        limits: unknown,
        increment?: number,
    ) => {
        quota.checks.push({ limits, increment })
        return quota.allowed
            ? { allowed: true }
            : {
                  allowed: false,
                  type: "token",
                  error: "Daily token limit exceeded",
                  used: 10,
                  limit: 10,
              }
    },
    recordTokenUsage: async (_ip: string, tokens: number) => {
        quota.recorded.push(tokens)
    },
}))

const post = (signal?: AbortSignal) =>
    new Request("http://localhost/api/validate-diagram", {
        method: "POST",
        signal,
        headers: {
            "Content-Type": "application/json",
            "x-forwarded-for": "203.0.113.7",
        },
        body: JSON.stringify({ imageData: "data:image/png;base64,AAAA" }),
    })

afterEach(() => {
    model.waitForAbort = false
    model.missing = false
    model.exhaustThinking = false
    model.lastOptions = null
    quota.enabled = false
    quota.allowed = true
    quota.checks = []
    quota.recorded = []
    vi.restoreAllMocks()
})

describe("the quota", () => {
    it("refuses a check once the daily tokens are used up", async () => {
        quota.enabled = true
        quota.allowed = false
        const res = await validateDiagram(post())
        expect(res.status).toBe(429)
    })

    it("applies the token limits only, and records the tokens", async () => {
        // The request limit is for chats: the day's last chat must still
        // get its check, and the check does not count as a chat
        quota.enabled = true
        const res = await validateDiagram(post())
        expect(await res.json()).toEqual(RESULT)
        expect(quota.checks).toHaveLength(1)
        expect(quota.checks[0].increment).toBe(0)
        expect(quota.checks[0].limits.requests).toBe(0)
        expect(quota.recorded).toEqual([2])
    })
})

describe("POST /api/validate-diagram", () => {
    it("answers the model's result as JSON", async () => {
        const res = await validateDiagram(post())
        expect(res.headers.get("content-type")).toContain("application/json")
        expect(await res.json()).toEqual(RESULT)
        expect(model.lastOptions?.maxOutputTokens).toBeGreaterThanOrEqual(4096)
    })

    it("logs finishReason and usage and records quota tokens when thinking exhausts maxOutputTokens", async () => {
        quota.enabled = true
        model.exhaustThinking = true
        const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})

        const res = await validateDiagram(post())
        expect(res.status).toBe(503)
        expect(await res.json()).toMatchObject({ code: "checkFailed" })
        expect(quota.recorded).toEqual([4596])
        expect(errSpy).toHaveBeenCalled()
        const logged = JSON.stringify(errSpy.mock.calls)
        expect(logged).toContain("length")
        expect(logged).toContain("4596")
    })

    it("ends its model call when the request is aborted", async () => {
        // The user pressed Stop: the browser aborts the request, and the
        // model call must not run on (and be paid for)
        model.waitForAbort = true
        const stop = new AbortController()
        const pending = validateDiagram(post(stop.signal))
        stop.abort()
        expect((await pending).status).toBe(503)
    })
})

// The chat shows the result on the diagram's card: "valid" must mean that
// a model looked at the screenshot
describe("a check that did not run", () => {
    const notChecked = async (res: Response) => {
        expect(res.status).toBe(503)
        const body = await res.json()
        expect(body.valid).toBeUndefined()
        // The card shows its own text for the code, in every language
        for (const dict of [en, zh, ja, zhHant]) {
            expect(
                (dict.validation as Record<string, string>)[body.code],
            ).toBeTruthy()
        }
        return body.error as string
    }

    it("is an error when the check is turned off", async () => {
        vi.stubEnv("ENABLE_VLM_VALIDATION", "false")
        expect(await notChecked(await validateDiagram(post()))).toMatch(
            /turned off/,
        )
    })

    it("is an error when the server has no model for it", async () => {
        model.missing = true
        expect(await notChecked(await validateDiagram(post()))).toMatch(
            /no model/,
        )
    })

    it("is an error when the model call fails", async () => {
        // An aborted call fails like one the provider refused
        model.waitForAbort = true
        const stop = new AbortController()
        const pending = validateDiagram(post(stop.signal))
        stop.abort()
        expect(await notChecked(await pending)).toMatch(/could not check/)
    })
})
