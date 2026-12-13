// Runtime sibling of identity.dev.ts so Node/hosted functions can resolve
// `import { DEV_VIEWER } from "./identity.dev.js"` from identity.ts.
export const DEV_VIEWER = {
  sub: "user:dev",
  email: "dev@example.com",
  name: "Dev Viewer",
  teamId: 1,
  teamRole: "admin",
};
