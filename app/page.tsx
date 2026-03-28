"use client"

import type { Font } from "opentype.js"
import type { FontLoadState, GcodeSettings, HatchSettings, InputElement, TransformState, VectorPath, VisualElement } from "@/lib/gcode-types"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { GcodeSidebar } from "@/components/gcode-sidebar"
import { GcodeVisualizer } from "@/components/gcode-visualizer"
import { generateGcode } from "@/lib/gcode-generator"
import { createImageElement, createSvgElement, createTextElement, DEFAULT_HATCH_SETTINGS, DEFAULT_SETTINGS } from "@/lib/gcode-types"
import { loadBuiltinFont, loadFontFromFile, loadFontFromUrl, textToPathsWithOpenType } from "@/lib/google-font-loader"
import { generateHatchFill } from "@/lib/hatch-fill"
import { resizeImageFile, vectorizeImage } from "@/lib/image-vectorizer"
import { getBounds, parseSVG } from "@/lib/svg-parser"

// --- localStorage helpers ---

function loadStorage<T>(key: string, fallback: T): T {
    if (typeof window === "undefined")
        return fallback
    try {
        const v = localStorage.getItem(key)
        return v ? JSON.parse(v) : fallback
    }
    catch {
        return fallback
    }
}

function saveStorage(key: string, value: unknown) {
    try {
        localStorage.setItem(key, JSON.stringify(value))
    }
    catch { /* quota exceeded */ }
}

export default function GcodeConverterPage() {
    const [settings, setSettings] = useState<GcodeSettings>(() =>
        loadStorage("inkstrude-settings", DEFAULT_SETTINGS),
    )
    const [elements, setElements] = useState<InputElement[]>(() =>
        loadStorage("inkstrude-elements", [createTextElement()]),
    )
    const [hatchSettings, setHatchSettings] = useState<HatchSettings>(() =>
        loadStorage("inkstrude-hatch", DEFAULT_HATCH_SETTINGS),
    )

    // Runtime font state per text element (not persisted)
    const [fontLoadStates, setFontLoadStates] = useState<Map<string, FontLoadState>>(new Map())
    const loadedFontsRef = useRef<Map<string, { font: Font, key: string }>>(new Map())

    // Computed text paths per element
    const [textPaths, setTextPaths] = useState<Map<string, VectorPath[]>>(new Map())

    // Computed image paths per element
    const [imagePaths, setImagePaths] = useState<Map<string, VectorPath[]>>(new Map())

    // --- Persist to localStorage ---
    useEffect(() => { saveStorage("inkstrude-settings", settings) }, [settings])
    useEffect(() => { saveStorage("inkstrude-elements", elements) }, [elements])
    useEffect(() => { saveStorage("inkstrude-hatch", hatchSettings) }, [hatchSettings])

    // --- Font loading for text elements ---
    const fontConfigKey = elements
        .filter(el => el.type === "text")
        .map(el => `${el.id}:${el.textFontFamily}:${el.customFontUrl}`)
        .join("|")

    useEffect(() => {
        let cancelled = false
        const textElements = elements.filter(el => el.type === "text")

        async function loadFonts() {
            for (const el of textElements) {
                const cacheKey = el.textFontFamily === "google-font"
                    ? `url:${el.customFontUrl.trim()}`
                    : `builtin:${el.textFontFamily}`

                const existing = loadedFontsRef.current.get(el.id)
                if (existing?.key === cacheKey)
                    continue

                if (el.textFontFamily === "google-font" && !el.customFontUrl.trim()) {
                    loadedFontsRef.current.delete(el.id)
                    if (!cancelled) {
                        setFontLoadStates((prev) => {
                            const next = new Map(prev)
                            next.set(el.id, { fontName: null, loading: false, error: null })
                            return next
                        })
                    }
                    continue
                }

                if (!cancelled) {
                    setFontLoadStates((prev) => {
                        const next = new Map(prev)
                        next.set(el.id, { fontName: null, loading: true, error: null })
                        return next
                    })
                }

                try {
                    let font: Font, fontName: string
                    if (el.textFontFamily === "google-font") {
                        font = await loadFontFromUrl(el.customFontUrl.trim())
                        fontName = font.names?.fontFamily?.en || font.names?.fullName?.en || "Custom Font"
                    }
                    else {
                        const result = await loadBuiltinFont(el.textFontFamily)
                        font = result.font
                        fontName = result.fontName
                    }
                    if (!cancelled) {
                        loadedFontsRef.current.set(el.id, { font, key: cacheKey })
                        setFontLoadStates((prev) => {
                            const next = new Map(prev)
                            next.set(el.id, { fontName, loading: false, error: null })
                            return next
                        })
                    }
                }
                catch (err) {
                    if (!cancelled) {
                        loadedFontsRef.current.delete(el.id)
                        setFontLoadStates((prev) => {
                            const next = new Map(prev)
                            next.set(el.id, {
                                fontName: null,
                                loading: false,
                                error: err instanceof Error ? err.message : "Failed to load font",
                            })
                            return next
                        })
                    }
                }
            }
        }

        const timer = setTimeout(loadFonts, 200)
        return () => { cancelled = true; clearTimeout(timer) }
    }, [fontConfigKey])

    // --- Generate text paths ---
    useEffect(() => {
        const newPaths = new Map<string, VectorPath[]>()
        for (const el of elements) {
            if (el.type !== "text")
                continue
            const entry = loadedFontsRef.current.get(el.id)
            if (entry?.font && el.textContent.trim()) {
                newPaths.set(
                    el.id,
                    textToPathsWithOpenType(el.textContent, entry.font, el.textFontSize, el.textSettings),
                )
            }
            else {
                newPaths.set(el.id, [])
            }
        }
        setTextPaths(newPaths)
    }, [elements, fontLoadStates])

    // --- Parse SVG paths ---
    const svgContentKey = elements
        .filter(el => el.type === "svg")
        .map(el => `${el.id}:${el.svgContent.length}:${el.svgContent.slice(0, 50)}`)
        .join("|")

    const svgPaths = useMemo(() => {
        const result = new Map<string, VectorPath[]>()
        for (const el of elements) {
            if (el.type !== "svg" || !el.svgContent)
                continue
            result.set(el.id, parseSVG(el.svgContent))
        }
        return result
    }, [svgContentKey])

    // --- Process image elements ---
    const imageConfigKey = elements
        .filter(el => el.type === "image")
        .map((el) => {
            const s = el.imageSettings
            return `${el.id}:${el.imageData.length}:${s?.mode}:${s?.threshold}:${s?.blur}:${s?.simplification}:${s?.invert}`
        })
        .join("|")

    useEffect(() => {
        let cancelled = false
        const imageElements = elements.filter(el => el.type === "image" && el.imageData)

        if (imageElements.length === 0) {
            setImagePaths(new Map())
            return
        }

        async function processImages() {
            const newPaths = new Map<string, VectorPath[]>()
            for (const el of imageElements) {
                try {
                    const paths = await vectorizeImage(el.imageData, el.imageSettings)
                    if (cancelled)
                        return
                    newPaths.set(el.id, paths)
                }
                catch {
                    newPaths.set(el.id, [])
                }
            }
            if (!cancelled)
                setImagePaths(newPaths)
        }

        const timer = setTimeout(processImages, 100)
        return () => { cancelled = true; clearTimeout(timer) }
    }, [imageConfigKey])

    // --- Compute visual elements (paths + per-element transforms) ---
    const visualElements: VisualElement[] = useMemo(() => {
        return elements
            .filter(el => el.visible)
            .map((el) => {
                let paths: VectorPath[]
                if (el.type === "svg") {
                    const raw = svgPaths.get(el.id) ?? []
                    paths = hatchSettings.enabled && raw.length > 0
                        ? [...raw, ...generateHatchFill(raw, hatchSettings)]
                        : raw
                }
                else if (el.type === "image") {
                    const raw = imagePaths.get(el.id) ?? []
                    paths = hatchSettings.enabled && raw.length > 0
                        ? [...raw, ...generateHatchFill(raw, hatchSettings)]
                        : raw
                }
                else {
                    paths = textPaths.get(el.id) ?? []
                }
                return { id: el.id, paths, transform: el.transform }
            })
            .filter(el => el.paths.length > 0)
    }, [elements, svgPaths, textPaths, imagePaths, hatchSettings])

    const hasContent = visualElements.length > 0

    // --- Element management callbacks ---

    const handleAddTextElement = useCallback(() => {
        setElements(prev => [...prev, createTextElement()])
    }, [])

    const handleAddImageElement = useCallback(async (file: File) => {
        const dataUrl = await resizeImageFile(file, 800)

        // Get image dimensions for auto-scaling
        const img = document.createElement("img")
        img.src = dataUrl
        await new Promise((resolve) => { img.onload = resolve })

        const margin = 20
        const maxWidth = settings.bedWidth - margin * 2
        const maxHeight = settings.bedHeight - margin * 2
        const scaleX = maxWidth / img.naturalWidth
        const scaleY = maxHeight / img.naturalHeight
        const transform: TransformState = {
            x: margin,
            y: margin,
            scale: Math.min(scaleX, scaleY),
        }

        setElements(prev => [...prev, createImageElement(file.name, dataUrl, transform)])
    }, [settings.bedWidth, settings.bedHeight])

    const handleAddSvgElement = useCallback((content: string, fileName: string) => {
        const paths = parseSVG(content)
        let transform: TransformState = { x: 10, y: 10, scale: 1 }

        if (paths.length > 0) {
            const bounds = getBounds(paths)
            const margin = 20
            const maxWidth = settings.bedWidth - margin * 2
            const maxHeight = settings.bedHeight - margin * 2
            const scaleX = maxWidth / bounds.width
            const scaleY = maxHeight / bounds.height
            transform = { x: margin, y: margin, scale: Math.min(scaleX, scaleY) }
        }

        setElements(prev => [...prev, createSvgElement(fileName, content, transform)])
    }, [settings.bedWidth, settings.bedHeight])

    const handleUpdateElement = useCallback((id: string, updates: Partial<InputElement>) => {
        setElements(prev => prev.map(el => el.id === id ? { ...el, ...updates } : el))
    }, [])

    const handleRemoveElement = useCallback((id: string) => {
        setElements(prev => prev.filter(el => el.id !== id))
        loadedFontsRef.current.delete(id)
        setFontLoadStates((prev) => {
            const next = new Map(prev)
            next.delete(id)
            return next
        })
    }, [])

    const handleElementTransformChange = useCallback((id: string, transform: TransformState) => {
        setElements(prev => prev.map(el => el.id === id ? { ...el, transform } : el))
    }, [])

    const handleFontFileUpload = useCallback(async (elementId: string, file: File) => {
        setFontLoadStates((prev) => {
            const next = new Map(prev)
            next.set(elementId, { fontName: null, loading: true, error: null })
            return next
        })
        try {
            const font = await loadFontFromFile(file)
            const fontName = font.names?.fontFamily?.en || font.names?.fullName?.en || file.name
            loadedFontsRef.current.set(elementId, { font, key: `file:${file.name}` })
            setFontLoadStates((prev) => {
                const next = new Map(prev)
                next.set(elementId, { fontName, loading: false, error: null })
                return next
            })
        }
        catch (err) {
            loadedFontsRef.current.delete(elementId)
            setFontLoadStates((prev) => {
                const next = new Map(prev)
                next.set(elementId, {
                    fontName: null,
                    loading: false,
                    error: err instanceof Error ? err.message : "Failed to load font",
                })
                return next
            })
        }
    }, [])

    const handleDownloadGcode = useCallback(() => {
        if (visualElements.length === 0)
            return

        const gcode = generateGcode(visualElements, settings)
        const blob = new Blob([gcode], { type: "text/plain" })
        const url = URL.createObjectURL(blob)
        const a = document.createElement("a")
        a.href = url
        a.download = "drawing.gcode"
        a.style.display = "none"
        document.body.appendChild(a)
        a.click()
        setTimeout(() => {
            document.body.removeChild(a)
            URL.revokeObjectURL(url)
        }, 100)
    }, [visualElements, settings])

    const [mounted, setMounted] = useState(false)
    useEffect(() => { setMounted(true) }, [])

    if (!mounted) {
        return <div className="flex h-screen overflow-hidden" />
    }

    return (
        <div className="flex h-screen overflow-hidden">
            <GcodeSidebar
                elements={elements}
                onAddTextElement={handleAddTextElement}
                onAddSvgElement={handleAddSvgElement}
                onAddImageElement={handleAddImageElement}
                onUpdateElement={handleUpdateElement}
                onRemoveElement={handleRemoveElement}
                fontLoadStates={fontLoadStates}
                onFontFileUpload={handleFontFileUpload}
                settings={settings}
                onSettingsChange={setSettings}
                hatchSettings={hatchSettings}
                onHatchSettingsChange={setHatchSettings}
                onDownloadGcode={handleDownloadGcode}
                hasContent={hasContent}
            />
            <GcodeVisualizer
                elements={visualElements}
                settings={settings}
                onElementTransformChange={handleElementTransformChange}
            />
        </div>
    )
}
