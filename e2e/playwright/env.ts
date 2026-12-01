import * as dotenv from "dotenv";

dotenv.config();

export const baseURL =
  process.env.BASE_URL ??
  process.env.CYPRESS_baseUrl ??
  process.env.E2E_BASE_URL ??
  "http://localhost:3000";

export const requireValue = (value: string | undefined, name: string): string => {
  if (!value) throw new Error(`${name} is not configured.`);
  return value;
};

export const credentials = () => ({
  idir: {
    username:
      process.env.IDIR_USERNAME ??
      process.env.UAT_EDITOR_USERNAME ??
      process.env.CYPRESS_editor_username,
    password:
      process.env.IDIR_PASSWORD ??
      process.env.UAT_EDITOR_PASSWORD ??
      process.env.CYPRESS_editor_password,
    totpSecret:
      process.env.IDIR_TOTP_SECRET ??
      process.env.UAT_EDITOR_TOTP_SECRET ??
      process.env.CYPRESS_editor_totp_secret,
  },
});
