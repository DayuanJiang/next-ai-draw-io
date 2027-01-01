import { describe, expect, it } from "vitest"
import { isPdfFile, isTextFile } from "@/lib/pdf-utils"

describe("isPdfFile", () => {
    it("recognizes a PDF whose name uses an uppercase extension", () => {
        const pdf = new File(["%PDF"], "Report.PDF", { type: "" })
        expect(isPdfFile(pdf)).toBe(true)
    })

    it("still recognizes a PDF by its MIME type", () => {
        const pdf = new File(["%PDF"], "report", { type: "application/pdf" })
        expect(isPdfFile(pdf)).toBe(true)
    })

    it("does not treat other files as PDFs", () => {
        const png = new File(["x"], "photo.png", { type: "image/png" })
        expect(isPdfFile(png)).toBe(false)
    })
})

describe("isTextFile", () => {
    it("treats SVG files as text so their markup is sent to the model", () => {
        const svg = new File(["<svg/>"], "diagram.svg", {
            type: "image/svg+xml",
        })
        expect(isTextFile(svg)).toBe(true)
    })

    it("does not treat raster images as text", () => {
        const png = new File(["x"], "photo.png", { type: "image/png" })
        expect(isTextFile(png)).toBe(false)
    })
})
