<script lang="ts">
    import { onMount } from "svelte"
    import { drawerTabsData, timers, timerTags, activeTimerTagFilter } from "../../../stores"
    import { getAccess } from "../../../utils/profile"
    import { keysToID, sortByName, sortObject } from "../../helpers/array"
    import NavigationSections from "./NavigationSections.svelte"

    const timersAccess = getAccess("timers")

    $: activeSubTab = $drawerTabsData.timers?.activeSubTab || "all"

    $: timersTagsOnly = Object.values($timers).map((a) => a?.tags || [])
    $: visibleTimerTags = sortObject(sortByName(keysToID($timerTags)), "color").filter((a) => timersAccess[a.id] !== "none")
    $: sortedTimers = visibleTimerTags.map((a) => ({
        ...a,
        label: a.name,
        icon: "tag",
        openTrigger: (id, add) => activeTimerTagFilter.set([...(add ? $activeTimerTagFilter : []), id]),
        count: timersTagsOnly.filter((b) => b.includes(a.id)).length
    }))

    onMount(() => {
        if ($activeTimerTagFilter.length) activeTimerTagFilter.set($activeTimerTagFilter.filter((tagId) => visibleTimerTags.some((tag) => tag.id === tagId)))
    })

    let sections: any[] = []
    $: sections = [
        ...(timersAccess.global === "none"
            ? []
            : [
                  [
                      {
                          id: "all",
                          label: "tabs.timers",
                          icon: "timer",
                          openTrigger: () => activeTimerTagFilter.set([]),
                          submenu: { options: sortedTimers }
                      }
                  ]
              ])
    ]
</script>

<NavigationSections {sections} active={activeSubTab} />
