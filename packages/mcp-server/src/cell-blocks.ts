/**
 * Finds the mxCell elements in draw.io XML, which may be cut off or broken.
 *
 * The time it takes grows with the length of the XML, whatever the XML
 * holds: the web app's server runs this on what a request sends. One regular
 * expression for a whole cell does not do that, as it reads the rest of the
 * XML again for every cell that has no end.
 */
export interface CellBlock {
    /** Where the cell starts and ends in the XML */
    start: number
    end: number
    /** The text of its attributes */
    attrs: string
    /** What is between its tags; undefined for a self-closing cell */
    body?: string
    /** The <object> or <UserObject> tag around it, which holds the id of a
     * cell with a link or custom data */
    wrapper?: { start: number; end?: number; attrs: string }
}

// A quoted value may hold "<" and ">", but not the start of another cell:
// there, a quote was left open
const quoted = (quote: string) =>
    `${quote}[^${quote}<]*(?:<(?!mxCell\\b)[^${quote}<]*)*${quote}`

/** The attributes of a tag, for a regular expression */
export const TAG_ATTRS = `[^<>"']*(?:(?:${quoted('"')}|${quoted("'")})[^<>"']*)*`

const CELL_TAG = `<mxCell\\b(${TAG_ATTRS})>`
const CELL_END = "</mxCell>"
const WRAPPER = new RegExp(`^<(?:UserObject|object)\\b(${TAG_ATTRS})>\\s*$`)
const USER_OBJECT_END = /\s*<\/UserObject\s*>/y
const OBJECT_END = /\s*<\/object\s*>/y

/** The complete cells in document order (cells never nest) */
export function findCells(xml: string): CellBlock[] {
    const cells: CellBlock[] = []
    const tag = new RegExp(CELL_TAG, "g")
    // The next end tag, or -1 when none is left
    let close = 0
    let previousEnd = 0
    for (let m = tag.exec(xml); m; m = tag.exec(xml)) {
        const tagEnd = tag.lastIndex
        const selfClosing = m[1].endsWith("/")
        if (!selfClosing) {
            if (close !== -1 && close < tagEnd) {
                close = xml.indexOf(CELL_END, tagEnd)
            }
            if (close === -1) continue
        }
        const end = selfClosing ? tagEnd : close + CELL_END.length
        const wrapper = wrapperBefore(xml, previousEnd, m.index, end)
        cells.push({
            start: m.index,
            end,
            attrs: selfClosing ? m[1].slice(0, -1) : m[1],
            body: selfClosing ? undefined : xml.slice(tagEnd, close),
            wrapper,
        })
        previousEnd = wrapper?.end ?? end
        tag.lastIndex = previousEnd
    }
    return cells
}

/** The wrapper's tag when it is the last thing before a cell */
function wrapperBefore(
    xml: string,
    from: number,
    cellStart: number,
    cellEnd: number,
) {
    const before = xml.slice(from, cellStart)
    const at = Math.max(
        before.lastIndexOf("<UserObject"),
        before.lastIndexOf("<object"),
    )
    const attrs = at === -1 ? undefined : before.slice(at).match(WRAPPER)?.[1]
    if (attrs === undefined || attrs.endsWith("/")) return undefined
    const start = from + at
    const close = xml.startsWith("<UserObject", start)
        ? USER_OBJECT_END
        : OBJECT_END
    close.lastIndex = cellEnd
    const closed = close.exec(xml)
    const end = closed ? close.lastIndex : undefined
    return { start, end, attrs }
}

/** The XML with each complete cell replaced by what `replace` returns */
export function replaceCells(
    xml: string,
    replace: (block: string, cell: CellBlock) => string,
): string {
    let result = ""
    let at = 0
    for (const cell of findCells(xml)) {
        result +=
            xml.slice(at, cell.start) +
            replace(xml.slice(cell.start, cell.end), cell)
        at = cell.end
    }
    return result + xml.slice(at)
}
