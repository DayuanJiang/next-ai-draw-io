import { NextResponse } from "next/server"
import { checkAccessCode, rejectCrossSite } from "@/lib/access-code"
import {
    allowPrivateUrls,
    isPrivateUrl,
    redirectGuardedFetch,
} from "@/lib/ssrf-protection"

export const runtime = "nodejs"

function configuredValue(header: string | null, env: string | undefined) {
    return header?.trim() || env?.trim()
}

function parseImageBaseUrl(baseUrl: string): URL | null {
    let value = baseUrl.trim()
    if (/^(?:sk|rk|pk|key)[-_]/i.test(value) || /^bearer\s/i.test(value)) {
        return null
    }
    if (!/^[a-z][a-z\d+.-]*:/i.test(value)) {
        value = `https://${value.replace(/^\/+/, "")}`
    }

    try {
        const url = new URL(value)
        if (url.protocol !== "http:" && url.protocol !== "https:") return null
        url.hash = ""
        return url
    } catch {
        return null
    }
}

function requestFailureDetail(error: unknown): string {
    const details: string[] = []
    let current = error
    for (let depth = 0; depth < 4 && current; depth++) {
        if (typeof current !== "object") break
        const item = current as { code?: unknown; cause?: unknown }
        if (typeof item.code === "string") details.push(item.code)
        current = item.cause
    }
    return [...new Set(details)].join(": ")
}

function imageFromDataUrl(
    value: unknown,
): { blob: Blob; filename: string } | null {
    if (typeof value !== "string") return null
    const match = value.match(
        /^data:(image\/(?:png|jpeg|webp));base64,([a-z\d+/]+={0,2})$/i,
    )
    if (!match) return null
    const bytes = Buffer.from(match[2], "base64")
    if (bytes.length === 0) return null
    return {
        blob: new Blob([bytes], { type: match[1].toLowerCase() }),
        filename: `source.${match[1].split("/")[1].toLowerCase()}`,
    }
}

export async function POST(req: Request) {
    const crossSite = rejectCrossSite(req)
    if (crossSite) return crossSite

    const accessError = checkAccessCode(req)
    if (accessError) return accessError

    let body: unknown
    try {
        body = await req.json()
    } catch {
        return NextResponse.json(
            { error: "Request body must be valid JSON" },
            { status: 400 },
        )
    }

    const {
        prompt,
        size,
        image: legacyImageData,
        images: imageDataList,
    } = (body ?? {}) as {
        prompt?: unknown
        size?: unknown
        image?: unknown
        images?: unknown
    }
    if (typeof prompt !== "string" || !prompt.trim()) {
        return NextResponse.json(
            { error: "prompt must be a non-empty string" },
            { status: 400 },
        )
    }
    if (size !== undefined && typeof size !== "string") {
        return NextResponse.json(
            { error: "size must be a string" },
            { status: 400 },
        )
    }
    if (
        imageDataList !== undefined &&
        (!Array.isArray(imageDataList) || imageDataList.length === 0)
    ) {
        return NextResponse.json(
            { error: "images must be a non-empty array of image data URLs" },
            { status: 400 },
        )
    }
    const imageValues = Array.isArray(imageDataList)
        ? imageDataList
        : legacyImageData === undefined
          ? []
          : [legacyImageData]
    const sourceImages: Array<{ blob: Blob; filename: string }> = []
    for (const imageData of imageValues) {
        const image = imageFromDataUrl(imageData)
        if (!image) {
            return NextResponse.json(
                { error: "images must contain PNG, JPEG or WebP data URLs" },
                { status: 400 },
            )
        }
        sourceImages.push(image)
    }

    const apiKey = configuredValue(
        req.headers.get("x-image-api-key"),
        process.env.IMAGE_API_KEY,
    )
    const baseUrl = configuredValue(
        req.headers.get("x-image-base-url"),
        process.env.IMAGE_BASE_URL,
    )
    const model = configuredValue(
        req.headers.get("x-image-model"),
        process.env.IMAGE_MODEL,
    )

    if (!apiKey || !baseUrl || !model) {
        return NextResponse.json(
            {
                error: "Image generation is not configured. Set the DrawGen settings or IMAGE_API_KEY, IMAGE_BASE_URL and IMAGE_MODEL.",
            },
            { status: 500 },
        )
    }

    const endpoint = parseImageBaseUrl(baseUrl)
    if (!endpoint) {
        return NextResponse.json(
            {
                error: /^(?:sk|rk|pk|key)[-_]|^bearer\s/i.test(baseUrl.trim())
                    ? "x-image-base-url looks like an API key. Put the key in the Image API Key setting and use the provider's base URL here."
                    : "x-image-base-url must be an http(s) URL",
            },
            { status: 400 },
        )
    }
    endpoint.pathname = `${endpoint.pathname.replace(/\/+$/, "")}/${
        sourceImages.length > 0 ? "images/edits" : "images/generations"
    }`

    if (!allowPrivateUrls() && (await isPrivateUrl(endpoint.toString()))) {
        return NextResponse.json({ error: "Invalid base URL" }, { status: 400 })
    }

    let upstream: Response
    try {
        const guardedFetch = redirectGuardedFetch()
        const headers: Record<string, string> = {
            Authorization: `Bearer ${apiKey}`,
        }
        let upstreamBody: BodyInit
        if (sourceImages.length > 0) {
            const form = new FormData()
            form.set("model", model)
            form.set("prompt", prompt.trim())
            if (sourceImages.length === 1) {
                const [image] = sourceImages
                form.set("image", image.blob, image.filename)
            } else {
                for (const image of sourceImages) {
                    form.append("image[]", image.blob, image.filename)
                }
            }
            if (size) form.set("size", size)
            upstreamBody = form
        } else {
            headers["Content-Type"] = "application/json"
            upstreamBody = JSON.stringify({
                model,
                prompt: prompt.trim(),
                ...(size ? { size } : {}),
            })
        }
        upstream = await (guardedFetch ?? fetch)(endpoint.toString(), {
            method: "POST",
            headers,
            body: upstreamBody,
        })
    } catch (error) {
        const detail = requestFailureDetail(error)
        console.warn(
            "[generate-image] Image provider request failed:",
            detail || "unknown network error",
        )
        return NextResponse.json(
            {
                error: detail
                    ? `The image generation request failed: ${detail}`
                    : "The image generation request failed",
            },
            { status: 502 },
        )
    }

    if (!upstream.ok) {
        const contentType = upstream.headers.get("content-type")
        return new Response(upstream.body, {
            status: upstream.status,
            ...(contentType && { headers: { "content-type": contentType } }),
        })
    }

    let result: {
        data?: Array<{ url?: unknown; b64_json?: unknown }>
    } | null
    try {
        result = await upstream.json()
    } catch {
        return NextResponse.json(
            { error: "The image provider returned an invalid response" },
            { status: 502 },
        )
    }

    const generated = result?.data?.[0]
    let image: string | null = null
    if (typeof generated?.url === "string" && generated.url) {
        try {
            image = new URL(generated.url, endpoint).toString()
        } catch {
            image = null
        }
    } else if (typeof generated?.b64_json === "string") {
        image = generated.b64_json
    }

    if (!image) {
        return NextResponse.json(
            { error: "The image provider returned no image" },
            { status: 502 },
        )
    }

    return NextResponse.json({ image })
}
