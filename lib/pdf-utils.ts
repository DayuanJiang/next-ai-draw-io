import { extractText } from "unpdf"

// Maximum characters allowed for extracted text (configurable via env)
const DEFAULT_MAX_EXTRACTED_CHARS = 150000 // 150k chars
export const MAX_EXTRACTED_CHARS =
    Number(process.env.NEXT_PUBLIC_MAX_EXTRACTED_CHARS) ||
    DEFAULT_MAX_EXTRACTED_CHARS

// Text file extensions we support
const TEXT_EXTENSIONS = [
    ".txt",
    ".md",
    ".markdown",
    ".json",
    ".csv",
    ".xml",
    ".svg",
    ".html",
    ".css",
    ".js",
    ".ts",
    ".jsx",
    ".tsx",
    ".py",
    ".java",
    ".c",
    ".cpp",
    ".h",
    ".go",
    ".rs",
    ".yaml",
    ".yml",
    ".toml",
    ".ini",
    ".log",
    ".sh",
    ".bash",
    ".zsh",
]

/**
 * unpdf's PDF.js (since unpdf 1.9) reads Iterator.prototype as it loads.
 * Safari before 18.4 and Chrome before 122 have no Iterator: there every
 * PDF failed with "Iterator is not defined". What all iterators inherit
 * from is in those browsers too; only its name is missing.
 */
export function ensureIterator() {
    if ("Iterator" in globalThis) return
    const iterator = () => {}
    iterator.prototype = Object.getPrototypeOf(
        Object.getPrototypeOf([][Symbol.iterator]()),
    )
    Object.assign(globalThis, { Iterator: iterator })
}

/**
 * Extract text content from a PDF file
 * Uses unpdf library for client-side extraction
 */
export async function extractPdfText(file: File): Promise<string> {
    ensureIterator()
    const buffer = await file.arrayBuffer()
    // Pass raw bytes so unpdf destroys the PDF document when it is done
    const { text } = await extractText(new Uint8Array(buffer), {
        mergePages: true,
    })
    return text as string
}

/**
 * Check if a file is a PDF
 */
export function isPdfFile(file: File): boolean {
    return (
        file.type === "application/pdf" ||
        file.name.toLowerCase().endsWith(".pdf")
    )
}

/**
 * Check if a file is a text file
 */
export function isTextFile(file: File): boolean {
    const name = file.name.toLowerCase()
    return (
        file.type.startsWith("text/") ||
        file.type === "application/json" ||
        TEXT_EXTENSIONS.some((ext) => name.endsWith(ext))
    )
}

/**
 * Extract text content from a text file
 */
export async function extractTextFileContent(file: File): Promise<string> {
    return await file.text()
}
