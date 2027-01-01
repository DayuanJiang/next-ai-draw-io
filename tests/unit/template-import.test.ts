import { beforeEach, expect, it, vi } from "vitest"
import type { Template } from "@/lib/template-storage"

const rows = new Map<string, Template>()

vi.mock("idb", () => ({
    openDB: vi.fn(async () => ({
        getAll: async () => [...rows.values()],
        put: async (_store: string, value: Template) => {
            rows.set(value.id, value)
        },
    })),
}))

function template(
    overrides: Partial<Template> & Pick<Template, "id" | "title" | "prompt">,
): Template {
    return {
        createdAt: 1000,
        updatedAt: 1000,
        runCount: 0,
        lastUsedAt: 0,
        pinned: false,
        ...overrides,
    }
}

beforeEach(() => {
    vi.resetModules()
    rows.clear()
    ;(window as any).indexedDB = {}
})

it("skips an imported template whose title and prompt only differ by surrounding spaces", async () => {
    const storage = await import("@/lib/template-storage")
    const existing = [
        template({ id: "1", title: "Flow", prompt: "Draw a flow" }),
    ]

    const result = await storage.importTemplates(
        [
            template({
                id: "import",
                title: " Flow ",
                prompt: " Draw a flow ",
            }),
        ],
        existing,
    )

    expect(result).toEqual({ imported: 0, skipped: 1 })
    expect(rows.size).toBe(0)
})

it("imports one copy when the file lists the same template twice with different spacing", async () => {
    const storage = await import("@/lib/template-storage")

    const result = await storage.importTemplates(
        [
            template({ id: "a", title: "Flow", prompt: "Draw a flow" }),
            template({ id: "b", title: " Flow ", prompt: "Draw a flow" }),
        ],
        [],
    )

    expect(result).toEqual({ imported: 1, skipped: 1 })
    expect([...rows.values()].map((row) => row.title)).toEqual(["Flow"])
})
