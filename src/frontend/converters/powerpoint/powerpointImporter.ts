import { get } from "svelte/store"
import { uid } from "uid"
import type { Show, Slide, SlideData } from "../../../types/Show"
import { ShowObj } from "../../classes/Show"
import { checkName } from "../../components/helpers/show"
import { activePopup, alertMessage, drawerTabsData } from "../../stores"
import { translateText } from "../../utils/language"
import { createCategory, setTempShows } from "../importHelpers"
import { PowerPointPackage } from "./PowerPointHelper"

// missing shapes/tables/graphs
// item/line background, some text color incorrect
// extract embedded videos/audio

export function convertPowerpoint(files: any[]) {
    activePopup.set("alert")
    alertMessage.set("popup.importing")

    // use selected category (or Presentation if no specific is selected)
    let categoryId = get(drawerTabsData).shows?.activeSubTab
    if (categoryId === "all" || categoryId === "unlabeled") categoryId = createCategory("presentation", "presentation", { isDefault: true })

    const tempShows: any[] = []

    setTimeout(() => {
        files.forEach(({ name, content }: any) => {
            // console.log("PPT", content)

            let pkg: PowerPointPackage
            try {
                pkg = new PowerPointPackage(content)
            } catch {
                return
            }
            const presentationPart = pkg.getPresentation()
            if (!presentationPart) return

            // load font faces
            const contentPaths = content.contentPaths || {}
            // loadAllFonts(contentPaths)
            const fonts = getAllFontNames(contentPaths)

            const convertedSlides = pkg.getSlides()
            let slides: { [key: string]: Slide } = {}
            let layouts: SlideData[] = []
            let firstSlideId = ""
            const layoutData = { transition: { type: "none", duration: 0, easing: "linear" } as const }

            const addSlide = (slideItems: any[], slideNotes: string, bgColor: string) => {
                const id = uid()
                const isFirst = !firstSlideId

                slides[id] = {
                    group: isFirst ? "." : null,
                    color: null,
                    settings: { color: bgColor || "" },
                    notes: slideNotes,
                    items: slideItems
                }

                if (isFirst) {
                    firstSlideId = id
                    slides[id].children = []
                    layouts.push({ id, ...layoutData, children: {} })
                } else {
                    slides[firstSlideId].children!.push(id)
                    layouts[0].children![id] = layoutData
                }
            }

            convertedSlides.forEach((slide) => {
                if (!slide) return

                const { items, bgColor, notes, itemSpids, itemPosterPaths, animations } = slide

                if (animations && animations.length > 0) {
                    const entranceSpids = new Set(animations.flatMap((step: any) => step.enter))
                    const playOnlySpids = new Set(animations.flatMap((step: any) => step.playOnly || []))

                    const getStepItems = (visibleEntrance: Set<string>, visiblePlay: Set<string>, hiddenByExit: Set<string>) => {
                        const result: any[] = []
                        items.forEach((item: any, i: number) => {
                            const spid = itemSpids[i]
                            if (spid && hiddenByExit.has(spid)) return
                            if (spid && entranceSpids.has(spid) && !visibleEntrance.has(spid)) return
                            if (spid && playOnlySpids.has(spid) && !visiblePlay.has(spid)) {
                                // Show the poster/thumbnail image instead of the video
                                const posterPath = itemPosterPaths?.[i]
                                if (posterPath) result.push({ ...item, src: posterPath })
                                return
                            }
                            result.push(item)
                        })
                        return result
                    }

                    addSlide(getStepItems(new Set(), new Set(), new Set()), notes, bgColor)

                    const visibleEntrance = new Set<string>()
                    const visiblePlay = new Set<string>()
                    const hiddenByExit = new Set<string>()
                    for (const step of animations) {
                        step.enter.forEach((s: string) => visibleEntrance.add(s))
                        step.exit.forEach((s: string) => hiddenByExit.add(s))
                        ;(step.playOnly || []).forEach((s: string) => visiblePlay.add(s))
                        addSlide(getStepItems(visibleEntrance, visiblePlay, hiddenByExit), "", bgColor)
                    }
                } else {
                    addSlide(items, notes, bgColor)
                }
            })

            // create show
            const layoutID = uid()
            const show: Show = new ShowObj(false, categoryId, layoutID, 0, false)
            show.name = checkName(name)
            show.origin = "powerpoint"
            show.settings.customFonts = fonts

            const meta: any = content["docProps/core.xml"]?.["cp:coreProperties"]
            if (meta) {
                show.meta = {
                    title: meta["dc:title"]?.[0] || show.name,
                    artist: meta["dc:creator"]?.[0] || ""
                }
                show.timestamps = {
                    created: new Date(meta["dcterms:created"]?.[0]?._ || 0).getTime(),
                    modified: new Date(meta["dcterms:modified"]?.[0]?._ || 0).getTime(),
                    used: null
                }
            }

            show.slides = slides
            show.layouts = { [layoutID]: { name: translateText("example.default"), notes: "", slides: layouts } }

            tempShows.push({ id: uid(), show })
        })

        setTempShows(tempShows)
    }, 10)
}

function getAllFontNames(contentPaths: Record<string, string>) {
    const fontNames: { name: string; path: string }[] = []
    Object.keys(contentPaths).forEach((key) => {
        if (key.startsWith("ppt/fonts/") && key.endsWith(".fntdata")) {
            const fileName = key.slice(key.lastIndexOf("/") + 1)
            const match = fileName.match(/^(.+?)-?(regular|bold|italic|boldItalic)?\.fntdata$/i)
            if (match) {
                const name = spaceOnUppercase(match[1])
                fontNames.push({ name, path: contentPaths[key] })
            }
        }
    })
    return fontNames
}

function spaceOnUppercase(str: string) {
    // should not have space if there are multiple uppercase in a row (e.g., "PT Sans" not "P T Sans")
    return str.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
}
