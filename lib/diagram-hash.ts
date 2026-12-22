// draw.io's #R address format: base64(deflateRaw(encodeURIComponent(xml)))
// after "#R", the same data draw.io itself reads. The part after # never
// reaches the server.

const MAX_HASH = 2_000_000

export async function diagramFromHash(hash: string): Promise<string | null> {
    if (!hash.startsWith("#R") || hash.length > MAX_HASH) return null
    try {
        const binary = atob(decodeURIComponent(hash.slice(2)))
        const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
        const body = new Response(bytes).body
        if (!body) return null
        const stream = body.pipeThrough(new DecompressionStream("deflate-raw"))
        const xml = decodeURIComponent(await new Response(stream).text())
        return xml.trimStart().startsWith("<") ? xml : null
    } catch {
        return null
    }
}

// File name for the opened diagram: its first page name, else "diagram"
export function diagramFileName(xml: string): string {
    const name = xml.match(/<diagram\b[^>]*\bname="([^"]*)"/)?.[1]?.trim()
    const decoded = (name || "diagram")
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&")
    return `${decoded.replace(/[\\/:*?"<>|]/g, "_")}.drawio`
}
