# WireMock stubs

`stub/` is the source of truth for the stub API the frontend runs against locally.
`npm run generate:stub:test` copies it to `stub-tests/` (git-ignored) and clamps
every `response.fixedDelayMilliseconds` to 50 ms, and `npm run stub:test` starts
WireMock from that copy.

## File layout

- `mappings/*.json` - stub mappings. WireMock parses every file in this directory.
- `__files/*.json` - response bodies referenced by `bodyFileName`. WireMock treats
  these as opaque text, so they may contain anything.

A `mappings` file is a `StubMappingCollection`. Its only accepted top-level key is
`mappings`: WireMock's parser rejects unknown fields there, so a comment field such
as `"_comment": "..."` at the top level makes the server fail to boot:

```text
MappingFileException: Error loading file .../stub-tests/mappings/fam.json:
Unrecognized field "_comment" (class StubMappingCollection), not marked as ignorable
```

`start-server-and-test` then reports `Error: server closed unexpectedly`, and the
failure surfaces in whichever test command runs next rather than at the stub step.
Put prose notes for a stub set in this file, or in a sibling directory such as
`stub/notes/`, not in `mappings/`. Per-stub notes can go in a mapping's own
`metadata` object, which is a documented free-form field.

## Legacy FAM/Cognito mappings

`mappings/fam.json` holds the legacy FAM/AWS Cognito stubs (4 mappings: IDIR role
selection redirect, token, userinfo, logout). The S3a/S3b work migrated frontend
auth to Keycloak via `oidc-client-ts`. These mappings are kept only for
backward-compatible local/stub flows until S4/S5 replace stub auth with
Keycloak-shaped endpoints or `VITE_MOCK_AUTH` flows, at which point the file can be
deleted.
