import { computed, type ComputedRef } from 'vue'
import { useColorMode } from '@vueuse/core'

export function useTheme(): {
  mode: ReturnType<typeof useColorMode>
  isDark: ComputedRef<boolean>
  toggleTheme: () => void
} {
  const mode = useColorMode({
    attribute: 'data-carbon-theme',
    selector: 'html',
    modes: {
      light: 'g10',
      dark: 'g100',
    },
    initialValue: 'light',
    storageKey: 'forest-client-theme',
  })

  const isDark = computed(() => mode.value === 'dark')

  const toggleTheme = () => {
    mode.value = isDark.value ? 'light' : 'dark'
  }

  return {
    mode,
    isDark,
    toggleTheme,
  }
}
