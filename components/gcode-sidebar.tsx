"use client"

import type { FontFamily, FontLoadState, GcodeSettings, HatchSettings, ImageMode, ImageSettings, InputElement } from "@/lib/gcode-types"
import {
    AlignCenter,
    AlignLeft,
    AlignRight,
    Camera,
    ChevronDown,
    ChevronRight,
    Download,
    Eye,
    EyeOff,
    Image,
    Move3D,
    Plus,
    Ruler,
    Trash2,
    Type,
    Upload,
} from "lucide-react"
import { useCallback, useRef, useState } from "react"
import { InkstrudeLogo } from "@/components/inkstrude-logo"
import { Button } from "@/components/ui/button"
import {
    Field,
    FieldGroup,
    FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Slider } from "@/components/ui/slider"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { DEFAULT_IMAGE_SETTINGS, FONTS } from "@/lib/gcode-types"

interface GcodeSidebarProps {
    elements: InputElement[]
    onAddTextElement: () => void
    onAddSvgElement: (content: string, fileName: string) => void
    onAddImageElement: (file: File) => void
    onUpdateElement: (id: string, updates: Partial<InputElement>) => void
    onRemoveElement: (id: string) => void
    fontLoadStates: Map<string, FontLoadState>
    onFontFileUpload: (elementId: string, file: File) => void
    settings: GcodeSettings
    onSettingsChange: (settings: GcodeSettings) => void
    hatchSettings: HatchSettings
    onHatchSettingsChange: (settings: HatchSettings) => void
    onDownloadGcode: () => void
    hasContent: boolean
}

export function GcodeSidebar({
    elements,
    onAddTextElement,
    onAddSvgElement,
    onAddImageElement,
    onUpdateElement,
    onRemoveElement,
    fontLoadStates,
    onFontFileUpload,
    settings,
    onSettingsChange,
    hatchSettings,
    onHatchSettingsChange,
    onDownloadGcode,
    hasContent,
}: GcodeSidebarProps) {
    const [expandedElements, setExpandedElements] = useState<Set<string>>(() =>
        new Set(elements.length > 0 ? [elements[0].id] : []),
    )
    const svgInputRef = useRef<HTMLInputElement>(null)
    const imageInputRef = useRef<HTMLInputElement>(null)

    const toggleExpand = (id: string) => {
        setExpandedElements((prev) => {
            const next = new Set(prev)
            if (next.has(id))
                next.delete(id)
            else next.add(id)
            return next
        })
    }

    const handleSvgFileAdd = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        if (file && file.type === "image/svg+xml") {
            const reader = new FileReader()
            reader.onload = (event) => {
                const content = event.target?.result as string
                onAddSvgElement(content, file.name)
            }
            reader.readAsText(file)
        }
        e.target.value = ""
    }, [onAddSvgElement])

    const handleSvgFileReplace = useCallback((elementId: string, e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        if (file && file.type === "image/svg+xml") {
            const reader = new FileReader()
            reader.onload = (event) => {
                const content = event.target?.result as string
                onUpdateElement(elementId, { svgContent: content, name: file.name })
            }
            reader.readAsText(file)
        }
        e.target.value = ""
    }, [onUpdateElement])

    const handleImageFileAdd = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        if (file && file.type.startsWith("image/")) {
            onAddImageElement(file)
        }
        e.target.value = ""
    }, [onAddImageElement])

    const updateSetting = <K extends keyof GcodeSettings>(
        key: K,
        value: GcodeSettings[K],
    ) => {
        onSettingsChange({ ...settings, [key]: value })
    }

    const hasSvgElements = elements.some(el => el.type === "svg")
    const hasImageElements = elements.some(el => el.type === "image")

    return (
        <aside className="flex h-full w-80 shrink-0 flex-col border-r border-border bg-card">
            <div className="flex shrink-0 items-center gap-2.5 border-b border-border px-4 py-3">
                <InkstrudeLogo className="size-7" />
                <h1 className="text-lg font-bold tracking-tight text-foreground">Inkstrude</h1>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="flex flex-col gap-6 p-4">
                    {/* Elements Section */}
                    <section>
                        <h2 className="mb-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                            Elements
                        </h2>

                        {/* Add buttons */}
                        <div className="mb-3 flex flex-wrap gap-2">
                            <Button
                                variant="outline"
                                size="sm"
                                className="flex-1 gap-1.5"
                                onClick={onAddTextElement}
                            >
                                <Plus className="size-3" />
                                <Type className="size-3.5" />
                                Text
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                className="flex-1 gap-1.5"
                                onClick={() => svgInputRef.current?.click()}
                            >
                                <Plus className="size-3" />
                                <Image className="size-3.5" />
                                SVG
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                className="flex-1 gap-1.5"
                                onClick={() => imageInputRef.current?.click()}
                            >
                                <Plus className="size-3" />
                                <Camera className="size-3.5" />
                                Image
                                <span className="rounded bg-primary/15 px-1 py-0.5 text-[9px] font-semibold leading-none text-primary">BETA</span>
                            </Button>
                            <input
                                ref={svgInputRef}
                                type="file"
                                accept=".svg,image/svg+xml"
                                className="hidden"
                                onChange={handleSvgFileAdd}
                            />
                            <input
                                ref={imageInputRef}
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                className="hidden"
                                onChange={handleImageFileAdd}
                            />
                        </div>

                        {/* Element list */}
                        <div className="flex flex-col gap-2">
                            {elements.map((el) => {
                                const expanded = expandedElements.has(el.id)
                                const fontState = fontLoadStates.get(el.id)
                                const displayName = el.type === "text"
                                    ? (el.textContent.trim().slice(0, 24) || "Empty text")
                                    : el.name

                                return (
                                    <div
                                        key={el.id}
                                        className="overflow-hidden rounded-md border border-border"
                                    >
                                        {/* Element header */}
                                        <div
                                            className="flex cursor-pointer items-center gap-2 bg-muted/30 px-2.5 py-1.5 transition-colors hover:bg-muted/50"
                                            onClick={() => toggleExpand(el.id)}
                                        >
                                            {expanded
                                                ? <ChevronDown className="size-3 text-muted-foreground" />
                                                : <ChevronRight className="size-3 text-muted-foreground" />}
                                            {el.type === "svg"
                                                ? <Image className="size-3.5 text-muted-foreground" />
                                                : el.type === "image"
                                                    ? <Camera className="size-3.5 text-muted-foreground" />
                                                    : <Type className="size-3.5 text-muted-foreground" />}
                                            <span className="flex-1 truncate text-xs font-medium">
                                                {displayName}
                                            </span>
                                            <Button
                                                variant="ghost"
                                                size="icon-sm"
                                                className="size-6"
                                                onClick={(e) => {
                                                    e.stopPropagation()
                                                    onUpdateElement(el.id, { visible: !el.visible })
                                                }}
                                            >
                                                {el.visible
                                                    ? <Eye className="size-3" />
                                                    : <EyeOff className="size-3 text-muted-foreground" />}
                                            </Button>
                                            <Button
                                                variant="ghost"
                                                size="icon-sm"
                                                className="size-6 text-muted-foreground hover:text-destructive"
                                                onClick={(e) => {
                                                    e.stopPropagation()
                                                    onRemoveElement(el.id)
                                                }}
                                            >
                                                <Trash2 className="size-3" />
                                            </Button>
                                        </div>

                                        {/* Element body (expanded) */}
                                        {expanded && (
                                            <div className="border-t border-border px-2.5 py-2.5">
                                                {el.type === "text"
                                                    ? (
                                                            <TextElementSettings
                                                                element={el}
                                                                fontState={fontState}
                                                                onUpdate={updates => onUpdateElement(el.id, updates)}
                                                                onFontFileUpload={file => onFontFileUpload(el.id, file)}
                                                            />
                                                        )
                                                    : el.type === "image"
                                                        ? (
                                                                <ImageElementSettings
                                                                    element={el}
                                                                    onUpdate={updates => onUpdateElement(el.id, updates)}
                                                                />
                                                            )
                                                        : (
                                                                <SvgElementSettings
                                                                    element={el}
                                                                    onReplace={e => handleSvgFileReplace(el.id, e)}
                                                                />
                                                            )}
                                            </div>
                                        )}
                                    </div>
                                )
                            })}

                            {elements.length === 0 && (
                                <p className="py-4 text-center text-xs text-muted-foreground">
                                    No elements. Add text, SVG, or image.
                                </p>
                            )}
                        </div>
                    </section>

                    {/* Hatch Fill (global, shown when SVG or image elements exist) */}
                    {(hasSvgElements || hasImageElements) && (
                        <>
                            <Separator />
                            <section>
                                <h2 className="mb-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                                    Hatch Fill
                                </h2>
                                <FieldGroup>
                                    <Field>
                                        <div className="flex items-center justify-between">
                                            <FieldLabel>Enabled</FieldLabel>
                                            <Switch
                                                checked={hatchSettings.enabled}
                                                onCheckedChange={checked =>
                                                    onHatchSettingsChange({ ...hatchSettings, enabled: checked })}
                                            />
                                        </div>
                                    </Field>
                                    {hatchSettings.enabled && (
                                        <>
                                            <Field>
                                                <FieldLabel>
                                                    Spacing:
                                                    {hatchSettings.spacing.toFixed(1)}
                                                    mm
                                                </FieldLabel>
                                                <Slider
                                                    value={[hatchSettings.spacing]}
                                                    onValueChange={([v]) =>
                                                        onHatchSettingsChange({ ...hatchSettings, spacing: v })}
                                                    min={0.1}
                                                    max={5}
                                                    step={0.1}
                                                />
                                            </Field>
                                            <Field>
                                                <FieldLabel>
                                                    Angle:
                                                    {hatchSettings.angle}
                                                    &deg;
                                                </FieldLabel>
                                                <Slider
                                                    value={[hatchSettings.angle]}
                                                    onValueChange={([v]) =>
                                                        onHatchSettingsChange({ ...hatchSettings, angle: v })}
                                                    min={0}
                                                    max={180}
                                                    step={1}
                                                />
                                            </Field>
                                            <Field>
                                                <div className="flex items-center justify-between">
                                                    <FieldLabel>Cross Hatch</FieldLabel>
                                                    <Switch
                                                        checked={hatchSettings.crossHatch}
                                                        onCheckedChange={checked =>
                                                            onHatchSettingsChange({ ...hatchSettings, crossHatch: checked })}
                                                    />
                                                </div>
                                            </Field>
                                        </>
                                    )}
                                </FieldGroup>
                            </section>
                        </>
                    )}

                    <Separator />

                    {/* Bed Settings */}
                    <section>
                        <h2 className="mb-3 flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                            <Ruler className="size-3.5" />
                            Bed Settings
                        </h2>
                        <FieldGroup>
                            <div className="flex gap-3">
                                <Field>
                                    <FieldLabel>Width (mm)</FieldLabel>
                                    <Input
                                        type="number"
                                        value={settings.bedWidth}
                                        onChange={e => updateSetting("bedWidth", Number(e.target.value))}
                                        className="bg-input"
                                        min={1}
                                    />
                                </Field>
                                <Field>
                                    <FieldLabel>Height (mm)</FieldLabel>
                                    <Input
                                        type="number"
                                        value={settings.bedHeight}
                                        onChange={e => updateSetting("bedHeight", Number(e.target.value))}
                                        className="bg-input"
                                        min={1}
                                    />
                                </Field>
                            </div>
                        </FieldGroup>
                    </section>

                    <Separator />

                    {/* Pen Offset */}
                    <section>
                        <h2 className="mb-3 flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                            <Move3D className="size-3.5" />
                            Pen Offset
                        </h2>
                        <FieldGroup>
                            <div className="flex gap-2">
                                <Field>
                                    <FieldLabel>X (mm)</FieldLabel>
                                    <Input
                                        type="number"
                                        value={settings.penOffsetX}
                                        onChange={e => updateSetting("penOffsetX", Number(e.target.value))}
                                        className="bg-input"
                                        step={0.1}
                                    />
                                </Field>
                                <Field>
                                    <FieldLabel>Y (mm)</FieldLabel>
                                    <Input
                                        type="number"
                                        value={settings.penOffsetY}
                                        onChange={e => updateSetting("penOffsetY", Number(e.target.value))}
                                        className="bg-input"
                                        step={0.1}
                                    />
                                </Field>
                                <Field>
                                    <FieldLabel>Z (mm)</FieldLabel>
                                    <Input
                                        type="number"
                                        value={settings.penOffsetZ}
                                        onChange={e => updateSetting("penOffsetZ", Math.min(0, Number(e.target.value)))}
                                        className="bg-input"
                                        max={0}
                                        step={0.1}
                                    />
                                </Field>
                            </div>
                            <Field>
                                <FieldLabel>
                                    Pen Lift Distance:
                                    {settings.penLiftDistance}
                                    mm
                                </FieldLabel>
                                <Slider
                                    value={[settings.penLiftDistance]}
                                    onValueChange={([v]) => updateSetting("penLiftDistance", v)}
                                    min={0.5}
                                    max={10}
                                    step={0.1}
                                />
                            </Field>
                        </FieldGroup>
                    </section>

                    <Separator />

                    {/* Feed Rates */}
                    <section>
                        <h2 className="mb-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                            Feed Rates
                        </h2>
                        <FieldGroup>
                            <Field>
                                <FieldLabel>
                                    Draw Speed:
                                    {settings.feedRate}
                                    {" "}
                                    mm/min
                                </FieldLabel>
                                <Slider
                                    value={[settings.feedRate]}
                                    onValueChange={([v]) => updateSetting("feedRate", v)}
                                    min={100}
                                    max={5000}
                                    step={50}
                                />
                            </Field>
                            <Field>
                                <FieldLabel>
                                    Travel Speed:
                                    {settings.travelFeedRate}
                                    {" "}
                                    mm/min
                                </FieldLabel>
                                <Slider
                                    value={[settings.travelFeedRate]}
                                    onValueChange={([v]) => updateSetting("travelFeedRate", v)}
                                    min={500}
                                    max={10000}
                                    step={100}
                                />
                            </Field>
                        </FieldGroup>
                    </section>
                </div>
            </div>

            <div className="shrink-0 border-t border-border p-4">
                <Button
                    onClick={onDownloadGcode}
                    disabled={!hasContent || undefined}
                    className="w-full gap-2"
                    size="lg"
                >
                    <Download className="size-4" />
                    Download G-code
                </Button>
            </div>
        </aside>
    )
}

// --- Sub-components for element settings ---

function TextElementSettings({
    element,
    fontState,
    onUpdate,
    onFontFileUpload,
}: {
    element: InputElement
    fontState: FontLoadState | undefined
    onUpdate: (updates: Partial<InputElement>) => void
    onFontFileUpload: (file: File) => void
}) {
    return (
        <FieldGroup>
            <Field>
                <FieldLabel>Text Content</FieldLabel>
                <Textarea
                    placeholder="Enter text to convert..."
                    value={element.textContent}
                    onChange={e => onUpdate({ textContent: e.target.value })}
                    className="min-h-20 resize-none bg-input"
                />
            </Field>
            <Field>
                <FieldLabel>Font</FieldLabel>
                <Select
                    value={element.textFontFamily}
                    onValueChange={v => onUpdate({ textFontFamily: v as FontFamily })}
                >
                    <SelectTrigger className="w-full bg-input">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        {FONTS.map(font => (
                            <SelectItem key={font.value} value={font.value}>
                                {font.label}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </Field>
            {element.textFontFamily === "google-font" && (
                <>
                    <Field>
                        <FieldLabel>Font File URL (.ttf, .otf, .woff)</FieldLabel>
                        <Input
                            type="url"
                            placeholder="https://example.com/font.ttf"
                            value={element.customFontUrl}
                            onChange={e => onUpdate({ customFontUrl: e.target.value })}
                            className="bg-input text-xs"
                        />
                    </Field>
                    <Field>
                        <FieldLabel>Or Upload Font File</FieldLabel>
                        <Input
                            type="file"
                            accept=".ttf,.otf,.woff,font/ttf,font/otf,font/woff,application/font-woff"
                            onChange={(e) => {
                                const file = e.target.files?.[0]
                                if (file)
                                    onFontFileUpload(file)
                            }}
                            className="bg-input text-xs"
                        />
                    </Field>
                </>
            )}
            {fontState?.loading && (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Spinner className="size-3" />
                    Loading font...
                </div>
            )}
            {fontState?.error && (
                <p className="text-xs text-destructive">{fontState.error}</p>
            )}
            {fontState?.fontName && !fontState.loading && (
                <p className="text-xs text-primary">
                    Loaded:
                    {" "}
                    {fontState.fontName}
                </p>
            )}
            <Field>
                <FieldLabel>
                    Font Size:
                    {element.textFontSize}
                    mm
                </FieldLabel>
                <Slider
                    value={[element.textFontSize]}
                    onValueChange={([v]) => onUpdate({ textFontSize: v })}
                    min={2}
                    max={50}
                    step={1}
                />
            </Field>
            <Field>
                <FieldLabel>
                    Letter Spacing:
                    {element.textSettings.letterSpacing.toFixed(1)}
                    x
                </FieldLabel>
                <Slider
                    value={[element.textSettings.letterSpacing]}
                    onValueChange={([v]) =>
                        onUpdate({ textSettings: { ...element.textSettings, letterSpacing: v } })}
                    min={0.5}
                    max={3}
                    step={0.1}
                />
            </Field>
            <Field>
                <FieldLabel>
                    Line Spacing:
                    {element.textSettings.lineSpacing.toFixed(1)}
                    x
                </FieldLabel>
                <Slider
                    value={[element.textSettings.lineSpacing]}
                    onValueChange={([v]) =>
                        onUpdate({ textSettings: { ...element.textSettings, lineSpacing: v } })}
                    min={0.5}
                    max={3}
                    step={0.1}
                />
            </Field>
            <Field>
                <FieldLabel>Text Alignment</FieldLabel>
                <div className="flex gap-1">
                    {(["left", "center", "right"] as const).map(align => (
                        <Button
                            key={align}
                            variant={element.textSettings.alignment === align ? "default" : "outline"}
                            size="sm"
                            onClick={() =>
                                onUpdate({ textSettings: { ...element.textSettings, alignment: align } })}
                            className="flex-1"
                        >
                            {align === "left" && <AlignLeft className="size-4" />}
                            {align === "center" && <AlignCenter className="size-4" />}
                            {align === "right" && <AlignRight className="size-4" />}
                        </Button>
                    ))}
                </div>
            </Field>
        </FieldGroup>
    )
}

function SvgElementSettings({
    element,
    onReplace,
}: {
    element: InputElement
    onReplace: (e: React.ChangeEvent<HTMLInputElement>) => void
}) {
    return (
        <FieldGroup>
            {element.svgContent
                ? (
                        <div className="flex items-center gap-2">
                            <Image className="size-4 text-primary" />
                            <span className="flex-1 truncate text-xs text-primary">{element.name}</span>
                        </div>
                    )
                : (
                        <p className="text-xs text-muted-foreground">No file loaded</p>
                    )}
            <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-md border-2 border-dashed border-border bg-muted/30 py-4 transition-colors hover:border-primary hover:bg-muted/50">
                <Upload className="size-5 text-muted-foreground" />
                <span className="text-xs text-muted-foreground">
                    {element.svgContent ? "Replace SVG" : "Upload SVG"}
                </span>
                <input
                    type="file"
                    accept=".svg,image/svg+xml"
                    className="hidden"
                    onChange={onReplace}
                />
            </label>
        </FieldGroup>
    )
}

function ImageElementSettings({
    element,
    onUpdate,
}: {
    element: InputElement
    onUpdate: (updates: Partial<InputElement>) => void
}) {
    const s = element.imageSettings ?? DEFAULT_IMAGE_SETTINGS

    const updateImageSetting = <K extends keyof ImageSettings>(key: K, value: ImageSettings[K]) => {
        onUpdate({ imageSettings: { ...s, [key]: value } })
    }

    return (
        <FieldGroup>
            {element.imageData
                ? (
                        <div className="overflow-hidden rounded border border-border bg-white">
                            <img src={element.imageData} alt="Source" className="max-h-28 w-full object-contain" />
                        </div>
                    )
                : (
                        <p className="text-xs text-muted-foreground">No image loaded</p>
                    )}

            <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-md border-2 border-dashed border-border bg-muted/30 py-4 transition-colors hover:border-primary hover:bg-muted/50">
                <Upload className="size-5 text-muted-foreground" />
                <span className="text-xs text-muted-foreground">
                    {element.imageData ? "Replace Image" : "Upload Image"}
                </span>
                <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                        const file = e.target.files?.[0]
                        if (file) {
                            const reader = new FileReader()
                            reader.onload = (event) => {
                                onUpdate({ imageData: event.target?.result as string, name: file.name })
                            }
                            reader.readAsDataURL(file)
                        }
                        e.target.value = ""
                    }}
                />
            </label>

            <Field>
                <FieldLabel>Mode</FieldLabel>
                <Select
                    value={s.mode}
                    onValueChange={v => updateImageSetting("mode", v as ImageMode)}
                >
                    <SelectTrigger>
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="silhouette">
                            <div>
                                <div className="font-medium">Silhouette</div>
                                <div className="text-[10px] text-muted-foreground">Bold shapes, outlines</div>
                            </div>
                        </SelectItem>
                        <SelectItem value="line-art">
                            <div>
                                <div className="font-medium">Line Art</div>
                                <div className="text-[10px] text-muted-foreground">Drawings, logos</div>
                            </div>
                        </SelectItem>
                        <SelectItem value="sketch">
                            <div>
                                <div className="font-medium">Sketch</div>
                                <div className="text-[10px] text-muted-foreground">Photos, more detail</div>
                            </div>
                        </SelectItem>
                    </SelectContent>
                </Select>
            </Field>

            <Field>
                <FieldLabel>
                    Threshold (
                    {s.threshold}
                    )
                </FieldLabel>
                <Slider
                    min={1}
                    max={254}
                    step={1}
                    value={[s.threshold]}
                    onValueChange={([v]) => updateImageSetting("threshold", v)}
                />
            </Field>

            <Field>
                <FieldLabel>
                    Smoothing (
                    {s.blur}
                    )
                </FieldLabel>
                <Slider
                    min={0}
                    max={5}
                    step={1}
                    value={[s.blur]}
                    onValueChange={([v]) => updateImageSetting("blur", v)}
                />
            </Field>

            <Field>
                <FieldLabel>
                    Simplification (
                    {s.simplification}
                    )
                </FieldLabel>
                <Slider
                    min={0.5}
                    max={10}
                    step={0.5}
                    value={[s.simplification]}
                    onValueChange={([v]) => updateImageSetting("simplification", v)}
                />
            </Field>

            <Field>
                <div className="flex items-center justify-between">
                    <FieldLabel>Invert</FieldLabel>
                    <Switch
                        checked={s.invert}
                        onCheckedChange={v => updateImageSetting("invert", v)}
                    />
                </div>
            </Field>
        </FieldGroup>
    )
}
