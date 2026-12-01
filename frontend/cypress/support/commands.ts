/* eslint-disable no-undef */
/// <reference types="cypress" />

const generateRandomHex = (length: number): string => {
  const characters = "0123456789abcdef";
  let result = "";
  for (let i = 0; i < length; i++) {
    const randomIndex = Math.floor(Math.random() * characters.length);
    result += characters.charAt(randomIndex);
  }
  return result;
};

const jwtfy = (jwtBody: any) => btoa(JSON.stringify(jwtBody))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");

const jwtHeader = jwtfy({ alg: "HS256", typ: "JWT" });
const createMockJwt = (payload: any) => `${jwtHeader}.${jwtfy(payload)}.`;

const generateRandomUUID = (): string => {
  const parts = [
    generateRandomHex(8),
    generateRandomHex(4),
    generateRandomHex(4),
    generateRandomHex(4),
    generateRandomHex(12)
  ];
  return parts.join("-");
};

Cypress.Commands.add("addCookie", (name: string, value: string) => {
  cy.setCookie(name, value, {
    domain: "127.0.0.1",
    path: "/",
    httpOnly: false,
    secure: true,
    expiry: Date.now() + 86400000,    
  });
});

Cypress.Commands.add("expireCookie", (name: string) => {
  cy.setCookie(name, "", {
    domain: "127.0.0.1",
    path: "/",
    httpOnly: false,
    secure: false,
    expiry: Date.now() - 86400000 * 2,
  });
});

Cypress.Commands.add("addToSessionStorage", (key: string, value: any) => {
  cy.window().then((win) => {
    win.sessionStorage.setItem(key, JSON.stringify(value));
  });
});

Cypress.Commands.add("expireSessionStorage", (key: string) => {
  cy.window().then((win) => {
    win.sessionStorage.removeItem(key);
  });
});

Cypress.Commands.add("addToLocalStorage", (key: string, value: any) => {
  cy.window().then((win) => {
    win.localStorage.setItem(key, JSON.stringify(value));
  });
});

Cypress.Commands.add("expireLocalStorage", (key: string) => {
  cy.window().then((win) => {
    win.localStorage.removeItem(key);
  });
});

Cypress.Commands.add(
  "login",
  (email: string, name: string, provider: string, extra: any = "{}") => {
    cy.get(".landing-button").should("be.visible");

    const userId = generateRandomHex(32);
    const defaultRoles =
      provider === "idir"
        ? ["CLIENT_VIEWER", "CLIENT_EDITOR", "CLIENT_ADMIN", "CLIENT_SUSPEND"]
        : ["USER"];

    // Normalize legacy extra payloads: tests may pass cognito:groups.
    const extraPayload = extra && typeof extra === "object" ? extra : {};
    const roles =
      (Array.isArray(extraPayload["cognito:groups"]) &&
        extraPayload["cognito:groups"]) ||
      defaultRoles;

    const profile: Record<string, unknown> = {
      "custom:idp_display_name": name,
      "custom:idp_name": provider,
      "custom:idp_user_id": userId,
      "custom:idp_username": userId,
      email,
      given_name: extraPayload.given_name ?? "UAT",
      family_name: extraPayload.family_name ?? "Test",
      "cognito:groups": roles,
      sub: `${provider}\\${userId}`,
      ...extraPayload,
    };

    const authority =
      Cypress.expose("VITE_KEYCLOAK_URL") ||
      "https://dev.loginproxy.gov.bc.ca/auth/realms/standard";
    const clientId =
      Cypress.expose("VITE_KEYCLOAK_CLIENT_ID") ||
      "client-forest-client-management-6732";

    const user = {
      id_token: "mock-id-token",
      session_state: "mock-session-state",
      access_token: "mock-access-token",
      refresh_token: "",
      token_type: "Bearer",
      scope: "openid profile email",
      profile,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
    };

    // Seed oidc-client-ts WebStorageStateStore (sessionStorage, prefix nr-fc:oidc:).
    const oidcUserKey = `nr-fc:oidc:user:${authority}:${clientId}`;
    cy.addToSessionStorage(oidcUserKey, user);

    // Also seed mock-auth key for VITE_MOCK_AUTH flows.
    cy.addToSessionStorage("nr-fc:mock-user", user);

    // Legacy Cognito intercept kept as no-op compatibility for older tests that
    // may still wait on @cognitoPull.
    cy.intercept(
      "POST",
      "https://cognito-idp.*.amazonaws.com/",
      { statusCode: 200, body: {} },
    ).as("cognitoPull");

    cy.reload();
  }
);

Cypress.Commands.add("hasLoggedIn", () => {
  return cy.window().then((win) => {
    const hasMock = !!win.sessionStorage.getItem("nr-fc:mock-user");
    const hasOidcUser = Object.keys(win.sessionStorage).some((key) =>
      key.startsWith("nr-fc:oidc:user:"),
    );
    return hasMock || hasOidcUser;
  });
});

Cypress.Commands.add("logout", () => {
  cy.get("[data-id=logout-btn]").should("be.visible");
  cy.window().then((win) => {
    win.sessionStorage.removeItem("nr-fc:mock-user");
    Object.keys(win.sessionStorage)
      .filter((key) => key.startsWith("nr-fc:oidc:"))
      .forEach((key) => win.sessionStorage.removeItem(key));
  });
  cy.expireCookie("idToken");
  cy.reload();
  cy.wait(1000);
});

Cypress.Commands.add("getMany", (names: string[]): Cypress.Chainable<any[]> => {
  const values: any[] = [];

  for (const arg of names) {
    cy.get(arg).then((value) => values.push(value));
  }

  return cy.wrap(values);
});

interface FillFormEntryOptions {
  delayMS?: number;
  area?: boolean;
  skipBlur?: boolean;
}

interface FillFormEntry {
  (field: string, value: string, delayMS?: number, area?: boolean): void;
  (field: string, value: string, options?: FillFormEntryOptions): void;
}

const fillFormEntry: FillFormEntry = (
  field: string,
  value: string,
  arg3: number | FillFormEntryOptions = 0,
  arg4: boolean | never = false,
) => {
  const options =
    typeof arg3 === "object"
      ? arg3
      : {
          delayMS: arg3,
          area: arg4,
        };
  const { delayMS, area, skipBlur } = options;
  cy.get(field)
    .should("exist")
    .shadow()
    .find(area ? "textarea" : "input")
    .focus()
    .type(value, { delay: delayMS })
    .then((subject) => {
      if (!skipBlur) {
        /*
        This condition hopefully fixes the issue:
        CypressError: `cy.blur()` can only be called on the focused element.
        */
        if (subject.is(":focus")) {
          cy.wrap(subject).blur();
        }
      }
    });
};

Cypress.Commands.add("fillFormEntry", fillFormEntry);

Cypress.Commands.add("clearFormEntry",(field: string, area: boolean = false) =>{
  cy.get(field)
  .should("exist")
  .shadow()
  .find(area ? "textarea" : "input")
  .focus()
  .clear()
  .blur();
});

Cypress.Commands.add("selectFormEntry", (field: string, value: string) => {
  // expands field options
  cy.get(field).find("[part='trigger-button']").click();

  cy.get(field).then(($el) => {
    const tagName = $el.prop("tagName").toLowerCase();

    const clickItem = () => {
      cy.get(field).find(`${tagName}-item[data-value="${value}"]`).click();
    };

    if (tagName === "cds-multi-select") {
      cy.get(field)
        .find(`${tagName}-item[data-value="${value}"]`)
        .then(($item) => {
          // Prevents clicking the item if it's already selected
          if (!$item.prop("selected")) {
            clickItem();
          }

          cy.get(field).click();
        });
    } else {
      clickItem();
    }
  });
});

Cypress.Commands.add("selectAutocompleteEntry", (field: string, value: string, dataid: string,delayTarget: string = '') => {
  cy.get(field).should("exist").shadow().find("input").type(value);
  if(delayTarget)
    cy.wait(delayTarget);
  else
    cy.wait(10);
  cy.get(field).find(`cds-combo-box-item[data-id="${dataid}"]`).click();
});

Cypress.Commands.add("markCheckbox", (field: string) => {
  cy.get(field)
    .shadow()
    .find("input")
    .check({ force: true });
});

Cypress.Commands.add("unmarkCheckbox", (field: string) => {
  cy.get(field)
    .shadow()
    .find("input")
    .uncheck({ force: true });
});

Cypress.Commands.add("checkInputErrorMessage", (field: string, message: string) => {
  cy.get(field)
  .shadow()
  .find('#invalid-text')
  .invoke('text')
  .should('contains',message);
});

Cypress.Commands.add("checkAutoCompleteErrorMessage", (field: string, message: string) => {
  cy.get(field)          
      .should('have.attr', 'aria-invalid', 'true')
      .should('have.attr', 'invalid-text', message);

      cy.get(field)
      .shadow()
      .find('svg').should('exist');

      cy.get(field)
      .shadow()
      .find('div.cds--form__helper-text > slot#helper-text')
      .invoke('text')
      .should('contains', message);
});

Cypress.Commands.add("checkAccordionItemState", (additionalSelector: string, open: boolean) => {
  cy.get(`cds-accordion-item${additionalSelector}`).should(
    `${open ? "" : "not."}have.attr`,
    "open",
  );
});
