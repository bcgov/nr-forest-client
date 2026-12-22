<script setup lang="ts">
import '@carbon/web-components/es/components/tooltip/index'
// @ts-expect-error No type declarations for this Carbon ES module
import Asleep16 from '@carbon/icons-vue/es/asleep/16'
// @ts-expect-error No type declarations for this Carbon ES module
import Light16 from '@carbon/icons-vue/es/light/16'
import { useTheme } from '@/composables/useTheme'

defineProps<{
  buttonId?: string
}>()

const { isDark, toggleTheme } = useTheme()
</script>

<template>
  <cds-tooltip align="bottom" class="theme-toggle-tooltip">
    <button
      :id="buttonId"
      :data-id="buttonId"
      type="button"
      role="switch"
      :aria-checked="isDark"
      aria-label="Dark mode"
      :class="['theme-toggle-switch', { 'is-dark': isDark }]"
      @click.prevent="toggleTheme"
    >
      <span class="theme-toggle-thumb">
        <Asleep16 v-if="isDark" class="theme-toggle-icon" />
        <Light16 v-else class="theme-toggle-icon" />
      </span>
    </button>
    <cds-tooltip-content>
      {{ isDark ? 'Switch to light mode' : 'Switch to dark mode' }}
    </cds-tooltip-content>
  </cds-tooltip>
</template>

<style scoped lang="scss">
.theme-toggle-tooltip {
  display: inline-flex;
  align-items: center;
}

.theme-toggle-switch {
  position: relative;
  display: inline-flex;
  align-items: center;
  width: 3rem;
  height: 1.5rem;
  padding: 0.125rem;
  border: none;
  border-radius: 9999px;
  background-color: #ffffff;
  cursor: pointer;
  box-sizing: border-box;
  transition: background-color 0.2s ease;

  &:focus-visible {
    outline: 2px solid #ffffff;
    outline-offset: 2px;
  }
}

.theme-toggle-thumb {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.25rem;
  height: 1.25rem;
  border-radius: 50%;
  background-color: #0073e6;
  color: #ffffff;
  transform: translateX(0);
  transition:
    transform 0.2s ease,
    background-color 0.2s ease;
}

.theme-toggle-switch.is-dark {
  background-color: #262626;

  .theme-toggle-thumb {
    transform: translateX(1.5rem);
    background-color: #0073e6;
  }
}

.theme-toggle-icon {
  width: 0.875rem;
  height: 0.875rem;
  fill: #ffffff;
}
</style>
