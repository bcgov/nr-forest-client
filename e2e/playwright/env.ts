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

const editorTotp =
  process.env.IDIR_TOTP_SECRET ??
  process.env.UAT_EDITOR_TOTP_SECRET ??
  process.env.CYPRESS_editor_totp_secret;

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
    totpSecret: editorTotp,
  },
  editor: {
    username:
      process.env.IDIR_USERNAME ??
      process.env.UAT_EDITOR_USERNAME ??
      process.env.CYPRESS_editor_username,
    password:
      process.env.IDIR_PASSWORD ??
      process.env.UAT_EDITOR_PASSWORD ??
      process.env.CYPRESS_editor_password,
    totpSecret: editorTotp,
  },
  admin: {
    username: process.env.UAT_ADMIN_USERNAME ?? process.env.CYPRESS_admin_username,
    password: process.env.UAT_ADMIN_PASSWORD ?? process.env.CYPRESS_admin_password,
    totpSecret: process.env.UAT_ADMIN_TOTP_SECRET ?? process.env.CYPRESS_admin_totp_secret ?? editorTotp,
  },
  viewer: {
    username: process.env.UAT_VIEWER_USERNAME ?? process.env.CYPRESS_viewer_username,
    password: process.env.UAT_VIEWER_PASSWORD ?? process.env.CYPRESS_viewer_password,
    totpSecret: process.env.UAT_VIEWER_TOTP_SECRET ?? process.env.CYPRESS_viewer_totp_secret ?? editorTotp,
  },
  bceid: {
    username:
      process.env.BCEID_USERNAME ??
      process.env.UAT_BCEID_USERNAME ??
      process.env.CYPRESS_bceid_username,
    password:
      process.env.BCEID_PASSWORD ??
      process.env.UAT_BCEID_PASSWORD ??
      process.env.CYPRESS_bceid_password,
  },
  bcsc: {
    username:
      process.env.BCSC_USERNAME ??
      process.env.UAT_BCSC_USERNAME ??
      process.env.CYPRESS_bcsc_username,
    password:
      process.env.BCSC_PASSWORD ??
      process.env.UAT_BCSC_PASSWORD ??
      process.env.CYPRESS_bcsc_password,
  },
});
