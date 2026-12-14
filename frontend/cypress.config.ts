import { defineConfig } from 'cypress'
import 'dotenv/config';

export default defineConfig({
  env: {
    coverage: true,
    codeCoverage: {
      exclude: [
        '**/services/**/*',
        '**/helpers/**/*',
        '**/dto/**/*',
        '**/core/**/*',
        '**/composables/**/*',
        '**/.nyc*/**/*',
        '**/coverage/**/*',
        '**/src/routes.ts',
        '**/src/shims-vue.d.ts ',
        '**/src/CoreConstants.ts',
        '**/src/main.ts',
        '**/stub/**/*'
      ]
    },
  },
  expose: {
    // Keycloak / OIDC (S3c): Cypress login seeds oidc-client-ts session storage.
    VITE_KEYCLOAK_URL: process.env.VITE_KEYCLOAK_URL,
    VITE_KEYCLOAK_CLIENT_ID: process.env.VITE_KEYCLOAK_CLIENT_ID,
    // Legacy Cognito envs kept for transitional compatibility; remove when no
    // Cypress command or stub depends on them.
    AWS_COGNITO_REGION: process.env.VITE_AWS_COGNITO_REGION,
    AWS_COGNITO_CLIENT_ID: process.env.VITE_AWS_COGNITO_CLIENT_ID,
    VITE_AWS_COGNITO_POOL_ID: process.env.VITE_AWS_COGNITO_POOL_ID,
    VITE_AWS_COGNITO_CLIENT_ID: process.env.VITE_AWS_COGNITO_CLIENT_ID,
  },

  e2e: {
    baseUrl: 'http://127.0.0.1:3000/',
    setupNodeEvents: (on, config) => {      
      require('@cypress/code-coverage/task')(on, config)
      return config
    }
  },

  component: {
    devServer: {
      framework: 'vue',
      bundler: 'vite'
    },
    setupNodeEvents: (on, config) => {
      require('@cypress/code-coverage/task')(on, config)
      on('task', {
        log: message => {
          console.log(message);
          return null;
        },
      });
      return config
    }
  },

  video: false,
  numTestsKeptInMemory: 0,
  retries: 0,

  includeShadowDom: true
})
