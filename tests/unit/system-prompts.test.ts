// @vitest-environment node
import { describe, expect, it } from "vitest"
import { getSystemPrompt } from "@/lib/system-prompts"

// The model that lost the connectors (issue #888) runs in minimal style, so
// both modes have to carry the instructions
const prompts = [false, true].map((minimalStyle) =>
    getSystemPrompt("test-model", minimalStyle),
)

describe("what the system prompt tells a model that redraws a Mermaid flowchart", () => {
    // A Mermaid flowchart attached as Markdown came out with missing and
    // overlapping connectors, and the follow-up turn added only some of
    // them (issue #888). The Edge Routing Rules spread the ports of the
    // edges a model happens to draw; they never tell it to check those
    // edges against the connections the source declares.
    it("tracks and draws every connection the source declares", () => {
        for (const prompt of prompts) {
            expect(prompt).toContain("Mermaid")
            expect(prompt).toContain("reuse each node's own ID from the source")
            expect(prompt).toContain("source, target, direction and label")
            expect(prompt).toContain("one edge per connection")
        }
    })

    it("requires the drawn edges to be reconciled with the source, parallel branches kept apart", () => {
        for (const prompt of prompts) {
            expect(prompt).toContain("Reconcile before you finish")
            expect(prompt).toContain(
                "after every append_diagram continuation or edit_diagram repair",
            )
            expect(prompt).toContain("walk the source's connections one by one")
            expect(prompt).toContain("parallel branches")
            expect(prompt).toContain("each with its own label")
            expect(prompt).toContain("different exit/entry points")
        }
    })
})
