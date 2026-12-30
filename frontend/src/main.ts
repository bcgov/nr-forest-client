// Entrypoint of the app. It starts Vue or React, depending on who owns the current path.
// See the ADR in docs/adr/0001-vue-to-react-migration.md and src/react/routing/ownership.ts.
import { bootstrap } from "@react/routing/bootstrap";

bootstrap({
  pathname: window.location.pathname,
  loadVue: () => import("@/mainVue"),
  loadReact: () => import("@react/main"),
});
