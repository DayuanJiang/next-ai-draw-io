import { describe, expect, it } from "vitest"
import { diagramContextText, fixToolInputJson } from "@/lib/chat-helpers"
import { classifyLLMError } from "@/lib/llm-errors"
import { readCeiling, rejectionText } from "@/lib/output-token-limit"
import { normalizeBaseUrl } from "@/lib/types/model-config"
import { extractCompleteMxCells } from "@/lib/utils"
import {
    defaultLayerOf,
    expandCompactCells,
} from "@/packages/mcp-server/src/compact-cells.ts"
import { wrapCellsInModel } from "@/packages/mcp-server/src/pages.ts"

// The web app's server handles one thing at a time: text that takes seconds
// to read keeps every other user waiting. A regular expression that starts
// again at each place takes four times as long for text twice as long.
const SIZE = 200_000
const LIMIT_MS = 1000

const repeat = (text: string) => text.repeat(Math.ceil(SIZE / text.length))
const CELL = '<mxCell id="2" parent="1" vertex="1"/>'

const DIAGRAMS: Record<string, string> = {
    "cells without an end": repeat('<mxCell id="2">'),
    "cells without an end, one end last": `${repeat('<mxCell id="2">')}</mxCell>`,
    "cell tags that are cut off": CELL + repeat("<mxCell "),
    "cell tags with an open quote": CELL + repeat('<mxCell a="'),
    "cell tags with quotes in each other": CELL + repeat(`<mxCell '"' "'" `),
    "quotes that open and close across cells": CELL + repeat(`"<mxCell '" ' `),
    "spaces in a tag": `${CELL}<mxCell${repeat(" ")}`,
    "spaces before an attribute": `${CELL}<mxCell${repeat(" ")}a="1"/>`,
    "a long name in a tag": `${CELL}<mxCell ${repeat("a")}></mxCell>`,
    "names without a value": `${CELL}<mxCell ${repeat("a ")}></mxCell>`,
    "spaces in a geometry": `<mxCell id="2" parent="1" vertex="1"><mxGeometry${repeat(" ")}x="1"/></mxCell>`,
    "geometries without an end": `<mxCell id="2" parent="1" vertex="1">${repeat("<mxGeometry ")}</mxCell>`,
    "wrappers without an end": CELL + repeat("<object "),
    "wrappers around nothing": CELL + repeat('<object id="3">'),
    "models without an end": repeat("<mxGraphModel "),
    "pages without an end": repeat("<diagram "),
    "ids without a value": `<mxCell ${repeat("id ")}`,
    "sources without a target": repeat('<mxCell id="2" source="1"'),
    "pictures that are cut off": CELL + repeat("data:image/png"),
    "comments that never close": repeat("<!-- ") + CELL,
    "many comments before another tag": `${"<!-- a -->".repeat(40)}<b>${CELL}`,
}

function expectFast(run: () => unknown) {
    const start = performance.now()
    run()
    expect(performance.now() - start).toBeLessThan(LIMIT_MS)
}

describe("text that is large and broken is read in one pass", () => {
    it.each(Object.entries(DIAGRAMS))("a diagram with %s", (_, xml) => {
        expectFast(() => diagramContextText({ xml, pageId: null }))
        expectFast(() => expandCompactCells(xml, defaultLayerOf(xml)))
        expectFast(() => extractCompleteMxCells(xml))
    })

    it("cells for a new page after many comments", () => {
        const comments = "<!-- a -->".repeat(40)
        expectFast(() => wrapCellsInModel(`${comments}<b>${CELL}`))
        expect(wrapCellsInModel(comments + CELL)).toContain(CELL)
    })

    it("a base URL with many slashes", () => {
        expectFast(() => normalizeBaseUrl(`https://a.example${repeat("/")}v1`))
        expect(normalizeBaseUrl("https://a.example/v1//")).toBe(
            "https://a.example/v1",
        )
    })

    it.each([
        ["digits", `maximum context length is 1 ${repeat("1")}`],
        ["model names", repeat("model ")],
        ["parameter names", repeat("max_tokens")],
    ])("a provider's error with many %s", (_, message) => {
        const error = { message, statusCode: 400 }
        expectFast(() => classifyLLMError(error))
        expectFast(() => readCeiling(rejectionText(error) ?? ""))
    })

    it("a tool call's input with a long word", () => {
        expectFast(() => fixToolInputJson(repeat("a")))
        expectFast(() => fixToolInputJson(repeat('a="')))
    })
})
