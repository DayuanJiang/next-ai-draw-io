import { describe, expect, it } from "vitest"
import { getSystemPrompt } from "@/lib/system-prompts"
import { DRAWING_GUIDE } from "@/packages/mcp-server/src/drawing-guide"
import { SWIMLANE_EXAMPLE } from "@/packages/mcp-server/src/xml-examples"

const CONNECTION_POINT_KEYS = ["exitX=", "exitY=", "entryX=", "entryY="]

function expectConnectionPoints(cell: string | undefined) {
    expect(cell).toBeDefined()
    for (const key of CONNECTION_POINT_KEYS) {
        expect(cell).toContain(key)
    }
}

describe("connector examples", () => {
    it("sets exit and entry points in the system prompt's connector example", () => {
        const prompt = getSystemPrompt("test-model", false)
        const example = prompt.match(
            /Connector \(edge\) example:\n```xml\n([^\n]+)\n```/,
        )?.[1]
        expectConnectionPoints(example)
    })

    it("sets exit and entry points in the shared swimlane example", () => {
        const edge = SWIMLANE_EXAMPLE.match(/<mxCell id="edge1"[^>]*\/>/)?.[0]
        expectConnectionPoints(edge)
        expect(DRAWING_GUIDE).toContain(edge)
    })
})
