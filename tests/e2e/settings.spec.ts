import type { Page } from "@playwright/test"
import {
    expect,
    openApp,
    openSettingsTab,
    sendMessage,
    test,
} from "./lib/fixtures"
import { sse } from "./lib/helpers"

test.describe("Settings", () => {
    test.beforeEach(async ({ page }) => {
        await openApp(page)
    })

    test("language selection is available", async ({ page }) => {
        await openSettingsTab(page, "general")

        const dialog = page.locator('[role="dialog"]')
        await expect(dialog.locator("#language-select")).toHaveText(/English/)
    })

    test("the language select says why it is greyed while an answer runs", async ({
        page,
    }) => {
        // The chat request stays open until released
        let release!: () => void
        const released = new Promise<void>((r) => {
            release = r
        })
        await page.route("**/api/chat", async (route) => {
            await released
            await route.fulfill({
                status: 200,
                contentType: "text/event-stream",
                body: 'data: {"type":"start"}\n\ndata: {"type":"finish"}\n\ndata: [DONE]\n\n',
            })
        })
        await sendMessage(page, "Draw a box")
        await openSettingsTab(page, "general")

        const dialog = page.locator('[role="dialog"]')
        const select = dialog.locator("#language-select")
        const usual = dialog.getByText("Choose your interface language.")
        await expect(select).toBeDisabled()
        await expect(
            dialog.getByText("Available when the answer is finished"),
        ).toBeVisible()
        await expect(usual).toHaveCount(0)
        release()
        await expect(select).toBeEnabled({ timeout: 15000 })
        await expect(usual).toBeVisible()
    })

    test("an access code with Chinese or full-width characters is refused as invalid, not as a network error", async ({
        page,
    }) => {
        await page.route("**/api/config", (route) =>
            route.fulfill({ json: { accessCodeRequired: true } }),
        )
        const sent: string[] = []
        await page.route("**/api/verify-access-code", (route) => {
            const code = route.request().headers()["x-access-code"]
            sent.push(code)
            return code === "wrong-code"
                ? route.fulfill({
                      status: 401,
                      json: {
                          valid: false,
                          message: "Invalid or missing access code",
                      },
                  })
                : route.fulfill({ json: { valid: true } })
        })
        await openSettingsTab(page, "general")

        const dialog = page.locator('[role="dialog"]')
        const field = dialog.locator("#access-code")
        // Not the chat's text, which sends the user to Settings
        const invalid = dialog.getByText(
            "That access code is not valid. Check it and try again.",
            { exact: true },
        )
        // Pasted along with its label: a request header cannot carry it
        await field.fill("访问码：abc123")
        await field.press("Enter")
        await expect(invalid).toBeVisible()
        await expect(dialog.getByText(/Network error/)).toHaveCount(0)
        // A code of plain characters goes to the server as before
        await field.fill("abc123")
        await field.press("Enter")
        await expect(page.getByText("Access code saved")).toBeVisible()
        await expect(invalid).toHaveCount(0)
        await field.fill("ａｂｃ１２３")
        await field.press("Enter")
        await expect(invalid).toBeVisible()
        expect(sent).toEqual(["abc123"])
        // A code the server refuses gets the same words
        await field.fill("abc123")
        await field.press("Enter")
        await expect(invalid).toHaveCount(0)
        await field.fill("wrong-code")
        await field.press("Enter")
        await expect(invalid).toBeVisible()
    })

    test("max output tokens is editable and persists", async ({ page }) => {
        await openSettingsTab(page, "drawing")

        const input = page.locator("#max-output-tokens")
        await expect(input).toBeVisible()

        await input.fill("48000")
        await expect
            .poll(() =>
                page.evaluate(() =>
                    localStorage.getItem("next-ai-draw-io-max-output-tokens"),
                ),
            )
            .toBe("48000")

        // Non-digits are dropped so the header always carries a plain number
        await input.fill("12k000")
        await expect(input).toHaveValue("12000")
    })

    test("the output token limit says when a value will not apply", async ({
        page,
    }) => {
        // A server that caps its own models at 4000 tokens
        await page.route("**/api/config", (route) =>
            route.fulfill({
                json: {
                    accessCodeRequired: false,
                    maxOutputTokens: { server: 4000, max: 200000 },
                },
            }),
        )
        await openSettingsTab(page, "drawing")

        const dialog = page.locator('[role="dialog"]')
        const input = dialog.locator("#max-output-tokens")
        const capped = dialog.getByText(
            "Models from this server get at most 4000. A higher value applies only to models on your own API key.",
        )
        const ignored = dialog.getByText(
            "Enter a number from 1 to 200000. Any other value is ignored and the default applies.",
        )
        // Empty: the server's value is the default
        await expect(input).toHaveAttribute("placeholder", "4000")
        await expect(capped).toHaveCount(0)
        await input.fill("64000")
        await expect(capped).toBeVisible()
        for (const value of ["999999999", "0"]) {
            await input.fill(value)
            await expect(ignored).toBeVisible()
            await expect(capped).toHaveCount(0)
        }
        await input.fill("3000")
        await expect(ignored).toHaveCount(0)
        await expect(capped).toHaveCount(0)
    })

    test("theme can be light, dark or follow the system", async ({ page }) => {
        await openSettingsTab(page, "general")

        const dialog = page.locator('[role="dialog"]')
        for (const name of ["Light", "Dark", "System"]) {
            await expect(dialog.getByRole("radio", { name })).toBeVisible()
        }
        await dialog.getByRole("radio", { name: "Dark" }).click()
        await expect(page.locator("html")).toHaveClass(/dark/)
    })

    test.describe("feedback", () => {
        /** Answers for the server's report route; returns what was posted */
        async function reportRoute(page: Page, enabled: boolean) {
            const sent: any[] = []
            await page.route("**/api/log-client-error", (route) => {
                if (route.request().method() === "GET") {
                    return route.fulfill({ json: { enabled } })
                }
                sent.push(route.request().postDataJSON())
                return route.fulfill({ json: { success: true, logged: true } })
            })
            // The page asks once per load whether reports are kept
            await openApp(page)
            return sent
        }

        /** Every chat request gets a short answer; the nth one's trace is
         * "trace-n" */
        async function answerChats(page: Page) {
            let n = 0
            await page.route("**/api/chat", (route) => {
                n++
                return route.fulfill({
                    status: 200,
                    contentType: "text/event-stream",
                    body: sse([
                        {
                            type: "start",
                            messageMetadata: { traceId: `trace-${n}` },
                        },
                        { type: "text-start", id: `t${n}` },
                        {
                            type: "text-delta",
                            id: `t${n}`,
                            delta: `Answer ${n}`,
                        },
                        { type: "text-end", id: `t${n}` },
                        { type: "finish" },
                    ]),
                })
            })
        }

        test("is sent with its type, contact and the chat on screen", async ({
            page,
        }) => {
            await answerChats(page)
            const sent = await reportRoute(page, true)
            await sendMessage(page, "Draw a box")
            await expect(page.getByText("Answer 1")).toBeVisible()
            await openSettingsTab(page, "feedback")

            const dialog = page.locator('[role="dialog"]')
            const send = dialog.getByTestId("feedback-send")
            await expect(send).toBeDisabled()
            // The chat on screen is the one it is about, until another is
            // chosen
            await expect(dialog.locator("#feedback-chat")).toHaveText(
                "Current: Draw a box",
            )
            await dialog.getByRole("radio", { name: "Idea" }).click()
            await dialog
                .locator("#feedback-text")
                .fill("Transparent PNG export, please")
            await dialog.locator("#feedback-contact").fill("me@example.com")
            await send.click()

            await expect(
                dialog.getByText("Thanks, we got your feedback."),
            ).toBeVisible()
            expect(sent).toHaveLength(1)
            expect(sent[0]).toMatchObject({
                kind: "feedback",
                code: "idea",
                note: "Transparent PNG export, please",
                contact: "me@example.com",
                chat: {
                    title: "Draw a box",
                    messages: [
                        { role: "user", text: "Draw a box" },
                        {
                            role: "assistant",
                            text: "Answer 1",
                            traceId: "trace-1",
                        },
                    ],
                },
            })
            expect(sent[0].sessionId).toBeUndefined()
            await dialog.getByRole("button", { name: "Send another" }).click()
            await expect(dialog.locator("#feedback-text")).toHaveValue("")
        })

        test("can be about another saved chat or none, and keeps its draft over a look at another tab", async ({
            page,
        }) => {
            await answerChats(page)
            const sent = await reportRoute(page, true)
            await sendMessage(page, "Alpha chat")
            await expect(page.getByText("Answer 1")).toBeVisible()
            await page.locator('[data-testid="new-chat-button"]').click()
            await sendMessage(page, "Beta chat")
            await expect(page.getByText("Answer 2")).toBeVisible()
            await openSettingsTab(page, "feedback")

            const dialog = page.locator('[role="dialog"]')
            const chat = dialog.locator("#feedback-chat")
            await dialog.locator("#feedback-text").fill("The arrows overlap")
            await chat.click()
            await page.getByRole("option", { name: /Alpha chat/ }).click()
            await dialog.getByTestId("settings-tab-about").click()
            await dialog.getByTestId("settings-tab-feedback").click()
            await expect(dialog.locator("#feedback-text")).toHaveValue(
                "The arrows overlap",
            )
            await expect(chat).toContainText("Alpha chat")
            await dialog.getByTestId("feedback-send").click()
            await expect(dialog.getByTestId("feedback-sent")).toBeVisible()
            expect(sent[0]).toMatchObject({
                kind: "feedback",
                code: "problem",
                note: "The arrows overlap",
                // The chat as it was saved, not the one on screen
                chat: {
                    title: "Alpha chat",
                    messages: [
                        { role: "user", text: "Alpha chat" },
                        { role: "assistant", text: "Answer 1" },
                    ],
                },
            })

            // No chat at all
            await dialog.getByRole("button", { name: "Send another" }).click()
            await dialog.locator("#feedback-text").fill("Just an idea")
            await chat.click()
            await page.getByRole("option", { name: "None" }).click()
            await dialog.getByTestId("feedback-send").click()
            await expect(dialog.getByTestId("feedback-sent")).toBeVisible()
            expect(sent[1].note).toBe("Just an idea")
            expect(sent[1].chat).toBeUndefined()
        })

        test("opens a GitHub issue on a server that keeps no reports", async ({
            page,
        }) => {
            const sent = await reportRoute(page, false)
            await page.evaluate(() => {
                window.open = (url) => {
                    document.title = String(url)
                    return null
                }
            })
            await openSettingsTab(page, "feedback")

            const dialog = page.locator('[role="dialog"]')
            await expect(
                dialog.getByText("This server does not collect feedback."),
            ).toBeVisible()
            await expect(dialog.locator("#feedback-contact")).toHaveCount(0)
            await expect(dialog.locator("#feedback-chat")).toHaveCount(0)
            await dialog.locator("#feedback-text").fill("The arrows overlap")
            await dialog.getByTestId("feedback-github").click()

            const url = new URL(await page.title())
            expect(url.href).toContain(
                "github.com/DayuanJiang/next-ai-draw-io/issues/new",
            )
            expect(url.searchParams.get("body")).toContain("The arrows overlap")
            expect(sent).toHaveLength(0)
        })
    })
})
