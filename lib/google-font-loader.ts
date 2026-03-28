import type { FontFamily, PathSegment, TextSettings, VectorPath } from "./gcode-types"
import opentype from "opentype.js"

// Direct TTF URLs from fonts.gstatic.com (CORS-enabled, no proxy needed).
// These are stable Google Fonts CDN links that opentype.js can parse directly.
const BUILTIN_FONTS: Record<Exclude<FontFamily, "google-font">, { name: string, url: string }> = {
    "sans-serif": {
        name: "Inter",
        url: "https://fonts.gstatic.com/s/inter/v20/UcCO3FwrK3iLTeHuS_nVMrMxCp50SjIw2boKoduKmMEVuLyfAZ9hjZ-Ek-_0ew.ttf",
    },
    "serif": {
        name: "Playfair Display",
        url: "https://fonts.gstatic.com/s/playfairdisplay/v40/nuFvD-vYSZviVYUb_rj3ij__anPXJzDwcbmjWBN2PKdFvXDXbtbK-F2qO0g.ttf",
    },
    "monospace": {
        name: "Roboto Mono",
        url: "https://fonts.gstatic.com/s/robotomono/v31/L0xuDF4xlVMF-BfR8bXMIhJHg45mwgGEFl0_3vq_ROW9AJi8SKQu.ttf",
    },
    "cursive": {
        name: "Dancing Script",
        url: "https://fonts.gstatic.com/s/dancingscript/v29/If2cXTr6YS-zF4S-kcSWSVi_sxjsohD9F50Ruu7BMSo3Sup5hNX6pmRM.ttf",
    },
    "fantasy": {
        name: "Fredoka",
        url: "https://fonts.gstatic.com/s/fredoka/v17/X7nP4b87HvSqjb_WIi2yDCRwoQ_k7367_B-i2yQag0-mac3O8SL8EemPttxNbhku.ttf",
    },
}

// Cache loaded fonts so switching is instant after first load
const fontCache = new Map<string, opentype.Font>()

export async function loadBuiltinFont(family: FontFamily): Promise<{ font: opentype.Font, fontName: string }> {
    if (family === "google-font") {
        throw new Error("Use loadFontFromUrl or loadFontFromFile for custom fonts")
    }

    const entry = BUILTIN_FONTS[family]
    const cached = fontCache.get(entry.url)
    if (cached) {
        return { font: cached, fontName: entry.name }
    }

    const font = await loadFontFromUrl(entry.url)
    return { font, fontName: entry.name }
}

export async function loadFontFromUrl(url: string): Promise<opentype.Font> {
    const cached = fontCache.get(url)
    if (cached)
        return cached

    const response = await fetch(url)
    if (!response.ok) {
        throw new Error("Failed to fetch font file")
    }

    const arrayBuffer = await response.arrayBuffer()
    const font = opentype.parse(arrayBuffer)

    fontCache.set(url, font)
    return font
}

export async function loadFontFromFile(file: File): Promise<opentype.Font> {
    const arrayBuffer = await file.arrayBuffer()
    const font = opentype.parse(arrayBuffer)
    return font
}

export function textToPathsWithOpenType(
    text: string,
    font: opentype.Font,
    fontSize: number,
    textSettings?: TextSettings,
): VectorPath[] {
    const paths: VectorPath[] = []
    const letterSpacing = textSettings?.letterSpacing ?? 1
    const lineSpacing = textSettings?.lineSpacing ?? 1
    const alignment = textSettings?.alignment ?? "left"

    const lines = text.split("\n")
    const baseLineHeight = fontSize * 1.4
    const lineHeight = baseLineHeight * lineSpacing

    // Calculate line widths for alignment
    const lineWidths: number[] = []
    let maxLineWidth = 0

    for (const line of lines) {
        let width = 0
        for (let i = 0; i < line.length; i++) {
            const glyph = font.charToGlyph(line[i])
            const advance = (glyph.advanceWidth || 0) / font.unitsPerEm * fontSize
            width += advance
            if (i < line.length - 1) {
                width += (letterSpacing - 1) * fontSize * 0.3
            }
        }
        lineWidths.push(width)
        maxLineWidth = Math.max(maxLineWidth, width)
    }

    // Process each line
    for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
        const line = lines[lineIndex]
        const lineWidth = lineWidths[lineIndex]
        const yOffset = lineIndex * lineHeight

        let alignmentOffset = 0
        if (alignment === "center") {
            alignmentOffset = (maxLineWidth - lineWidth) / 2
        }
        else if (alignment === "right") {
            alignmentOffset = maxLineWidth - lineWidth
        }

        let xOffset = alignmentOffset

        for (let charIndex = 0; charIndex < line.length; charIndex++) {
            const char = line[charIndex]
            const glyph = font.charToGlyph(char)
            const glyphPath = glyph.getPath(xOffset, yOffset, fontSize)

            let currentPath: PathSegment[] = []

            for (const cmd of glyphPath.commands) {
                switch (cmd.type) {
                    case "M":
                        if (currentPath.length > 0) {
                            paths.push({
                                id: `font-${paths.length}`,
                                segments: currentPath,
                                closed: false,
                            })
                        }
                        currentPath = [{
                            type: "M",
                            points: [{ x: cmd.x!, y: cmd.y! }],
                        }]
                        break

                    case "L":
                        currentPath.push({
                            type: "L",
                            points: [{ x: cmd.x!, y: cmd.y! }],
                        })
                        break

                    case "C":
                        currentPath.push({
                            type: "C",
                            points: [
                                { x: cmd.x1!, y: cmd.y1! },
                                { x: cmd.x2!, y: cmd.y2! },
                                { x: cmd.x!, y: cmd.y! },
                            ],
                        })
                        break

                    case "Q":
                        currentPath.push({
                            type: "Q",
                            points: [
                                { x: cmd.x1!, y: cmd.y1! },
                                { x: cmd.x!, y: cmd.y! },
                            ],
                        })
                        break

                    case "Z":
                        currentPath.push({ type: "Z", points: [] })
                        if (currentPath.length > 0) {
                            paths.push({
                                id: `font-${paths.length}`,
                                segments: currentPath,
                                closed: true,
                            })
                            currentPath = []
                        }
                        break
                }
            }

            if (currentPath.length > 0) {
                paths.push({
                    id: `font-${paths.length}`,
                    segments: currentPath,
                    closed: false,
                })
            }

            const advance = (glyph.advanceWidth || 0) / font.unitsPerEm * fontSize
            xOffset += advance
            if (charIndex < line.length - 1) {
                xOffset += (letterSpacing - 1) * fontSize * 0.3
            }
        }
    }

    return paths
}
