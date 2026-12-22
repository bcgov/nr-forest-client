import './commands'

import { mount } from 'cypress/vue'
import '@cypress/code-coverage/support'
import VueDOMPurifyHTML from 'vue-dompurify-html'
import '@/styles'
import directivesMap from '@/directivesMap'

declare module 'cypress' {
  interface Chainable {
    mount: typeof mount
  }
}

Cypress.Commands.add('mount', (component, options = {}) => {
  options.global = options.global || {}
  options.global.directives = directivesMap
  options.global.plugins = options.global.plugins || []
  options.global.plugins.push(VueDOMPurifyHTML)

  return mount(component, options)
})
