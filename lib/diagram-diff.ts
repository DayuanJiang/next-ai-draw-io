import {
    fileVars,
    modelOfPage,
    pageElement,
    parseXml,
} from "@/lib/diagram-pages"
import { geometryParts } from "@/packages/mcp-server/src/edit-gate.ts"

/** What changed on one page between two versions of a diagram */
export interface ChangeSummary {
    shapesAdded: number
    shapesRemoved: number
    shapesChanged: number
    edgesAdded: number
    edgesRemoved: number
    edgesChanged: number
}

export interface DiagramDiff {
    summary: ChangeSummary
    /** Ids of cells that were added or changed (for highlighting) */
    touchedIds: string[]
    /** The diagram before had no shapes or connectors */
    fromScratch: boolean
}

export const EMPTY_SUMMARY: ChangeSummary = {
    shapesAdded: 0,
    shapesRemoved: 0,
    shapesChanged: 0,
    edgesAdded: 0,
    edgesRemoved: 0,
    edgesChanged: 0,
}

interface CellInfo {
    isEdge: boolean
    signature: string
}

/**
 * A page's mxGraphModel element, whatever wrapper the XML has: the page
 * with this id, else the first
 */
function pageModel(xml: string, pageId?: string | null): Element | null {
    const doc = parseXml(xml)
    if (!doc) return null
    const diagram = pageElement(doc, pageId)
    if (diagram) return modelOfPage(diagram)
    return doc.querySelector("mxGraphModel") ?? doc.documentElement
}

// Values draw.io leaves out when it saves: the model may write them
const DEFAULT_VALUES: Record<string, Record<string, string>> = {
    mxCell: {
        vertex: "0",
        edge: "0",
        connectable: "1",
        visible: "1",
        collapsed: "0",
        style: "",
    },
    mxGeometry: { x: "0", y: "0", width: "0", height: "0", relative: "0" },
    mxPoint: { x: "0", y: "0" },
    mxRectangle: { x: "0", y: "0", width: "0", height: "0" },
}
// Numbers draw.io writes back in their shortest form ("40.0" is "40"), on
// the elements that hold a position or size (a wrapper's "x" is the
// user's own data, shown as written)
const NUMBERS = new Set(["x", "y", "width", "height"])
const GEOMETRY = new Set(["mxGeometry", "mxPoint", "mxRectangle"])

/**
 * A style as draw.io reads it (mxStylesheet.getCellStyle): entries apply in
 * order and empty ones do nothing; a leading ";" leaves the default out
 */
function normalStyle(style: string): string {
    const entries = style.split(";").filter((entry) => entry.trim() !== "")
    return (style.startsWith(";") ? ";" : "") + entries.join(";")
}

/**
 * What a cell is, independent of how the XML was written: the same cell
 * saved by draw.io and written by the model can order attributes
 * differently, and draw.io drops values that are the default. Style
 * entries keep their order, which counts.
 */
function signatureOf(node: Element): string {
    const defaults = DEFAULT_VALUES[node.tagName] ?? {}
    const attrs = Array.from(node.attributes)
        .flatMap((a) => {
            let value = a.value
            // A cell's style (a wrapper's "style" is the user's own data)
            if (a.name === "style" && node.tagName === "mxCell") {
                value = normalStyle(value)
            } else if (
                GEOMETRY.has(node.tagName) &&
                NUMBERS.has(a.name) &&
                value.trim() !== ""
            ) {
                const n = Number(value)
                if (Number.isFinite(n)) value = String(n)
            }
            if (defaults[a.name] === value) return []
            return [[a.name, value]]
        })
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    // (a geometry's parts as draw.io keeps them: one per name)
    const parts =
        node.tagName === "mxGeometry"
            ? geometryParts(node)
            : Array.from(node.children)
    const children = parts.map(signatureOf)
    // draw.io saves a geometry's parts (offset, points, end points) sorted
    // by name, the model writes them in any order; the points of a line
    // are inside their Array and keep their order
    if (node.tagName === "mxGeometry") children.sort()
    // As JSON: a value can hold any text, also "name=value" pairs
    return JSON.stringify([node.tagName, attrs, children])
}

/** The cells of a page, layers included, with the element that holds each */
function cellsIn(model: Element | null) {
    if (!model) return []
    return Array.from(model.getElementsByTagName("mxCell")).flatMap((cell) => {
        // Cells with links or custom data are wrapped; the wrapper holds the id
        const wrapper = cell.parentElement
        const isWrapped =
            wrapper?.tagName === "object" || wrapper?.tagName === "UserObject"
        const id = cell.getAttribute("id") || wrapper?.getAttribute("id")
        if (!id) return []
        return [{ id, cell, node: isWrapped && wrapper ? wrapper : cell }]
    })
}

/**
 * Shapes and connectors of one page. The root and its layers are neither,
 * whatever their ids are (a file made in draw.io can name its root other
 * than "0"); the MCP server counts the same way (countChanges)
 */
function collectCells(
    xml: string,
    pageId?: string | null,
): Map<string, CellInfo> {
    const cells = new Map<string, CellInfo>()
    for (const { id, cell, node } of cellsIn(pageModel(xml, pageId))) {
        const isEdge = cell.getAttribute("edge") === "1"
        if (!isEdge && cell.getAttribute("vertex") !== "1") continue
        cells.set(id, {
            isEdge,
            signature: signatureOf(node),
        })
    }
    return cells
}

/** The document has pages, and none with this id */
function lacksPage(xml: string, pageId: string): boolean {
    const doc = parseXml(xml)
    const diagrams = doc ? Array.from(doc.getElementsByTagName("diagram")) : []
    return (
        diagrams.length > 0 &&
        !diagrams.some((diagram) => diagram.getAttribute("id") === pageId)
    )
}

/**
 * What changed on one page (the first when no id is given). A page the
 * document before did not have is new: all of its cells were added (it is
 * not compared with the first page).
 */
export function diffDiagrams(
    beforeXml: string,
    afterXml: string,
    pageId?: string | null,
): DiagramDiff {
    const isNewPage =
        !!pageId && lacksPage(beforeXml, pageId) && !lacksPage(afterXml, pageId)
    const before = isNewPage
        ? new Map<string, CellInfo>()
        : collectCells(beforeXml, pageId)
    const after = collectCells(afterXml, pageId)
    const summary: ChangeSummary = { ...EMPTY_SUMMARY }
    const touchedIds: string[] = []

    for (const [id, cell] of after) {
        const old = before.get(id)
        if (!old) {
            touchedIds.push(id)
            if (cell.isEdge) summary.edgesAdded++
            else summary.shapesAdded++
        } else if (old.signature !== cell.signature) {
            touchedIds.push(id)
            if (cell.isEdge) summary.edgesChanged++
            else summary.shapesChanged++
        }
    }
    for (const [id, cell] of before) {
        if (after.has(id)) continue
        if (cell.isEdge) summary.edgesRemoved++
        else summary.shapesRemoved++
    }
    return { summary, touchedIds, fromScratch: before.size === 0 }
}

/** A label as plain text: labels can hold HTML; long ones are cut */
export function plainLabel(text: string, max = 80): string {
    const plain = text
        // Enter in draw.io's label editor starts a <div>, not a <br>
        .replace(/<(?:br|\/?(?:div|p|li|h[1-6]|tr|td|th))\b[^>]*>/gi, " ")
        .replace(/<[^>]+>/g, "")
        .replace(/&nbsp;/g, " ")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        // Last, so a label that shows "&lt;" is not decoded twice
        .replace(/&amp;/g, "&")
        .replace(/\s+/g, " ")
        .trim()
    return plain.length > max ? `${plain.slice(0, max)}…` : plain
}

/**
 * The labels of the shapes among these cells on one page (the first when
 * no id is given), in the order of the ids. Connectors and their labels
 * ("Yes", "No") are left out, as are shapes without a label.
 */
export function cellLabels(
    xml: string,
    ids: string[],
    pageId?: string | null,
): string[] {
    const cells = cellsIn(pageModel(xml, pageId))
    const edges = new Set(
        cells
            .filter(({ cell }) => cell.getAttribute("edge") === "1")
            .map(({ id }) => id),
    )
    const labels = new Map<string, string>()
    for (const { id, cell, node } of cells) {
        if (edges.has(id) || edges.has(cell.getAttribute("parent") ?? "")) {
            continue
        }
        // A wrapper keeps the label in its own attribute
        const value =
            node === cell
                ? cell.getAttribute("value")
                : node.getAttribute("label")
        const label = plainLabel(value ?? "", 40)
        if (label) labels.set(id, label)
    }
    return ids.flatMap((id) => labels.get(id) ?? [])
}

// Where the view was scrolled to, saved with the page; not a change
const VIEW_ATTRIBUTES = new Set(["dx", "dy"])

// A page setting written on one side only is draw.io's default being
// filled in when the other side has that default; an empty list: any value
// is a change. Settings not listed are not compared then, like the paper
// size: a page without it keeps the canvas's (draw.io's readGraphState).
const PAGE_DEFAULTS: Record<string, string[]> = {
    background: ["none"],
    backgroundImage: [],
    extFonts: [],
    math: ["0"],
    shadow: ["0"],
    page: ["1"],
    pageScale: ["1"],
    grid: ["1"],
    gridSize: ["10"],
    guides: ["1"],
    tooltips: ["1"],
    connect: ["1"],
    arrows: ["1"],
    fold: ["1"],
}

// Settings draw.io reads as numbers (Editor.readGraphState): "10.0" is 10
const PAGE_NUMBERS = new Set([
    "gridSize",
    "pageScale",
    "pageWidth",
    "pageHeight",
])

/** A page's settings: the attributes of its mxGraphModel, by name */
type PageSettings = Map<string, string>

function samePageSettings(a: PageSettings, b: PageSettings): boolean {
    const names = new Set([...a.keys(), ...b.keys()])
    const read = (page: PageSettings, name: string) => {
        const value = page.get(name) ?? null
        if (value === null || !PAGE_NUMBERS.has(name) || !value.trim()) {
            return value
        }
        const n = Number(value)
        return Number.isFinite(n) ? String(n) : value
    }
    for (const name of names) {
        if (VIEW_ATTRIBUTES.has(name)) continue
        const va = read(a, name)
        const vb = read(b, name)
        if (va !== null && vb !== null) {
            if (va !== vb) return false
            continue
        }
        const defaults = PAGE_DEFAULTS[name]
        if (defaults && !defaults.includes((va ?? vb) as string)) return false
    }
    return true
}

/**
 * Every cell of a page, layers included, and the order of each parent's
 * children (which shape is in front)
 */
function contentOf(model: Element | null) {
    const cells = new Map<string, string>()
    const children = new Map<string, string[]>()
    for (const { id, cell, node } of cellsIn(model)) {
        cells.set(id, signatureOf(node))
        const parent = cell.getAttribute("parent") ?? ""
        const siblings = children.get(parent)
        if (siblings) siblings.push(id)
        else children.set(parent, [id])
    }
    return { cells, children }
}

type PageContent = ReturnType<typeof contentOf>

function sameContent(ca: PageContent, cb: PageContent): boolean {
    if (ca.cells.size !== cb.cells.size) return false
    for (const [id, signature] of ca.cells) {
        if (cb.cells.get(id) !== signature) return false
    }
    for (const [parent, ids] of ca.children) {
        if (cb.children.get(parent)?.join("\n") !== ids.join("\n")) {
            return false
        }
    }
    return true
}

/**
 * File variables (%name% placeholders) as draw.io reads them, from JSON:
 * the same names and values in any order; none is the same as "{}"
 */
export function sameFileVars(a: string | null, b: string | null): boolean {
    if (a === b) return true
    try {
        // By name: names are unique, and a pair's text can look like another's
        const sorted = (vars: string | null) =>
            JSON.stringify(
                Object.entries(JSON.parse(vars ?? "{}")).sort(([a], [b]) =>
                    a < b ? -1 : a > b ? 1 : 0,
                ),
            )
        return sorted(a) === sorted(b)
    } catch {
        return false
    }
}

/**
 * Whether two documents hold the same pages (names, cells, their order),
 * page settings and file variables. This is the web app's one rule for "is
 * this version on the canvas" (versions, compare, one-step commits). The
 * MCP server's edit gate has its own (contentFingerprint): it compares the
 * styles as written, and leaves page settings and file variables out. The
 * two disagree both ways (a background change is a difference only here;
 * a style written "rounded=1;;" and "rounded=1;" is one only there), so
 * neither is a subset of the other.
 */
export function isSameDocument(a: string, b: string): boolean {
    const docA = readDocument(a)
    const docB = readDocument(b)
    if (!docA || !docB) return a === b
    if (!sameFileVars(docA.vars, docB.vars)) return false
    if (docA.pages.length !== docB.pages.length) return false
    return docA.pages.every((pageA, i) => {
        const pageB = docB.pages[i]
        if (pageA.name !== null && pageB.name !== null) {
            if (pageA.name !== pageB.name) return false
        }
        if (pageA.settings && pageB.settings) {
            if (!samePageSettings(pageA.settings, pageB.settings)) return false
        }
        return sameContent(pageA.content, pageB.content)
    })
}

/** What isSameDocument compares of a document; null when it does not parse */
function parseDocument(xml: string) {
    const doc = parseXml(xml)
    if (!doc) return null
    const diagrams = Array.from(doc.getElementsByTagName("diagram"))
    const pages =
        diagrams.length === 0
            ? [{ name: null, model: doc.querySelector("mxGraphModel") }]
            : diagrams.map((d) => ({
                  name: d.getAttribute("name"),
                  model: modelOfPage(d),
              }))
    return {
        vars: fileVars(doc),
        pages: pages.map(({ name, model }) => ({
            name,
            settings:
                model &&
                (new Map(
                    Array.from(model.attributes, (a) => [a.name, a.value]),
                ) as PageSettings),
            content: contentOf(model),
        })),
    }
}

// Each document is parsed once: after every change to the canvas a chat
// compares it with each of its versions (up to 20), whose XML stays the
// same. The documents compared least recently are dropped first.
const READ_DOCUMENTS_MAX = 50
const readDocuments = new Map<string, ReturnType<typeof parseDocument>>()

function readDocument(xml: string) {
    let read = readDocuments.get(xml)
    if (read === undefined) {
        read = parseDocument(xml)
        if (readDocuments.size >= READ_DOCUMENTS_MAX) {
            readDocuments.delete(readDocuments.keys().next().value as string)
        }
    } else {
        readDocuments.delete(xml)
    }
    readDocuments.set(xml, read)
    return read
}
