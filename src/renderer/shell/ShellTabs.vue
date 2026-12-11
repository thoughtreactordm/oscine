<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { shellTabs } from '@renderer/shell/routes'
import { useToolsMenu } from '@renderer/shell/useToolsMenu'
import { usePlaybackStore } from '@renderer/stores/playback'
import { useShellStore } from '@renderer/stores/shell'

/**
 * The tab row, between the title bar and everything that changes.
 *
 * Buttons rather than links: these are panes of one application window, not
 * pages, and `aria-current="page"` on an anchor would claim a navigation that
 * the user never made. The router is still what the row *pushes* to — the route
 * is what survives a reload and what a deep link addresses — but what it reads
 * back is `shell.activeTab`, which the frame mirrors from the route.
 *
 * One direction each way, deliberately. A row that both wrote and read the
 * router would be the second place in the shell that decides which tab is
 * current, and the transition direction already has to be computed from one
 * ordered sequence of tab changes rather than from two.
 */
const router = useRouter()
const shell = useShellStore()
const playback = usePlaybackStore()

/**
 * Now Playing is a transient destination, not a fixed place: it appears while
 * there is a track to look at and stands down when there is not, exactly as the
 * deck does off the same `hasTrack` (G2). The route stays registered either way
 * — hiding the chip is a statement about the row, not about what is reachable —
 * so a deep link or the tick that returns here on a played-through queue still
 * lands, and the chip reappears with the track.
 */
const isTabVisible = (name: string): boolean => name !== 'now-playing' || playback.hasTrack

/**
 * Two groups, split on `trailing`. The primary destinations sit at the left; the
 * library-wide utilities (Stats, Settings) are pushed to the right and fenced
 * off with a divider, so "where in the library am I" and "what do I want to do
 * to the library" read as separate concerns (G1).
 */
const leadingTabs = computed(() =>
  shellTabs.filter((tab) => !tab.trailing && isTabVisible(tab.name))
)
const trailingTabs = computed(() => shellTabs.filter((tab) => tab.trailing))

/**
 * The Tools tab is a split button: the icon goes to the tab as any other does,
 * the chevron beside it opens the title bar's Tools menu — each tool by name and
 * the EQ presets — so a tool is one click from anywhere rather than a tab and a
 * rail away. One builder feeds both menus (`toolsMenu.ts`). The chevron gets a
 * full-height target of its own and a divider between the halves, so it is easy
 * to hit and plainly a second button rather than part of the first.
 */
const toolsMenu = useToolsMenu().items
</script>

<template>
  <nav
    class="tabs-nav flex h-full min-w-0 items-center gap-1 border-b border-default bg-elevated/40 px-2"
    aria-label="Views"
  >
    <!--
      The primary destinations. Their labels are in the slot rather than the
      `label` prop so a container query can drop them when the row is tight (§4):
      the tab shrinks to its icon and stops shoving the trailing utilities off the
      right edge. The tooltip is what the label leaves behind when it goes, so a
      crunched, icon-only row is still legible.
    -->
    <UTooltip v-for="tab in leadingTabs" :key="tab.name" :text="tab.label">
      <UButton
        :icon="tab.icon"
        size="xs"
        variant="ghost"
        :color="shell.activeTab === tab.name ? 'primary' : 'neutral'"
        class="h-full rounded-none border-b-2 px-3 text-sm tracking-wide"
        :class="shell.activeTab === tab.name ? 'border-primary' : 'border-transparent'"
        :ui="{ leadingIcon: shell.activeTab === tab.name ? '' : 'opacity-50' }"
        :aria-pressed="shell.activeTab === tab.name"
        :aria-label="tab.label"
        @click="router.push({ name: tab.name })"
      >
        <span class="tab-label">{{ tab.label }}</span>
      </UButton>
    </UTooltip>

    <!--
      The trailing utilities, right-aligned and set off with a divider. Icon-only
      always (§3): Tools, Stats and Settings are library-wide verbs, not places,
      so they carry the smallest footprint the row allows and lean on the tooltip
      for their name — which is what leaves the leading tabs room to keep theirs.
      Tools alone is a split button; see `toolsMenu` above.
    -->
    <div class="ml-auto flex h-full items-center gap-1 border-l border-default pl-2">
      <template v-for="tab in trailingTabs" :key="tab.name">
        <div v-if="tab.name === 'tools'" class="flex h-full items-stretch">
          <UTooltip :text="tab.label">
            <UButton
              :icon="tab.icon"
              size="xs"
              variant="ghost"
              square
              :color="shell.activeTab === tab.name ? 'primary' : 'neutral'"
              class="h-full rounded-none border-b-2 pr-2 pl-2.5 text-sm tracking-wide"
              :class="shell.activeTab === tab.name ? 'border-primary' : 'border-transparent'"
              :ui="{ leadingIcon: shell.activeTab === tab.name ? '' : 'opacity-50' }"
              :aria-pressed="shell.activeTab === tab.name"
              :aria-label="tab.label"
              @click="router.push({ name: tab.name })"
            />
          </UTooltip>
          <!--
            The seam between the two halves, so the chevron reads as its own
            target rather than as decoration on the icon. Inset top and bottom
            like a toolbar separator; it stops short of the active underline.
          -->
          <span aria-hidden="true" class="my-2.5 shrink-0 border-l border-accented" />
          <UDropdownMenu
            :items="toolsMenu"
            :content="{ align: 'end', sideOffset: 0 }"
            :ui="{ content: 'min-w-52' }"
          >
            <UButton
              icon="i-tabler-chevron-down"
              size="xs"
              variant="ghost"
              :color="shell.activeTab === tab.name ? 'primary' : 'neutral'"
              class="h-full w-7 justify-center rounded-none border-b-2 px-1.5"
              :class="shell.activeTab === tab.name ? 'border-primary' : 'border-transparent'"
              :ui="{ leadingIcon: 'size-3.5 opacity-60' }"
              aria-label="Tools menu"
            />
          </UDropdownMenu>
        </div>
        <UTooltip v-else :text="tab.label">
          <UButton
            :icon="tab.icon"
            size="xs"
            variant="ghost"
            square
            :color="shell.activeTab === tab.name ? 'primary' : 'neutral'"
            class="h-full rounded-none border-b-2 px-2.5 text-sm tracking-wide"
            :class="shell.activeTab === tab.name ? 'border-primary' : 'border-transparent'"
            :ui="{ leadingIcon: shell.activeTab === tab.name ? '' : 'opacity-50' }"
            :aria-pressed="shell.activeTab === tab.name"
            :aria-label="tab.label"
            @click="router.push({ name: tab.name })"
          />
        </UTooltip>
      </template>
    </div>
  </nav>
</template>

<style scoped>
/*
 * The row reacts to its own width, not the viewport's — the same rule the rest of
 * the responsive pass follows. Below the breakpoint the primary tabs shed their
 * labels and stand on their icons and tooltips, so the trailing utilities keep
 * their place instead of being pushed past the right edge.
 */
.tabs-nav {
  container-type: inline-size;
}

@container (max-width: 600px) {
  .tab-label {
    display: none;
  }
}
</style>
