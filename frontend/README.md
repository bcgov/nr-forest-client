# Overview

The frontend is written in [Vue 3](https://vuejs.org) (Composition API) with TypeScript, built with [Vite](https://vitejs.dev), and styled using the [Carbon Design System](https://carbondesignsystem.com/) (`@carbon/web-components`) and `@bcgov-nr/nr-fsa-theme`.

It is being migrated to [React](https://react.dev) 19 one page at a time. Until the last page moves, the app contains both frameworks. See [Vue and React side by side](#vue-and-react-side-by-side) and the [decision record](docs/adr/0001-vue-to-react-migration.md).

## **Setup local development**

- Create a .env file inside this frontend folder with the following options:

  ```
  # Location of the backend url
  VITE_BACKEND_URL=http://localhost:8080
  # Used by CORS, must use the same port as your vite
  VITE_FRONTEND_URL=http://localhost:3000
  # Application environment
  VITE_NODE_ENV=openshift-dev
  # Used only on dev and build, to enable coverage
  VITE_COVERAGE=true

  ```

- Install all required packages: `npm install`
- Start the application: `npm start`
- Run unit tests: `npm run test:unit`
- Run full test suite with coverage: `npm run coverage`

### **Running with Stubs**

If you don't want to rely on the backend for development (maybe you're just doing UI/UX changes), you can run the application with stubs:
- Run `npm run preview` to spin up both the WireMock stub server and the Vite development server.

For more information check the [stubs](#stubs) section.

### **Feature Flags**

We introduced feature flags to the application and it can be controlled by adding `VITE_FEATURE_FLAGS` property to your environment. The value should be a JSON stringified that will be consumed and are available as a global value `$features`.

- BCEID_MULTI_ADDRESS: enables multiple addresses. When this is turned off, every contact is automatically associated to the MAILING ADDRESS.

### **Authentication**

Authentication is provided by FAM through our backend, and can be consumed both through `$session` global value or by importing `ForestClientUserSession` from `@/helpers/ForestClientUserSession`

## **Vue and React side by side**

Each path of the app belongs to either Vue or React, never both. `src/main.ts` reads the table in [`src/react/routing/ownership.ts`](src/react/routing/ownership.ts) and loads only the framework that owns the current path, so a page downloads one framework, not two.

- **Where the code is:** Vue code stays where it is. React code lives in `src/react/` (import it with `@react/...`) and its tests in `tests/unittests/react/`. No new Vue code is added.
- **Moving a path to React:** change its `owner` in the ownership table, in the PR of the task listed in `movedBy`. A unit test fails if a path of `src/routes.ts` is missing from the table.
- **Navigating between the two:** a link or router call that crosses frameworks must load the whole document, because `vue-router` and TanStack Router each manage the browser history. The Vue router does it for you (`src/routes.ts` hands the path over), and `handOffIfNeeded` in `src/react/routing/handOff.ts` does it from React.
- **After a deployment:** if the browser cached an old `index.html`, a chunk can be missing, either a framework chunk or the chunk of the first route. The page reloads once to get the new one. If that fails too, it shows a plain "could not be loaded" message with a reload link instead of looping or staying blank (`src/react/routing/bootstrap.ts`). `src/mainVue.ts` and `src/react/main.tsx` each export a `ready` promise that settles after the first navigation, so the app only counts as started once it is mounted.
- **Trying the React entry:** React owns no path yet. Build with `VITE_REACT_SMOKE=true` (for example `VITE_REACT_SMOKE=true npm start`) to open `/_react-smoke`. Normal builds never route that path to React.

| Command | What it does |
| --- | --- |
| `npm run lint:react` | ESLint (React hooks, Testing Library, TanStack Query), Prettier and stylelint on the React code. |
| `npm run typecheck:react` | Strict TypeScript check of the React code (`tsconfig.react.json`). |
| `npm run check:bundle-size` | Compares `dist/` with `bundle-budget.json`. `npm run build` runs it. |

`npm run lint` and `npm run typecheck` still report errors in the Vue code that were there before the React work, so the React code has its own commands, and CI runs them.

### **Bundle size budget**

`bundle-budget.json` holds the limits. They cover the whole build, and the largest first load of a Vue page and of a React page: the framework plus the heaviest lazy route chunk it can open first. When a change makes a size grow on purpose, run `node scripts/check-bundle-size.mjs --update` and explain the increase in the PR. The `baseline` in the file is the Vue-only build before the React work: the final React-only build must not be bigger than it.

## **Setup visual studio code**

### **Install extensions**:

Prettier Formatter:
[![vscode prettier formatter](public/docs/vscode-extension-prettier.png)](public/docs/vscode-extension-prettier.png)

Volar [as recommended](https://vuejs.org/guide/typescript/overview.html#ide-support):
[![vscode volar](public/docs/vscode-extension-volar.png)](public/docs/vscode-extension-volar.png)

### **Set indent and save on file**:

- Press "cmd+shift+p" and type "Preferences: Open Settings (UI)", select it
- In the open window, update the "Editor: Tab Size" to 2; search "format on save" and check the checkbox

### **Enable prettier format**:

Press "option+shift+f" and select prettier as the formatter

## **Technology options**

## **Stubs**:

To speed-up development and allow a simple development environment, a stub server was added to fake backend responses. For this we use the same technology as we use
in our backend, that is [wiremock](https://wiremock.org/). For that run `npm run stub` in a separated window to execute the backend server. You can add new responses or update
the existing ones by tweeking the content of the [stub](stub/) folder following the [response templating](https://wiremock.org/docs/response-templating/) format and the [request matching](https://wiremock.org/docs/request-matching/) to suit your needs.

### **Style**:

Using Carbon

### **Test**:

- [Vitest](https://vitest.dev/api/)  
- [Vue test util](https://test-utils.vuejs.org/api/)  
- [Cypress](https://www.cypress.io/)

### **Vite vs vue cli**

The most recent recommended way to [create a vue app](https://vuejs.org/guide/quick-start.html#with-build-tools) is using the vite, vue cli could also [create typescript app](https://vuejs.org/guide/typescript/overview.html), but some [recent note](https://vuejs.org/guide/typescript/overview.html#note-on-vue-cli-and-ts-loader) recommends to migrate over to vite.  
The Vue CLI is built on top of webpack, it is a module bundler that will bundle your entire Vue project on startup, hot reloads, and compilation. Vue Vite instead offers faster startup, hot reload, and compilation speeds than bundler-based solutions during development.

## **Reference reading**

[vue3 composition api learning](https://vuejs.org/tutorial/#step-12)  
[vue3 computed properties](https://vuejs.org/guide/essentials/computed.html)  
[vue3 typescript with composition api](https://vuejs.org/guide/typescript/composition-api.html)  
[Testing frameworks for vue](https://vuejs.org/guide/scaling-up/testing.html#unit-testing)
