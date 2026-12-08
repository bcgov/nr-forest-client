import * as dotenv from "dotenv";

dotenv.config();

export const baseURL =
  process.env.BASE_URL ??
  process.env.E2E_BASE_URL ??
  "http://localhost:3000";

export const VIEWPORT = { width: 1600, height: 900 };

export const requireValue = (value: string | undefined, name: string): string => {
  if (!value) throw new Error(`${name} is not configured.`);
  return value;
};

const editorTotp = process.env.E2E_IDIR_TOTP_SECRET;

export const credentials = () => ({
  idir: {
    username: process.env.E2E_IDIR_USERNAME,
    password: process.env.E2E_IDIR_PASSWORD,
    totpSecret: editorTotp,
  },
  editor: {
    username: process.env.E2E_IDIR_USERNAME,
    password: process.env.E2E_IDIR_PASSWORD,
    totpSecret: editorTotp,
  },
  admin: {
    username: process.env.E2E_ADMIN_USERNAME,
    password: process.env.E2E_ADMIN_PASSWORD,
    totpSecret: process.env.E2E_ADMIN_TOTP_SECRET ?? editorTotp,
  },
  viewer: {
    username: process.env.E2E_VIEWER_USERNAME,
    password: process.env.E2E_VIEWER_PASSWORD,
    totpSecret: process.env.E2E_VIEWER_TOTP_SECRET ?? editorTotp,
  },
  bceid: {
    username: process.env.E2E_BCEID_USERNAME,
    password: process.env.E2E_BCEID_PASSWORD,
  },
  bcsc: {
    username: process.env.E2E_BCSC_USERNAME,
    password: process.env.E2E_BCSC_PASSWORD,
  },
});
