import { deflateRawSync } from "node:zlib"
import { describe, expect, it } from "vitest"
import { diagramFileName, diagramFromHash } from "@/lib/diagram-hash"

const XML =
    '<mxfile><diagram name="社福人力 架構"><mxGraphModel><root><mxCell id="0"/></root></mxGraphModel></diagram></mxfile>'

// The way draw.io (and wez-agent) writes #R data
const hashOf = (text: string) =>
    `#R${encodeURIComponent(deflateRawSync(encodeURIComponent(text)).toString("base64"))}`

describe("diagramFromHash", () => {
    it("reads draw.io #R data back to the XML", async () => {
        expect(await diagramFromHash(hashOf(XML))).toBe(XML)
    })

    it("ignores other addresses and broken data", async () => {
        expect(await diagramFromHash("")).toBeNull()
        expect(await diagramFromHash("#section")).toBeNull()
        expect(await diagramFromHash("#Rnot-base64!!")).toBeNull()
        expect(await diagramFromHash(hashOf("not a diagram"))).toBeNull()
        expect(await diagramFromHash(`#R${"A".repeat(2_000_001)}`)).toBeNull()
    })
})

describe("diagramFileName", () => {
    it("names the file after the first page", () => {
        expect(diagramFileName(XML)).toBe("社福人力 架構.drawio")
        expect(diagramFileName('<diagram name="a/b &amp; c">')).toBe(
            "a_b & c.drawio",
        )
        expect(diagramFileName("<mxGraphModel/>")).toBe("diagram.drawio")
    })
})
