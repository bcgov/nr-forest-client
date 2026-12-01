import type { SessionProperties, Submitter } from "@/dto/CommonTypesDto";
import { buildProviderAuthority, toTitleCase } from "@/services/ForestClientService";
import { keycloakClientId } from "@/CoreConstants";
import {
  cleanCallbackParams,
  getAccessToken,
  getOidcUser,
  getUserProfile,
  handleSigninCallback,
  isRedirectCallback,
  signIn,
  signOut,
} from "@/auth/oidc";

/**
 * Frontend session adapter over oidc-client-ts.
 *
 * Preserves the app-facing contract used by router, fetch, and components while
 * using BC Gov SSO (Keycloak standard realm, OIDC PKCE) as the auth protocol.
 *
 * TODO(S3b): confirm claim mapping from SSO/CSS token samples (S1).
 * TODO(S3b): confirm bearer token type expected by backend (access vs id token).
 * TODO(S3b): add silent renew / refresh strategy if needed beyond 90% interval.
 */
class ForestClientUserSession implements SessionProperties {
  public user: Submitter | undefined;
  public token: string | undefined;
  public authorities: string[] = [];
  sessionRefreshIntervalId: any;

  logIn = (provider: string): void => {
    // Keep sync signature for existing callers; sign-in redirect is async.
    void signIn(provider);
  };

  logOut = (): void => {
    this.user = undefined;
    this.token = undefined;
    this.authorities = [];

    if (this.sessionRefreshIntervalId) {
      clearInterval(this.sessionRefreshIntervalId);
      this.sessionRefreshIntervalId = undefined;
    }

    void signOut();
    // D-010: preserve final logout leg via /logout route.
    window.location.href = "/logout";
  };

  isLoggedIn = (): boolean => {
    return this.loadDetails() !== undefined;
  };

  loadDetails = (): Submitter | undefined => {
    return this.user;
  };

  loadAuthorities = (): string[] => {
    return this.authorities;
  };

  /**
   * Loads user information from the OIDC user/profile and updates session state.
   * Handles redirect callback when code/state are present in the URL.
   */
  loadUser = async (): Promise<void> => {
    try {
      let oidcUser = await getOidcUser();

      if (!oidcUser && isRedirectCallback()) {
        oidcUser = (await handleSigninCallback()) ?? null;
        cleanCallbackParams();
      }

      if (!oidcUser || oidcUser.expired) {
        this.clearUserState();
        return;
      }

      const profile = getUserProfile(oidcUser);
      const parsedUser = this.parseUser(profile);

      this.user = parsedUser;
      this.token = getAccessToken(oidcUser);

      this.setAuthorities(parsedUser, profile);
      this.scheduleRefresh(oidcUser.expires_at);
    } catch {
      // Defensive: auth failures should leave the app in a logged-out state.
      this.clearUserState();
    }
  };

  private clearUserState = (): void => {
    this.user = undefined;
    this.token = undefined;
    this.authorities = [];
  };

  private setAuthorities = (
    parsedUser: Submitter,
    profile: Record<string, unknown>,
  ): void => {
    this.authorities = [buildProviderAuthority(parsedUser.provider)];

    // Backward-compatible: Cognito groups.
    const groups = this.readStringArray(profile["cognito:groups"]);
    // Forward-compatible placeholders: common SSO claim shapes (S1 to confirm).
    const clientRoles = this.readStringArray(profile["client_roles"]);
    const roles = this.readStringArray(profile["roles"]);

    [...groups, ...clientRoles, ...roles].forEach((value) => {
      if (!this.authorities.includes(value)) {
        this.authorities.push(value);
      }
    });
  };

  private scheduleRefresh = (expiresAt: number | undefined): void => {
    if (!expiresAt || this.sessionRefreshIntervalId) {
      return;
    }
    const timeDifference = (expiresAt * 1000 - Date.now()) * 0.9;
    if (timeDifference > 0) {
      this.sessionRefreshIntervalId = setInterval(
        () => void this.loadUser(),
        timeDifference,
      );
    }
  };

  private parseUser = (payload: Record<string, unknown>): Submitter => {
    const provider = this.resolveProvider(payload);
    const displayName = this.readString(payload, [
      "custom:idp_display_name",
      "display_name",
      "name",
    ]);

    return {
      name: toTitleCase(displayName),
      provider,
      userId: `${provider}\\${this.resolveUserId(payload)}`,
      businessId: this.readString(payload, [
        "custom:idp_business_id",
        "business_guid",
        "bceid_business_guid",
      ]),
      birthdate: (this.readString(payload, ["birthdate"]) || undefined) as unknown as string,
      address: this.parseAddress(payload),
      email: this.readString(payload, ["email"]),
      ...this.processName(payload, provider, displayName),
    };
  };

  private resolveProvider = (payload: Record<string, unknown>): string => {
    const rawProvider = this.readString(payload, [
      "custom:idp_name",
      "identity_provider",
      "idp",
    ]);
    const normalized = rawProvider.toLowerCase();

    if (normalized.startsWith("ca.bc.gov.flnr.fam.")) {
      return "bcsc";
    }
    // BC Gov SSO standard realm: BCSC uses the integration client ID as idp hint/identity_provider.
    if (normalized === "bcsc" || (keycloakClientId && rawProvider === keycloakClientId)) {
      return "bcsc";
    }
    // BC Gov SSO standard realm IDP aliases.
    if (normalized === "azureidir" || normalized === "idir") {
      return "idir";
    }
    if (normalized === "bceidbusiness" || normalized === "bceidboth") {
      return "bceidbusiness";
    }
    if (normalized === "bceidbasic") {
      return "bceidbasic";
    }
    return rawProvider;
  };

  private resolveUserId = (payload: Record<string, unknown>): string => {
    return this.readString(payload, [
      "custom:idp_username",
      "custom:idp_user_id",
      "idp_username",
      "idp_userid",
      "preferred_username",
      "sub",
    ]);
  };

  private parseAddress = (payload: Record<string, unknown>) => {
    const formattedAddress = this.readFormattedAddress(payload);
    const streetAddress = formattedAddress.street_address ?? "";
    const locality = formattedAddress.locality ?? "";
    const country = formattedAddress.country;
    const region = formattedAddress.region;
    const postalCode = formattedAddress.postal_code;

    return {
      locationName: "",
      streetAddress: toTitleCase(streetAddress),
      city: toTitleCase(locality),
      country: {
        value: country,
        text: "",
      },
      province: {
        value: region,
        text: "",
      },
      postalCode,
    };
  };

  private readFormattedAddress = (
    payload: Record<string, unknown>,
  ): Record<string, string> => {
    const address = payload["address"];
    if (!address || typeof address !== "object") {
      return {};
    }
    const formatted = (address as Record<string, unknown>)["formatted"];
    if (typeof formatted !== "string" || !formatted) {
      return {};
    }
    try {
      const parsed = JSON.parse(formatted);
      return typeof parsed === "object" && parsed ? parsed : {};
    } catch {
      return {};
    }
  };

  private processName = (
    payload: Record<string, unknown>,
    provider: string,
    displayName: string,
  ): { firstName: string; lastName: string; businessName: string } => {
    const additionalInfo = {
      firstName: this.readString(payload, ["given_name", "first_name"]),
      lastName: this.readString(payload, ["family_name", "last_name"]),
      businessName: this.readString(payload, [
        "custom:idp_business_name",
        "business_name",
        "bceid_business_name",
      ]),
    };

    if (
      provider === "bceidbusiness" ||
      (additionalInfo.firstName === "" && additionalInfo.lastName === "")
    ) {
      const name = displayName;
      const nameParts: string[] = name.includes(",")
        ? name.split(",")
        : name.split(" ");

      if (provider === "idir" && nameParts.length >= 2) {
        // For IDIR, "Lastname, Firstname MIN:XX"
        additionalInfo.lastName = nameParts[0].trim();
        additionalInfo.firstName = nameParts[1]
          .trim()
          .split(" ")
          .slice(0, -1)
          .join(" ");
      } else if (nameParts.length >= 2) {
        additionalInfo.firstName = nameParts[0].trim();
        additionalInfo.lastName = nameParts.slice(1).join(" ");
      }
    }

    return additionalInfo;
  };

  private readString(payload: Record<string, unknown>, keys: string[]): string {
    for (const key of keys) {
      const value = payload[key];
      if (typeof value === "string" && value) {
        return value;
      }
    }
    return "";
  }

  private readStringArray(value: unknown): string[] {
    if (Array.isArray(value)) {
      return value.filter((item): item is string => typeof item === "string");
    }
    return [];
  }
}

export default new ForestClientUserSession();
