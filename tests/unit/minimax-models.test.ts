// @vitest-environment node

import { generateText } from "ai"
import { afterEach, describe, expect, it, vi } from "vitest"
import { getAIModel } from "@/lib/ai-providers"
import { getModelInfo } from "@/lib/model-catalog"
import { PROVIDERS } from "@/lib/providers"

describe("MiniMax M3.1 Flash", () => {
    it("is the first MiniMax suggestion, before the existing ones", () => {
        expect(PROVIDERS.minimax.models).toEqual([
            "MiniMax-M3.1-Flash",
            "MiniMax-M4",
            "MiniMax-M3",
            "MiniMax-M2.7",
            "MiniMax-M2.7-highspeed",
            "MiniMax-M2.5",
        ])
    })

    it("has catalog entries for the direct API and OpenRouter", () => {
        expect(getModelInfo("minimax", "MiniMax-M3.1-Flash")).toMatchObject({
            tools: true,
            images: true,
            context: 1000000,
        })
        expect(
            getModelInfo("openrouter", "minimax/minimax-m3.1-flash"),
        ).toMatchObject({
            tools: true,
            cost: { input: 0.075, output: 0.3 },
        })
    })
})

describe("MiniMax M4", () => {
    afterEach(() => vi.unstubAllGlobals())

    it("lists the model's drawing capabilities and output limit", () => {
        expect(getModelInfo("minimax", "MiniMax-M4")).toMatchObject({
            tools: true,
            images: true,
            reasoning: true,
            context: 1000000,
            output: 262144,
        })
    })

    for (const protocol of ["anthropic", "v1"]) {
        it.each(["low", "medium", "high", "xhigh", "max", undefined, "off"])(
            `sends the supported effort with the ${protocol} SDK: %s`,
            async (effort) => {
                vi.stubEnv("MINIMAX_REASONING_EFFORT", effort)
                const messages = protocol === "anthropic"
                const fetch = vi.fn(async () =>
                    Response.json(
                        messages
                            ? {
                                  id: "msg",
                                  type: "message",
                                  role: "assistant",
                                  model: "MiniMax-M4",
                                  content: [{ type: "text", text: "43" }],
                                  stop_reason: "end_turn",
                                  usage: { input_tokens: 1, output_tokens: 1 },
                              }
                            : {
                                  id: "chat",
                                  model: "MiniMax-M4",
                                  choices: [
                                      {
                                          index: 0,
                                          message: {
                                              role: "assistant",
                                              content: "43",
                                          },
                                          finish_reason: "stop",
                                      },
                                  ],
                              },
                    ),
                )
                vi.stubGlobal("fetch", fetch)
                const options = getAIModel({
                    provider: "minimax",
                    modelId: "MiniMax-M4",
                    apiKey: "test",
                    baseUrl: `https://example.com/${protocol}`,
                })
                await generateText({
                    ...options,
                    prompt: "17 + 26?",
                    maxRetries: 0,
                })
                const [, init] = vi.mocked(globalThis.fetch).mock.calls[0]
                const body = JSON.parse(String(init?.body))
                const expected = effort === "off" ? undefined : effort
                expect(body.output_config?.effort).toBe(
                    messages ? expected : undefined,
                )
                expect(body.reasoning_effort).toBe(
                    messages ? undefined : expected,
                )
            },
        )
    }

    it("leaves older MiniMax models on their existing settings", () => {
        vi.stubEnv("MINIMAX_REASONING_EFFORT", "high")
        expect(
            getAIModel({
                provider: "minimax",
                modelId: "MiniMax-M3.1-Flash",
                apiKey: "test",
            }).providerOptions,
        ).toBeUndefined()
    })
})
