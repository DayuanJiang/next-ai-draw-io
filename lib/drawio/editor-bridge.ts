/**
 * Direct access to the draw.io editor running in our same-origin iframe.
 *
 * draw.io has no public JavaScript API for embedders; everything here uses
 * its internal objects (EditorUi, mxGraph). Every call checks that what it
 * needs exists, so a draw.io update that renames something turns the feature
 * off (with a console warning) instead of breaking the page.
 *
 * With an external draw.io (cross-origin) none of this is available and the
 * app uses the postMessage protocol only.
 */
import { create } from "zustand"
import { isSameDocument, plainLabel, sameFileVars } from "@/lib/diagram-diff"
import { hasCells } from "@/packages/mcp-server/src/pages.ts"
import type { SelectionAnswer } from "@/packages/mcp-server/src/selection.ts"
import { type SelectedCell, useCanvasStore } from "@/stores/canvas-store"

type EditorUi = any
type FrameWindow = any

let ui: EditorUi | null = null
let win: FrameWindow | null = null
let detachListeners: (() => void) | null = null
const warned = new Set<string>()
// Keyboard shortcuts of the app that must also work while focus is inside
// the draw.io iframe (keydown events there never reach our window)
let appShortcutHandler: ((event: KeyboardEvent) => boolean) | null = null

/** The handler returns true when it handled the key */
export function setAppShortcutHandler(
    handler: ((event: KeyboardEvent) => boolean) | null,
) {
    appShortcutHandler = handler
}

// The user pressed a key or the pointer inside draw.io since the app last
// changed the canvas itself: a change of the diagram that follows is theirs
let canvasInput = false
const noteCanvasInput = () => {
    canvasInput = true
}

/** The app changes the canvas itself now */
export function forgetCanvasInput() {
    canvasInput = false
}

/** Whether the user worked inside draw.io since the last call, or since
 * the app last changed the canvas */
export function takeCanvasInput(): boolean {
    const had = canvasInput
    canvasInput = false
    return had
}

function warnOnce(key: string, message: string) {
    if (warned.has(key)) return
    warned.add(key)
    console.warn(`[drawio] ${message}`)
}

export function attachEditor(editorUi: EditorUi, frameWindow: FrameWindow) {
    if (ui === editorUi) return
    detachEditor()
    ui = editorUi
    win = frameWindow
    detachListeners = installListeners()
    keepPanelsOnResize()
    closeSidePanels()
    softenGrid()
    quietUnload()
    confirmDeleteAll()
    nameEmbedFiles()
    savePdfsOnDesktop()
    sharePageNames()
    useCanvasStore.getState().set({ hasEditor: true })
    syncAll()
}

// The app saves every change on its own (the web app in the browser, the
// MCP preview on its server): draw.io's "changes may not be saved" prompt
// on a reload would be wrong
function quietUnload() {
    try {
        ui.onBeforeUnload = () => undefined
    } catch {
        // ignore
    }
}

// The app, the MCP server and the model name pages "Page-N". draw.io names
// the pages it makes itself in its language ("第 2 页"), so one document
// had both kinds of names side by side. It names them "Page-N" as well.
function sharePageNames() {
    const resources = win?.mxResources?.resources
    if (resources?.pageWithNumber) resources.pageWithNumber = "Page-{1}"
}

// draw.io's pages menu removes every page at once with "Delete All": ask
// first. The menu is built each time it opens; its item is wrapped then.
function confirmDeleteAll() {
    const menu = ui?.menus?.get?.("pages")
    const build = menu?.funct
    const label = win?.mxResources?.get?.("deleteAll")
    if (typeof build !== "function" || build.naiWrapped || !label) return
    const askFirst = (run: () => void) => {
        const r = win.mxResources
        if (typeof ui.confirm === "function") {
            ui.confirm(r.get("areYouSure"), run, null, label, r.get("cancel"))
        } else if (win.confirm(r.get("areYouSure"))) {
            run()
        }
    }
    const wrapped = function (this: any, popup: any, ...rest: unknown[]) {
        const addItem = popup?.addItem
        if (typeof addItem !== "function")
            return build.apply(this, [popup, ...rest])
        const own = Object.hasOwn(popup, "addItem")
        popup.addItem = function (
            this: any,
            title: unknown,
            image: unknown,
            funct: unknown,
            ...more: unknown[]
        ) {
            const action =
                title === label && typeof funct === "function"
                    ? (...args: unknown[]) => askFirst(() => funct(...args))
                    : funct
            return addItem.call(this, title, image, action, ...more)
        }
        try {
            return build.apply(this, [popup, ...rest])
        } finally {
            if (own) popup.addItem = addItem
            else delete popup.addItem
        }
    }
    wrapped.naiWrapped = true
    menu.funct = wrapped
}

// The name draw.io's own export dialogs propose; none: diagram-YYYY-MM-DD,
// as the app's export dialog has it
let fileTitle: string | null = null

/** The diagram's name, for draw.io's own export and save dialogs */
export function setFileTitle(title: string | null) {
    fileTitle = title?.trim() || null
}

// The embedded editor's file has no title (draw.io makes a new one on every
// load), so its export dialogs would propose ".drawio.png"
function nameEmbedFiles() {
    const proto = win?.EmbedFile?.prototype
    const original = proto?.getTitle
    if (typeof original !== "function" || original.naiWrapped) return
    const wrapped = function (this: any) {
        return (
            original.call(this) ||
            fileTitle ||
            `diagram-${new Date().toLocaleDateString("sv-SE")}`
        )
    }
    wrapped.naiWrapped = true
    proto.getTitle = wrapped
}

// Desktop app: draw.io makes a PDF by printing its preview window, which
// Electron sends to the system print dialog (fixed paper sizes, so the crop
// size is lost and wide diagrams are turned). Export in the PDF dialog saves
// the preview with Electron's printToPDF instead; File > Print still prints.
function savePdfsOnDesktop() {
    const save = window.electronAPI?.savePreviewAsPdf
    const dialog = win?.PrintDialog
    const printPreview = dialog?.printPreview
    if (!save || typeof printPreview !== "function" || printPreview.naiWrapped)
        return
    // Both dialogs end in printPreview: which one is open
    let forPdf = false
    for (const [name, pdf] of [
        ["exportPdf", true],
        ["print", false],
    ] as const) {
        const action = ui?.actions?.get?.(name)
        const funct = action?.funct
        if (typeof funct !== "function") continue
        action.funct = function (this: unknown, ...args: unknown[]) {
            forPdf = pdf
            return funct.apply(this, args)
        }
    }
    const wrapped = (preview: any) => {
        const wnd = preview?.wnd
        if (!forPdf || !wnd) return printPreview(preview)
        const title = ui?.getCurrentFile?.()?.getTitle?.() || "diagram"
        const run = () =>
            save(`${title}.pdf`).catch((error) => {
                console.warn(`[drawio] PDF export failed: ${error}`)
                printPreview(preview)
            })
        // As draw.io waits before printing: images and fonts in the preview
        if (typeof dialog.waitForResources === "function") {
            dialog.waitForResources(wnd, run, dialog.printTimeout)
        } else {
            run()
        }
    }
    wrapped.naiWrapped = true
    dialog.printPreview = wrapped
}

// draw.io's simple UI opens or closes its format panel and shape library
// when its window crosses a width; the user opens them from its toolbar, so
// a resize (the chat panel sliding, a narrow window) must leave them alone.
// windowResized only toggles them when it knows the previous width.
function keepPanelsOnResize() {
    const original = ui?.windowResized
    if (typeof original !== "function" || original.naiWrapped) return
    const wrapped = function (this: any, ...args: unknown[]) {
        this.lastWindowWidth = null
        return original.apply(this, args)
    }
    wrapped.naiWrapped = true
    ui.windowResized = wrapped
}

// draw.io's grid (#e6e6e6 every 10 px) is busy behind pale shapes
function softenGrid() {
    const view = graph()?.view
    if (!view) return
    try {
        view.gridColor = "#eceef1"
        view.validateBackground()
    } catch {
        // ignore
    }
}

// draw.io opens its format panel and shape library on start, which leaves
// little room for the diagram next to the chat panel; its toolbar opens them
function closeSidePanels() {
    try {
        if (isFormatPanelOpen()) ui.actions?.get?.("format")?.funct()
    } catch {
        // ignore
    }
    try {
        if (ui.sidebarWindow?.window?.isVisible?.()) {
            ui.sidebarWindow.window.setVisible(false)
        } else if (ui.isShapesPanelVisible?.()) {
            // At once, as the end of draw.io's toggleShapesPanel does: its
            // slide takes a moment, and a diagram loaded meanwhile is
            // centered in the narrower canvas
            ui.hsplitPosition = 0
            ui.refresh()
            ui.fireEvent?.(new win.mxEventObject("shapesPanelChanged"))
        }
    } catch {
        // ignore
    }
}

export function detachEditor() {
    detachListeners?.()
    detachListeners = null
    clearHighlights()
    ui = null
    win = null
    previewBase = null
    useCanvasStore.getState().set({
        hasEditor: false,
        selection: [],
        selectionRect: null,
        isFormatOpen: false,
        isDrawioPopupOpen: false,
    })
}

/** Opens draw.io's format panel, where the selection's colors are set */
export function openFormatPanel() {
    try {
        if (!isFormatPanelOpen()) ui?.actions?.get?.("format")?.funct()
    } catch {
        // ignore
    }
    syncAll()
}

function graph() {
    return ui?.editor?.graph ?? null
}

// ---------------------------------------------------------------------------
// Replacing the diagram (AI changes)
// ---------------------------------------------------------------------------

// Diagram before the current AI turn started streaming. Previews are applied
// without undo history; the final result replaces this base as one undo step.
let previewBase: string | null = null

function currentFileXml(): string | null {
    try {
        const node = ui.getXmlFileData(null, null, true)
        return win.mxUtils.getXml(node)
    } catch {
        return null
    }
}

function withoutUndo(fn: () => void) {
    const manager = ui?.editor?.undoManager
    if (!manager?.undoableEditHappened) {
        fn()
        return
    }
    const original = manager.undoableEditHappened
    manager.undoableEditHappened = () => {}
    try {
        fn()
    } finally {
        manager.undoableEditHappened = original
    }
}

/** Id of the page on the canvas, when draw.io has pages */
function currentPageId(): string | null {
    const id = ui?.currentPage?.getId?.()
    return id === undefined || id === null ? null : String(id)
}

function firstPageId(): string | null {
    const id = ui?.pages?.[0]?.getId?.()
    return id === undefined || id === null ? null : String(id)
}

/** A page's <mxGraphModel> as XML, inflated when the page is compressed */
function modelXmlOf(diagram: Element): string | null {
    const model = diagram.getElementsByTagName("mxGraphModel")[0]
    if (model) return new XMLSerializer().serializeToString(model)
    try {
        const text = diagram.textContent?.trim()
        const inflated = text ? win?.Graph?.decompress?.(text) : null
        return typeof inflated === "string" &&
            inflated.includes("<mxGraphModel")
            ? inflated
            : null
    } catch {
        return null
    }
}

/**
 * replaceDiagramData replaces the current page with one <mxGraphModel>:
 * the document's page with the canvas page's id, or its only page
 */
function pageModelOf(xml: string): string | null {
    const doc = new DOMParser().parseFromString(xml, "text/xml")
    if (doc.querySelector("parsererror")) return null
    const root = doc.documentElement
    if (root.nodeName === "mxGraphModel") return xml
    if (root.nodeName !== "mxfile") return null
    const diagrams = Array.from(root.getElementsByTagName("diagram"))
    const id = currentPageId()
    const diagram =
        diagrams.length === 1
            ? diagrams[0]
            : diagrams.find((d) => d.getAttribute("id") === id)
    return diagram ? modelXmlOf(diagram) : null
}

/**
 * The document without the current page, for comparing the other pages.
 * null when the XML is not a document; "" for a single page.
 */
function withoutCurrentPage(xml: string | null): string | null {
    if (!xml) return null
    const doc = new DOMParser().parseFromString(xml, "text/xml")
    if (doc.querySelector("parsererror")) return null
    const root = doc.documentElement
    if (root.nodeName === "mxGraphModel") return ""
    if (root.nodeName !== "mxfile") return null
    const diagrams = Array.from(root.getElementsByTagName("diagram"))
    if (diagrams.length <= 1) return ""
    const id = currentPageId()
    for (const diagram of diagrams) {
        if (diagram.getAttribute("id") === id) root.removeChild(diagram)
    }
    return new XMLSerializer().serializeToString(root)
}

/**
 * The document changes the current page only: its other pages are the
 * canvas's (same names, cells and page settings; draw.io fills in settings
 * a loaded file left out, so the text can differ)
 */
function otherPagesSame(xml: string): boolean {
    const theirs = withoutCurrentPage(xml)
    if (theirs === null) return false
    const pageCount = Array.isArray(ui.pages) ? ui.pages.length : 1
    if (pageCount <= 1 && theirs === "") return true
    const ours = withoutCurrentPage(currentFileXml())
    if (ours === null || ours === "" || theirs === "") return false
    return isSameDocument(theirs, ours)
}

function replace(xml: string) {
    const model = pageModelOf(xml)
    if (!model || typeof ui?.replaceDiagramData !== "function") {
        throw new Error("Diagram can't be replaced in place")
    }
    ui.replaceDiagramData(model)
}

/** No shapes on any layer */
function isEmptyModel(): boolean {
    const g = graph()
    const root = g?.model.getRoot()
    if (!root) return true
    for (let i = 0; i < g.model.getChildCount(root); i++) {
        if (g.model.getChildCount(g.model.getChildAt(root, i)) > 0) {
            return false
        }
    }
    return true
}

/** Whether a page has shapes; layers (cells under the root) are none */
function hasShapes(xml: string): boolean {
    const model = pageModelOf(xml)
    if (model === null) return hasCells(xml)
    const cells = new DOMParser()
        .parseFromString(model, "text/xml")
        .getElementsByTagName("mxCell")
    return Array.from(cells).some((cell) => {
        const parent = cell.getAttribute("parent")
        return parent !== null && parent !== "0"
    })
}

/**
 * Page settings draw.io applies on a full load only: replacing the page in
 * place (Editor.readGraphState) keeps the old ones. (Its adaptive colors and
 * theme stay too: a diagram the AI writes does not set them.) Takes the
 * page's mxGraphModel element; the MCP shell's sync asks the same question
 * of a document before it reaches the editor.
 */
export function hasLoadOnlySettings(model: Element): boolean {
    return (
        model.hasAttribute("backgroundImage") ||
        model.hasAttribute("extFonts") ||
        model.getAttribute("math") === "1" ||
        model.getAttribute("shadow") === "1"
    )
}

function canvasHasLoadOnlySettings(): boolean {
    const g = graph()
    return (
        !!g &&
        (!!g.backgroundImage ||
            !!g.mathEnabled ||
            !!g.shadowVisible ||
            (g.extFonts?.length ?? 0) > 0)
    )
}

/** The file variables (%name% placeholders) a document sets, if any */
function fileVars(xml: string): string | null {
    const root = new DOMParser().parseFromString(
        xml,
        "text/xml",
    ).documentElement
    return root?.nodeName === "mxfile" ? root.getAttribute("vars") : null
}

/** Can this diagram go through the editor (with undo) instead of a full load? */
export function canReplaceDiagram(xml: string): boolean {
    if (!ui) return false
    if (typeof ui.replaceDiagramData !== "function") {
        warnOnce("replace", "replaceDiagramData not found, using full loads")
        return false
    }
    // Replacing changes the current page only: a document whose other
    // pages differ from the canvas's loads in full
    if (!otherPagesSame(xml)) return false
    // Replacing the page keeps the file's variables: other ones, or none
    // over a file with some, load in full
    if (
        !sameFileVars(
            fileVars(xml),
            ui.fileNode?.getAttribute?.("vars") ?? null,
        )
    ) {
        return false
    }
    const model = pageModelOf(xml)
    // A document with them, or replacing one with them, loads in full
    return (
        model !== null &&
        !hasLoadOnlySettings(
            new DOMParser().parseFromString(model, "text/xml").documentElement,
        ) &&
        !canvasHasLoadOnlySettings()
    )
}

// The preview streams onto a page that was empty, or whose whole diagram
// was in view: the growing drawing is kept in view, until the user moves
// the view themselves. A user who looks at a part of the diagram keeps
// that view.
let followPreview = false

// The preview fitted the view: the diagram a revert brings back is fitted
// too (at the preview's zoom and place it would be small, or out of view)
let previewFitted = false

/** Show a streaming preview without touching the undo history */
export function previewDiagram(xml: string) {
    if (previewBase === null) {
        previewBase = currentFileXml() ?? ""
        followPreview = isEmptyModel() || shapesInView()
        previewFitted = false
    }
    const wasEmpty = isEmptyModel()
    withoutUndo(() => replace(xml))
    // The first shapes on an empty page come to the middle; the drawing is
    // fitted again each time it grows past the edge of the window
    if (wasEmpty || (followPreview && !shapesInView())) {
        fitDiagram()
        previewFitted = true
    }
}

/**
 * Name and id the document gives the canvas page: of its page with that
 * id, or of its only page
 */
function pageOf(xml: string): { name: string | null; id: string | null } {
    const doc = new DOMParser().parseFromString(xml, "text/xml")
    const diagrams =
        doc.documentElement?.nodeName === "mxfile"
            ? Array.from(doc.getElementsByTagName("diagram"))
            : []
    const id = currentPageId()
    const diagram =
        diagrams.length === 1
            ? diagrams[0]
            : diagrams.find((d) => d.getAttribute("id") === id)
    return {
        name: diagram?.getAttribute("name") || null,
        id: diagram?.getAttribute("id") || null,
    }
}

/**
 * A change of the page's id for draw.io's undo history (it has none of its
 * own): execute swaps the ids, as draw.io's RenamePage does with names
 */
function changePageId(page: any, id: string) {
    let other = id
    return {
        execute() {
            const current = page.getId()
            page.node.setAttribute("id", other)
            other = current
        },
    }
}

/**
 * Apply the final AI result (or a restored version) as a single undo step,
 * page name and id included: the page gets the document's id, as a full
 * load would give it (links to the page use it). The view is fitted when
 * the canvas was empty, and when the whole diagram was in view and the
 * result reaches out of the window; a user who looks at a part of the
 * diagram keeps their view and zoom.
 */
export function commitDiagram(xml: string) {
    const wasEmpty =
        isEmptyModel() || (previewBase !== null && !hasShapes(previewBase))
    // As the preview before it; a change without one, as a preview would
    const follow =
        previewBase !== null ? followPreview : !wasEmpty && shapesInView()
    const base = previewBase ? pageModelOf(previewBase) : null
    previewBase = null
    // Undo goes back to the diagram before streaming started. draw.io's
    // ReplaceDiagram change keeps the document it replaced for undo: hand it
    // that diagram, so the canvas changes once. (Putting it back on the
    // canvas first would also send it to the app, after the result.)
    const ReplaceDiagram = win?.ReplaceDiagram
    const parse = (model: string) => win.mxUtils.parseXml(model).documentElement
    const direct = typeof ReplaceDiagram === "function" && !!win?.mxUtils
    if (base && !direct) withoutUndo(() => replace(base))
    const model = graph()?.model
    const { name, id } = pageOf(xml)
    const page = ui?.currentPage
    model?.beginUpdate()
    try {
        const next = pageModelOf(xml)
        if (direct && next) {
            const change = new ReplaceDiagram(ui, parse(next))
            model.execute(change)
            if (base) change.data = parse(base)
        } else {
            replace(xml)
        }
        if (name && page && win?.RenamePage && page.getName?.() !== name) {
            model.execute(new win.RenamePage(ui, page, name))
        }
        if (id && page?.node && page.getId?.() !== id) {
            model.execute(changePageId(page, id))
        }
    } finally {
        model?.endUpdate()
    }
    // A result without shapes has nothing to fit (the preview of a change
    // that deletes everything empties the canvas before it is applied)
    if (!isEmptyModel() && (wasEmpty || (follow && !shapesInView()))) {
        fitDiagram()
    }
}

/** Throw away the preview and go back to the given diagram */
export function revertPreview(targetXml: string) {
    const followed = previewBase !== null && followPreview
    previewBase = null
    withoutUndo(() => replace(targetXml))
    // An empty page again (the drawing was stopped or failed): back to
    // 100% in the middle, where the preview's fits took the view from
    if (isEmptyModel()) {
        graph()?.zoomTo(1)
        centerEmptyPage()
    } else if (followed && previewFitted) {
        // The preview's fits zoomed or scrolled the view for its drawing
        fitDiagram()
    }
}

/** Forget the preview base (new user turn) without changing the canvas */
export function resetPreview() {
    previewBase = null
}

/** Show the page with this id; false when draw.io has no such page */
export function selectPage(pageId: string): boolean {
    try {
        const page = ui?.getPageById?.(pageId)
        if (!page || typeof ui.selectPage !== "function") return false
        if (ui.currentPage !== page) ui.selectPage(page, true)
        return true
    } catch {
        return false
    }
}

// When the app last fitted the diagram on its own; a canvas resize right
// after (the chat panel sliding in) fits again, unless the user zoomed since
let lastAutoFitAt = 0

// True while fitDiagram runs: its own zoom change is not the user's
let fitting = false

/** The zoom changed: if the user did it, a later resize keeps their view */
function zoomChanged() {
    if (fitting) return
    lastAutoFitAt = 0
    lastOpenedAt = 0
    followPreview = false
}

/** Fit again if the last automatic fit just happened (layout still moving) */
export function refitIfRecent(windowMs = 1500) {
    if (Date.now() - lastOpenedAt < windowMs) {
        placeOpenedDiagram()
        return true
    }
    if (Date.now() - lastAutoFitAt < windowMs) {
        fitDiagram()
        return true
    }
    return false
}

// Room around a fitted diagram (half of this on each side)
const FIT_BORDER = 128

// When a diagram was last opened; the chat panel sliding in right after
// places it again for the canvas's final width
let lastOpenedAt = 0

/** A diagram just opened comes into view; an empty page keeps the view */
export function fitOpenedDiagram() {
    if (!graph() || isEmptyModel()) return
    lastOpenedAt = Date.now()
    placeOpenedDiagram()
}

// As draw.io opens a file: the page in the middle. Shapes that still reach
// out of view (off the page, or a page wider than the canvas) are fitted
function placeOpenedDiagram() {
    const g = graph()
    if (!g) return
    fitting = true
    try {
        ui?.resetScrollbars?.()
    } catch {
        // ignore
    } finally {
        fitting = false
    }
    if (!shapesInView()) fitDiagram()
}

/** Every shape is inside the visible part of the canvas */
function shapesInView(): boolean {
    // (an empty page's bounds are a point at its corner, in view or not)
    if (isEmptyModel()) return true
    const g = graph()
    const b = g.getGraphBounds()
    const c = g.container
    const left = b.x - c.scrollLeft
    const top = b.y - c.scrollTop
    return (
        left >= 0 &&
        top >= 0 &&
        left + b.width <= c.clientWidth &&
        top + b.height <= c.clientHeight
    )
}

/** Fit the shapes (not the whole page) into the canvas, at most at 100% */
function fitDiagram() {
    const g = graph()
    if (!g) return
    fitting = true
    try {
        const b = g.getGraphBounds()
        const { scale, translate } = g.view
        if (b && b.width > 0 && b.height > 0 && win?.mxRectangle) {
            const model = new win.mxRectangle(
                b.x / scale - translate.x,
                b.y / scale - translate.y,
                b.width / scale,
                b.height / scale,
            )
            g.fitWindow(model, FIT_BORDER, 1)
        } else if (ui?.actions?.get?.("fitWindow")) {
            ui.actions.get("fitWindow").funct()
            if (g.view.scale > 1) g.zoomTo(1, true)
        }
    } catch {
        // ignore
    } finally {
        fitting = false
    }
    // After the zoom events of the fit itself
    lastAutoFitAt = Date.now()
}

/** The canvas changed width: keep what was in the middle in the middle */
export function keepCenter(oldWidth: number, newWidth: number) {
    const container = graph()?.container
    if (!container || !oldWidth || !newWidth) return
    container.scrollLeft += (oldWidth - newWidth) / 2
}

/** An empty page goes to the middle of the canvas; false when it has shapes */
export function centerEmptyPage(): boolean {
    if (!ui || !isEmptyModel() || typeof ui.resetScrollbars !== "function") {
        return false
    }
    try {
        ui.resetScrollbars()
        return true
    } catch {
        return false
    }
}

// ---------------------------------------------------------------------------
// Highlighting what the AI changed
// ---------------------------------------------------------------------------

let highlights: any[] = []
let fadeTimer: ReturnType<typeof setTimeout> | null = null
let offerTimer: ReturnType<typeof setTimeout> | null = null
// An outline waiting for draw.io to draw the cells (highlightChangedCells)
let outlineTimer: ReturnType<typeof setTimeout> | null = null

// The outline stays this long, then fades; the canvas offers to show it
// again for a while after
const OUTLINE_MS = 3000
const FADE_MS = 400
const OFFER_MS = 6000

/**
 * The cells of an outline that faded on its own, while the canvas offers
 * to show it again (null: no offer), and draw.io's drawing area (between
 * its toolbars and panels) in the frame's pixels: its top and middle
 */
export const useFadedOutline = create<{
    ids: string[] | null
    /** The page the outline was on */
    pageId: string | null
    top: number
    middle: number | null
}>(() => ({ ids: null, pageId: null, top: 0, middle: null }))

function removeOutline() {
    if (fadeTimer) clearTimeout(fadeTimer)
    fadeTimer = null
    for (const h of highlights) {
        try {
            h.destroy()
        } catch {
            // ignore
        }
    }
    highlights = []
}

function endOffer() {
    if (offerTimer) clearTimeout(offerTimer)
    offerTimer = null
    if (useFadedOutline.getState().ids) useFadedOutline.setState({ ids: null })
}

/** Ends the outline of what the AI changed (also one still to come), and
 * the offer to show it again */
export function clearHighlights() {
    if (outlineTimer) clearTimeout(outlineTimer)
    outlineTimer = null
    removeOutline()
    endOffer()
}

/** The outline fades out; the canvas then offers to show it again */
function fadeOutline(ids: string[]) {
    for (const h of highlights) {
        const node = h.shape?.node as SVGElement | undefined
        if (!node) continue
        node.style.transition = `opacity ${FADE_MS}ms`
        node.style.opacity = "0"
    }
    fadeTimer = setTimeout(() => {
        removeOutline()
        const area = (
            graph()?.container as HTMLElement | undefined
        )?.getBoundingClientRect()
        useFadedOutline.setState({
            ids,
            pageId: currentPageId(),
            top: area?.top ?? 0,
            middle: area ? area.left + area.width / 2 : null,
        })
        offerTimer = setTimeout(endOffer, OFFER_MS)
    }, FADE_MS)
}

// Outline of changed shapes: dark enough to show on white paper and on
// draw.io's pale fills (yellow ones included)
const HIGHLIGHT_OUTLINE = "#a86b00"

/**
 * Marks changed cells for a few seconds: shapes get a soft halo plus a thin
 * outline, connectors only the outline (a halo would cover their labels and
 * arrows). Drawn over the canvas, never part of the diagram.
 */
export function highlightCells(ids: string[], color: string) {
    clearHighlights()
    const g = graph()
    if (!g || !win?.mxCellHighlight || ids.length === 0) return
    const add = (
        state: any,
        stroke: string,
        width: number,
        opacity: number,
    ) => {
        const h = new win.mxCellHighlight(g, stroke, width)
        h.opacity = opacity
        h.highlight(state)
        highlights.push(h)
    }
    for (const id of ids.slice(0, 200)) {
        const cell = g.model.getCell(id)
        const state = cell ? g.view.getState(cell) : null
        if (!state) continue
        if (!g.model.isEdge(cell)) add(state, color, 8, 18)
        add(state, HIGHLIGHT_OUTLINE, 2, 100)
    }
    if (highlights.length > 0) {
        fadeTimer = setTimeout(() => fadeOutline(ids), OUTLINE_MS)
    }
}

/**
 * Marks the cells an AI change touched in the page's marker color, once
 * draw.io has drawn them (the web app's versions and the MCP shell share
 * it). navigate (Show changes) shows that page first; the automatic outline
 * after a change leaves the user on the page they are on.
 */
export function highlightChangedCells(
    ids: string[],
    pageId?: string | null,
    { navigate = true }: { navigate?: boolean } = {},
) {
    if (ids.length === 0) {
        clearHighlights()
        return
    }
    if (outlineTimer) clearTimeout(outlineTimer)
    // No page id: the first page (as commits and versions name it)
    const page = pageId ?? firstPageId()
    if (navigate && page) selectPage(page)
    // Only on the page the change belongs to: a full load may still be
    // bringing it back (wait a little), the user may have gone to another
    // one (then nothing is drawn, as cell ids repeat across pages)
    let tries = 0
    const draw = () => {
        outlineTimer = null
        if (page && currentPageId() !== page) {
            if (++tries < 15) outlineTimer = setTimeout(draw, 100)
            return
        }
        const marker = getComputedStyle(document.documentElement)
            .getPropertyValue("--marker")
            .trim()
        highlightCells(ids, marker || "#ffd84d")
    }
    outlineTimer = setTimeout(draw, 60)
}

// ---------------------------------------------------------------------------
// Selection
// ---------------------------------------------------------------------------

function cellLabel(cell: any): string {
    const g = graph()
    let text = ""
    try {
        text = g?.convertValueToString(cell) ?? ""
    } catch {
        text = ""
    }
    return plainLabel(text)
}

function readSelection(): SelectedCell[] {
    const g = graph()
    if (!g) return []
    return (g.getSelectionCells() as any[])
        .filter((cell) => cell?.id)
        .map((cell) => ({
            id: String(cell.id),
            label: cellLabel(cell),
            isEdge: !!g.model.isEdge(cell),
        }))
}

/**
 * The selection with what an editing model needs (the MCP's get_selection):
 * the page it is on, each cell's label, an edge's ends, a shape's geometry
 * as the XML has it (relative to its container) and that container. Null
 * without an editor (a cross-origin draw.io).
 */
export function readSelectionDetails(): SelectionAnswer | null {
    const g = graph()
    if (!g) return null
    const page = ui?.currentPage
    const cells = (g.getSelectionCells() as any[])
        .filter((cell) => cell?.id)
        .map((cell) => {
            const info: SelectionAnswer["cells"][number] = {
                id: String(cell.id),
                label: cellLabel(cell),
                edge: !!g.model.isEdge(cell),
            }
            if (info.edge) {
                const source = g.model.getTerminal(cell, true)
                const target = g.model.getTerminal(cell, false)
                if (source?.id) info.source = String(source.id)
                if (target?.id) info.target = String(target.id)
            } else {
                const geo = g.getCellGeometry(cell)
                if (geo) {
                    info.geometry = {
                        x: geo.x,
                        y: geo.y,
                        width: geo.width,
                        height: geo.height,
                    }
                }
            }
            // The container the cell is in; a layer is none (and the
            // default parent is the group the user entered, if any, so it
            // cannot tell the two apart)
            const parent = g.model.getParent(cell)
            if (parent?.id && !g.model.isLayer(parent)) {
                info.parent = String(parent.id)
            }
            return info
        })
    return {
        pageId: page?.getId ? String(page.getId()) : null,
        pageName: page?.getName ? String(page.getName()) : null,
        cells,
    }
}

/**
 * Selects the cells with these ids that the page on the canvas has: what
 * the user had selected before a write replaced the page's cells
 */
export function selectCells(ids: string[]) {
    const g = graph()
    if (!g) return
    const cells = ids.map((id) => g.model.getCell(id)).filter(Boolean)
    if (cells.length > 0) g.setSelectionCells(cells)
}

/**
 * The user is in the middle of something a new document would end: typing
 * a label, or holding the mouse button down on the canvas (a drag, a
 * rubber band)
 */
export function isMidGesture(): boolean {
    const g = graph()
    return !!g && (g.isEditing() || !!g.isMouseDown)
}

/**
 * Takes the label being typed as it is, as a click beside it does; false
 * when none is being typed
 */
export function finishTyping(): boolean {
    const g = graph()
    if (!g?.isEditing()) return false
    g.stopEditing(false)
    return true
}

function readSelectionRect() {
    const g = graph()
    if (!g || g.isSelectionEmpty()) return null
    const cells = g.getSelectionCells()
    const bounds = g.view.getBounds(cells)
    if (!bounds) return null
    const container = g.container as HTMLElement
    const rect = container.getBoundingClientRect()
    return {
        x: rect.left + bounds.x - container.scrollLeft,
        y: rect.top + bounds.y - container.scrollTop,
        width: bounds.width,
        height: bounds.height,
    }
}

// ---------------------------------------------------------------------------
// Keeping the store in sync
// ---------------------------------------------------------------------------

function syncSelectionRect() {
    useCanvasStore.getState().set({ selectionRect: readSelectionRect() })
}

function syncAll() {
    if (!ui) return
    const g = graph()
    // Every change to the diagram comes here (each frame of a streaming
    // preview too), mostly with the selection as it was: the store keeps
    // its array then, so the chat does not render again for it
    const before = useCanvasStore.getState().selection
    const now = readSelection()
    const same =
        now.length === before.length &&
        now.every(
            (cell, i) =>
                cell.id === before[i].id &&
                cell.label === before[i].label &&
                cell.isEdge === before[i].isEdge,
        )
    useCanvasStore.getState().set({
        currentPageId: ui.currentPage?.getId
            ? String(ui.currentPage.getId())
            : null,
        selection: same ? before : now,
        selectionRect: readSelectionRect(),
        isFreehand: !!g?.freehand?.isDrawing?.(),
        isFormatOpen: isFormatPanelOpen(),
    })
}

function isFormatPanelOpen(): boolean {
    try {
        if (typeof ui.isFormatPanelVisible === "function") {
            return !!ui.isFormatPanelVisible()
        }
        return (ui.formatWidth ?? 0) > 0
    } catch {
        return false
    }
}

function installListeners(): () => void {
    const g = graph()
    if (!g || !win?.mxEvent) return () => {}
    const mxEvent = win.mxEvent
    const cleanups: (() => void)[] = []

    const listen = (source: any, name: string, handler: () => void) => {
        if (!source?.addListener) return
        source.addListener(name, handler)
        cleanups.push(() => source.removeListener(handler))
    }

    // Any user action ends the "what the AI just changed" highlight: a
    // click on the canvas, a selection, another page
    const onSelection = () => {
        clearHighlights()
        syncAll()
    }
    const onScale = () => {
        zoomChanged()
        syncSelectionRect()
    }

    listen(g.getSelectionModel(), mxEvent.CHANGE, onSelection)
    listen(g.model, mxEvent.CHANGE, syncAll)
    // Drawing started or stopped: the "ask AI" button hides meanwhile
    listen(g, "freehandStateChanged", syncAll)
    // The format panel opened or closed (its toolbar button, Ctrl+Shift+P)
    listen(ui, "formatWidthChanged", syncAll)
    listen(g.view, mxEvent.SCALE, onScale)
    listen(g.view, mxEvent.TRANSLATE, syncSelectionRect)
    listen(g.view, mxEvent.SCALE_AND_TRANSLATE, onScale)
    // Another page ends the outline on screen, but not one still to come:
    // a full load that restores the AI's page fires this too
    listen(ui.editor, "pageSelected", () => {
        removeOutline()
        endOffer()
        syncAll()
    })

    // draw.io closes its menus on a press inside its own page only; Escape
    // and a press in the app close them too
    const closeMenus = () => {
        try {
            ui?.hideCurrentMenu?.()
        } catch {
            // ignore
        }
    }
    const onAppKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") closeMenus()
    }
    document.addEventListener("pointerdown", closeMenus, true)
    document.addEventListener("keydown", onAppKeyDown, true)
    cleanups.push(() => {
        document.removeEventListener("pointerdown", closeMenus, true)
        document.removeEventListener("keydown", onAppKeyDown, true)
    })

    // Capture phase, so the app shortcut wins before draw.io's key handler
    const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") closeMenus()
        if (appShortcutHandler?.(event)) {
            event.preventDefault()
            event.stopPropagation()
        }
    }
    const frameDocument = win.document as Document | undefined
    frameDocument?.addEventListener("keydown", onKeyDown, true)
    frameDocument?.addEventListener("keydown", noteCanvasInput, true)
    frameDocument?.addEventListener("pointerdown", noteCanvasInput, true)
    cleanups.push(() => {
        frameDocument?.removeEventListener("keydown", onKeyDown, true)
        frameDocument?.removeEventListener("keydown", noteCanvasInput, true)
        frameDocument?.removeEventListener("pointerdown", noteCanvasInput, true)
    })

    // draw.io adds its menus and dialogs to its body, and the shape picker
    // (from the arrows next to a selection) to the canvas, and removes them
    // when they close: the "ask AI" button over the frame must not cover them
    const body = frameDocument?.body
    const canvas = g.container as HTMLElement | undefined
    if (body && canvas && win.MutationObserver) {
        const syncPopups = () =>
            useCanvasStore.getState().set({
                isDrawioPopupOpen:
                    !!body.querySelector(
                        ":scope > .mxPopupMenu, :scope > .geDialog",
                    ) || !!canvas.querySelector(":scope > .geShapePicker"),
            })
        const observer = new win.MutationObserver(syncPopups)
        observer.observe(body, { childList: true })
        observer.observe(canvas, { childList: true })
        cleanups.push(() => observer.disconnect())
    }

    const container = g.container as HTMLElement | undefined
    container?.addEventListener("scroll", syncSelectionRect, { passive: true })
    container?.addEventListener("pointerdown", clearHighlights, true)
    // A press or the wheel on the canvas: the user looks around, so a
    // streaming preview stops moving the view
    const stopFollowing = () => {
        followPreview = false
    }
    container?.addEventListener("pointerdown", stopFollowing, true)
    container?.addEventListener("wheel", stopFollowing, {
        capture: true,
        passive: true,
    })
    cleanups.push(() => {
        container?.removeEventListener("scroll", syncSelectionRect)
        container?.removeEventListener("pointerdown", clearHighlights, true)
        container?.removeEventListener("pointerdown", stopFollowing, true)
        container?.removeEventListener("wheel", stopFollowing, true)
    })

    return () => {
        for (const cleanup of cleanups) cleanup()
    }
}

/**
 * Finds the EditorUi instance inside a same-origin draw.io iframe.
 *
 * draw.io keeps no global reference to it, so we wrap prototype methods it
 * calls on startup and after every load; the first call hands us `this`.
 * Returns false when the frame is cross-origin.
 */
export function watchForEditorUi(
    frameWindow: Window,
    onFound: (editorUi: EditorUi) => void,
): boolean {
    let w: any
    try {
        w = frameWindow as any
        // Throws for a cross-origin frame
        void w.document
    } catch {
        return false
    }
    const hook = (proto: any, method: string) => {
        if (!proto || typeof proto[method] !== "function") return
        if (proto[method].__naiWrapped) return
        const original = proto[method]
        const wrapped = function (this: any, ...args: any[]) {
            onFound(this)
            return original.apply(this, args)
        }
        ;(wrapped as any).__naiWrapped = true
        proto[method] = wrapped
    }
    hook(w.EditorUi?.prototype, "updateActionStates")
    hook(w.App?.prototype, "fileLoaded")
    hook(w.EditorUi?.prototype, "fileLoaded")
    return true
}
