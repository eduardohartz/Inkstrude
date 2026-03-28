export interface Point {
    x: number
    y: number
}

export interface PathSegment {
    type: "M" | "L" | "C" | "Q" | "Z"
    points: Point[]
}

export interface VectorPath {
    id: string
    segments: PathSegment[]
    closed: boolean
}

export interface GcodeSettings {
    bedWidth: number
    bedHeight: number
    penOffsetX: number
    penOffsetY: number
    penOffsetZ: number
    penLiftDistance: number
    feedRate: number
    travelFeedRate: number
    scale: number
    originX: number
    originY: number
}

export interface TransformState {
    x: number
    y: number
    scale: number
}

export const DEFAULT_SETTINGS: GcodeSettings = {
    bedWidth: 200,
    bedHeight: 200,
    penOffsetX: 0,
    penOffsetY: 0,
    penOffsetZ: 0,
    penLiftDistance: 3,
    feedRate: 1000,
    travelFeedRate: 3000,
    scale: 1,
    originX: 0,
    originY: 0,
}

export const FONTS = [
    { value: "sans-serif", label: "Sans Serif (Inter)" },
    { value: "serif", label: "Serif (Playfair Display)" },
    { value: "monospace", label: "Monospace (Roboto Mono)" },
    { value: "cursive", label: "Cursive (Dancing Script)" },
    { value: "fantasy", label: "Fantasy (Fredoka)" },
    { value: "google-font", label: "Custom Font..." },
] as const

export type FontFamily = typeof FONTS[number]["value"]

export interface FontState {
    customFontUrl: string // URL to a .ttf/.otf/.woff font file
    fontName: string | null // name of the currently loaded font
    loading: boolean
    error: string | null
}

export interface HatchSettings {
    enabled: boolean
    spacing: number // mm between hatch lines
    angle: number // degrees
    crossHatch: boolean // add perpendicular lines too
}

export const DEFAULT_HATCH_SETTINGS: HatchSettings = {
    enabled: true,
    spacing: 1,
    angle: 45,
    crossHatch: false,
}

export type ImageMode = "line-art" | "silhouette" | "sketch"

export interface ImageSettings {
    mode: ImageMode
    threshold: number // 0-255
    blur: number // 0-5
    simplification: number // 0.5-10
    invert: boolean
}

export const DEFAULT_IMAGE_SETTINGS: ImageSettings = {
    mode: "silhouette",
    threshold: 128,
    blur: 1,
    simplification: 2,
    invert: false,
}

export type TextAlignment = "left" | "center" | "right"

export interface TextSettings {
    letterSpacing: number // multiplier, 1 = normal
    lineSpacing: number // multiplier, 1 = normal (1.4x font size)
    alignment: TextAlignment
}

export const DEFAULT_TEXT_SETTINGS: TextSettings = {
    letterSpacing: 1,
    lineSpacing: 1,
    alignment: "left",
}

// --- Multi-element input system ---

export interface InputElement {
    id: string
    type: "svg" | "text" | "image"
    name: string
    visible: boolean
    transform: TransformState
    // SVG-specific
    svgContent: string
    // Text-specific
    textContent: string
    textFontSize: number
    textFontFamily: FontFamily
    textSettings: TextSettings
    customFontUrl: string
    // Image-specific
    imageData: string
    imageSettings: ImageSettings
}

export interface FontLoadState {
    fontName: string | null
    loading: boolean
    error: string | null
}

// Element passed to visualizer/generator with pre-computed paths
export interface VisualElement {
    id: string
    paths: VectorPath[]
    transform: TransformState
}

let _elementCounter = 0

const _defaultFields = {
    svgContent: "",
    textContent: "",
    textFontSize: 12,
    textFontFamily: "sans-serif" as FontFamily,
    textSettings: { ...DEFAULT_TEXT_SETTINGS },
    customFontUrl: "",
    imageData: "",
    imageSettings: { ...DEFAULT_IMAGE_SETTINGS },
}

export function createTextElement(): InputElement {
    return {
        id: `el-${Date.now()}-${_elementCounter++}`,
        type: "text",
        name: "Text",
        visible: true,
        transform: { x: 10, y: 10, scale: 1 },
        ..._defaultFields,
    }
}

export function createSvgElement(name: string = "SVG", svgContent: string = "", transform?: TransformState): InputElement {
    return {
        id: `el-${Date.now()}-${_elementCounter++}`,
        type: "svg",
        name,
        visible: true,
        transform: transform ?? { x: 10, y: 10, scale: 1 },
        ..._defaultFields,
        svgContent,
    }
}

export function createImageElement(name: string = "Image", imageData: string = "", transform?: TransformState): InputElement {
    return {
        id: `el-${Date.now()}-${_elementCounter++}`,
        type: "image",
        name,
        visible: true,
        transform: transform ?? { x: 10, y: 10, scale: 1 },
        ..._defaultFields,
        imageData,
    }
}
