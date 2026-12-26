<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { buildSettingsCatalog, SETTING_ROW_PX } from '@renderer/panels/settings/catalog'
import { visibleRange } from '@renderer/panels/listViewport'
import RebuildCountersAction from '@renderer/panels/settings/RebuildCountersAction.vue'
import RerunOnboardingAction from '@renderer/panels/settings/RerunOnboardingAction.vue'
import ScrobblingAccounts from '@renderer/panels/settings/ScrobblingAccounts.vue'
import AppUpdates from '@renderer/panels/settings/AppUpdates.vue'
import AgentAccessPanel from '@renderer/panels/settings/AgentAccessPanel.vue'
import AudioEqualizerNote from '@renderer/panels/settings/AudioEqualizerNote.vue'
import MeasureReplayGain from '@renderer/panels/settings/MeasureReplayGain.vue'
import ThemeActions from '@renderer/panels/settings/theme/ThemeActions.vue'
import SettingRow from '@renderer/panels/settings/SettingRow.vue'
import { useKeepCurrentTheme } from '@renderer/panels/settings/theme/useKeepCurrentTheme'
import { useSettings } from '@renderer/settings'
import { useSettingsNavStore } from '@renderer/stores/settingsNav'

/**
 * The body of the settings surface: one section's rows, or a query's matches
 * across all of them.
 *
 * Virtualized from its first commit like every other list here. A settings pane
 * looks like the one place the rule could be waived — six categories, a dozen
 * keys — and it is the place where waiving it would be least visible and most
 * expensive later: Interface and Audio each have most of a workstream still to
 * land, and W8-12's token editor is a list of every custom property the theme
 * layer defines. Uniform rows plus `visibleRange` is the whole implementation.
 *
 * The header is furniture: which section, how the query did, and the advanced
 * disclosure. Everything below it is generated.
 */
const nav = useSettingsNavStore()
const settings = useSettings()
const keepCurrentTheme = useKeepCurrentTheme()

const scroller = ref<HTMLElement | null>(null)
const scrollTop = ref(0)
const viewportPx = ref(0)

const changed = computed(() => new Set(settings.changedKeys.value))

const catalog = computed(() =>
  buildSettingsCatalog(undefined, {
    query: nav.query,
    category: nav.category,
    advanced: nav.advanced,
    changed: changed.value,
    changedOnly: nav.changedOnly
  })
)

const section = computed(() =>
  catalog.value.sections.find((entry) => entry.id === catalog.value.category)
)

/**
 * Reverting a section is offered where there is something in it to revert, and
 * only while a section is what is being shown.
 *
 * `section.changed` counts the whole category rather than the drawn rows, so an
 * advanced key hidden behind a shut disclosure still makes the button appear —
 * and pressing it still clears that key. A sweep that silently skipped what the
 * disclosure was hiding would leave the operator convinced they had reset Audio.
 */
const sectionChanged = computed(() => (catalog.value.spanning ? 0 : (section.value?.changed ?? 0)))

async function revertSection(): Promise<void> {
  const id = catalog.value.category
  if (!id) return
  // The one section whose sweep takes something the operator made: their token
  // overrides, which have a row and so are counted, and which take the longest to
  // make again.
  if (id === 'theme' && !(await keepCurrentTheme())) return
  await settings.resetCategory(id)
}

/**
 * W11-7's accounts block, drawn above the Network section's rows.
 *
 * Guarded the way `RebuildCountersAction` is: one section, and hidden the moment
 * a query or the changed filter spans several, because a block about Last.fm
 * sitting above a list of matching audio settings is furniture from the wrong
 * room.
 */
const showScrobbling = computed(() => !catalog.value.spanning && section.value?.id === 'network')

/**
 * W6-6's updater island. Same guard as scrobbling: one section, hidden the
 * moment a query spans several, because a download bar above a list of matching
 * audio keys is furniture from the wrong room.
 */
const showUpdates = computed(() => !catalog.value.spanning && section.value?.id === 'about')

/**
 * W19-4's pointer at the equalizer, drawn above the Audio rows. Same guard as the
 * others: one section, hidden the moment a query spans several. The EQ is not a
 * settings row — it is a Tools surface — so Audio gets a line that says where it
 * went rather than a control that could not do it justice.
 */
const showAudioNote = computed(() => !catalog.value.spanning && section.value?.id === 'audio')
// W25-1's Measure ReplayGain block shares that leading slot — see its component
// on why it sits above the rows rather than among them.

/**
 * W24-2's agent access island: server status, the token, client config and the
 * connected sessions, above the generated toggle, port and capability rows.
 * Same guard as the others.
 */
const showAgentAccess = computed(
  () => !catalog.value.spanning && section.value?.id === 'integrations'
)

/**
 * How tall whatever sits above the rows is, in pixels.
 *
 * The block scrolls with the list rather than pinning under the header — it is
 * content, and a pane whose top third is permanently spent on one account would
 * be a poor trade on a short window. That means it displaces the rows, and
 * `visibleRange` is told about it: the rows are absolutely positioned inside
 * their own container, which the block has already pushed down, so the only
 * thing that needs correcting is which rows the scroll position is asking for.
 * Without this, scrolling past the block would skip the first two rows of the
 * section — the exact bug virtualization is prone to and the exact reason the
 * offset is measured rather than assumed.
 */
const leadingPx = ref(0)
const leading = ref<HTMLElement | null>(null)

/**
 * Observed rather than measured once: the block grows a line when a sign-in
 * fails and loses one when a queue empties, and a height read at mount would be
 * wrong from the first error onwards.
 */
let leadingObserver: ResizeObserver | null = null

watch(leading, (el) => {
  leadingObserver?.disconnect()
  leadingObserver = null
  if (!el) {
    leadingPx.value = 0
    return
  }
  leadingPx.value = el.offsetHeight
  leadingObserver = new ResizeObserver(() => {
    leadingPx.value = el.offsetHeight
  })
  leadingObserver.observe(el)
})

onUnmounted(() => {
  leadingObserver?.disconnect()
  leadingObserver = null
})

const rowWindow = computed(() =>
  visibleRange({
    total: catalog.value.rows.length,
    rowPx: SETTING_ROW_PX,
    viewportPx: viewportPx.value,
    scrollTop: Math.max(0, scrollTop.value - leadingPx.value)
  })
)

const drawn = computed(() =>
  catalog.value.rows.slice(rowWindow.value.first, rowWindow.value.last + 1)
)

function rowTop(index: number): number {
  return (rowWindow.value.first + index) * SETTING_ROW_PX
}

/** Durable keys read their defaults until `settings.getAll` lands. */
const hydrated = computed(() => settings.hydrated.value)

function measure(el: unknown): void {
  scroller.value = el instanceof HTMLElement ? el : null
  if (scroller.value) viewportPx.value = scroller.value.clientHeight
}

function onScroll(): void {
  const el = scroller.value
  if (!el) return
  scrollTop.value = el.scrollTop
  viewportPx.value = el.clientHeight
}

const advancedOpen = computed(() => nav.isAdvancedOpen(catalog.value.category))

function toggleAdvanced(): void {
  if (catalog.value.category) nav.toggleAdvanced(catalog.value.category)
}

/**
 * A reveal lands here.
 *
 * `flush: 'post'` and a tick because the reveal may have changed the section or
 * opened a disclosure, and the row's index is only knowable once the catalog has
 * recomputed. A row already on screen is left where it is — a deep link to
 * something the operator can already see should mark it, not jolt the list — and
 * anything else is centred, so the rows around it come along as context.
 */
watch(
  () => nav.scrollTo,
  async (key) => {
    if (!key) return
    await nextTick()

    const index = catalog.value.rows.findIndex((row) => row.key === key)
    const el = scroller.value
    if (index < 0 || !el) {
      nav.scrolled()
      return
    }

    const top = leadingPx.value + index * SETTING_ROW_PX
    const onScreen = top >= el.scrollTop && top + SETTING_ROW_PX <= el.scrollTop + el.clientHeight
    if (!onScreen) {
      el.scrollTop = Math.max(0, top - el.clientHeight / 2 + SETTING_ROW_PX / 2)
      onScroll()
    }
    nav.scrolled()
  },
  { flush: 'post' }
)
</script>

<template>
  <section class="flex h-full min-h-0 flex-col bg-default" aria-label="Settings">
    <header
      class="flex shrink-0 items-center gap-3 border-b border-default bg-elevated/30 px-4 py-2"
    >
      <div class="flex min-w-0 flex-1 items-center gap-2">
        <UIcon
          v-if="section && !catalog.spanning"
          :name="section.icon"
          class="size-4 shrink-0 text-dimmed"
        />
        <UIcon
          v-else-if="catalog.changedOnly"
          name="i-tabler-filter"
          class="size-4 shrink-0 text-dimmed"
        />
        <h1 class="min-w-0 truncate text-sm font-semibold text-highlighted">
          <template v-if="catalog.filtered">Search results</template>
          <template v-else-if="catalog.changedOnly">Changed from default</template>
          <template v-else>{{ section?.label ?? 'Settings' }}</template>
        </h1>
        <span v-if="catalog.filtered" class="shrink-0 text-[11px] text-dimmed">
          {{ catalog.rows.length }}
          {{ catalog.rows.length === 1 ? 'setting matches' : 'settings match' }}
          “{{ nav.query.trim() }}”
        </span>
        <span v-else-if="catalog.changedOnly" class="shrink-0 text-[11px] text-dimmed">
          {{ catalog.rows.length }}
          {{ catalog.rows.length === 1 ? 'setting differs' : 'settings differ' }}
          from what Oscine ships with
        </span>
      </div>

      <!--
        The Library section's two actions that are not settings. Here rather than
        as generated rows because neither has a stored value to be a row of —
        see the components. Hidden while a query or the changed filter spans
        sections, like everything else in this header that is about one section.
      -->
      <template v-if="!catalog.spanning && section?.id === 'library'">
        <RerunOnboardingAction />
        <RebuildCountersAction />
      </template>

      <!--
        The Theme section's file actions — export the theme in force as an
        `.osctheme`, import one, or open the themes folder. Here rather than as
        generated rows for the same reason the Library actions are: none has a
        stored value to be a row of, and themes travel as files, not settings.
      -->
      <template v-if="!catalog.spanning && section?.id === 'theme'">
        <ThemeActions />
      </template>

      <!--
        Not behind a confirmation, unlike Reset all. A section is a scope the
        operator can see the whole of, every row in it carries its own revert,
        and the changed filter above says exactly what is about to go — which is
        the pair that makes an immediate destructive action legible rather than a
        surprise.
      -->
      <UTooltip
        v-if="sectionChanged > 0"
        :text="`Revert every ${section?.label} setting to the built-in default`"
      >
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          icon="i-tabler-arrow-back-up"
          :label="`Revert section (${sectionChanged})`"
          class="shrink-0 text-xs"
          @click="revertSection"
        />
      </UTooltip>

      <!--
        Hidden while a query or the changed filter is active because both already
        disclose every advanced row they turn up — offering to open what is open
        would be a control that does nothing.
      -->
      <UButton
        v-if="!catalog.spanning && (section?.advancedTotal ?? 0) > 0"
        size="xs"
        color="neutral"
        variant="ghost"
        :icon="advancedOpen ? 'i-tabler-chevron-down' : 'i-tabler-chevron-right'"
        :label="`Advanced (${section?.advancedTotal})`"
        :aria-expanded="advancedOpen"
        class="shrink-0 text-xs"
        @click="toggleAdvanced"
      />
    </header>

    <div v-if="!hydrated" class="flex flex-col gap-2 p-4" aria-busy="true">
      <USkeleton v-for="n in 6" :key="n" class="h-10 w-full" />
    </div>

    <div
      v-else
      :ref="measure"
      class="min-h-0 flex-1 overflow-y-auto"
      role="list"
      :aria-label="
        catalog.filtered
          ? 'Matching settings'
          : catalog.changedOnly
            ? 'Settings changed from default'
            : (section?.label ?? 'Settings')
      "
      @scroll="onScroll"
    >
      <div v-if="showScrobbling" ref="leading">
        <ScrobblingAccounts />
      </div>
      <div v-else-if="showUpdates" ref="leading">
        <AppUpdates />
      </div>
      <div v-else-if="showAudioNote" ref="leading">
        <AudioEqualizerNote />
        <MeasureReplayGain />
      </div>
      <div v-else-if="showAgentAccess" ref="leading">
        <AgentAccessPanel />
      </div>

      <div
        v-if="catalog.rows.length === 0 && !showUpdates"
        class="px-4 py-10 text-center text-xs text-dimmed"
      >
        <template v-if="catalog.filtered">
          Nothing matches “{{ nav.query.trim() }}”. Search runs over names, descriptions and
          keywords.
        </template>
        <!--
          The good news case, and worth saying as such: an empty delta is what a
          working install looks like, not a filter that has gone wrong.
        -->
        <template v-else-if="catalog.changedOnly">
          Every setting is at the value Oscine ships with.
        </template>
        <template v-else>This section has no settings yet.</template>
      </div>

      <div
        v-else-if="catalog.rows.length > 0"
        :style="{ height: `${catalog.rows.length * SETTING_ROW_PX}px`, position: 'relative' }"
      >
        <SettingRow
          v-for="(row, i) in drawn"
          :key="row.key"
          :row="row"
          :show-category="catalog.spanning"
          :highlighted="nav.highlighted === row.key"
          role="listitem"
          class="absolute inset-x-0"
          :style="{ top: `${rowTop(i)}px`, height: `${SETTING_ROW_PX}px` }"
        />
      </div>

      <!--
        Said rather than implied. A section whose visible rows are all there is
        looks identical to one hiding four behind a collapsed disclosure, and the
        operator hunting for a decode budget has no reason to suspect the second.
      -->
      <p
        v-if="catalog.withheldAdvanced > 0"
        class="border-t border-default/60 px-4 py-3 text-[11px] text-dimmed"
      >
        {{ catalog.withheldAdvanced }} advanced
        {{ catalog.withheldAdvanced === 1 ? 'setting is' : 'settings are' }} hidden in this section.
      </p>
    </div>
  </section>
</template>
