// Entrypoint of the app. It starts Vue or React, depending on who owns the current path.
// See the ADR in docs/adr/0001-vue-to-react-migration.md and src/react/routing/ownership.ts.
import { bootstrap, showStartupError } from "@react/routing/bootstrap";

bootstrap({
  pathname: window.location.pathname,
  loadVue: () => import("@/mainVue"),
  loadReact: () => import("@react/main"),
}).catch((error: unknown) => {
  showStartupError(document.getElementById("app"));
  console.error("The application could not start", error);
});
