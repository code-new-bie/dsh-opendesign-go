// src/browser-remote.ts
import { z as z2 } from "zod";
import { createTypertRemoteInfo } from "@deepseek-ai/dsh-typert-protocol/remote-info";

// src/browser-login-contract.ts
import { z } from "zod";

// src/device-auth.ts
function validateActivationUrl(value, userCode, deviceId) {
  if (typeof value !== "string" || value.length > 512 || !/^https:\/\/open-design\.ai\/cloud\/cli\/activate(?:\?[^#]*)?$/u.test(value) || /[\s\\]/u.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.origin !== "https://open-design.ai" || url.pathname !== "/cloud/cli/activate" || url.username || url.password || url.hash) return null;
    const entries = [...url.searchParams];
    if (entries.length === 2) {
      if (entries.some(([key]) => key !== "deviceId" && key !== "userCode")) return null;
      const id = url.searchParams.get("deviceId");
      const code = url.searchParams.get("userCode");
      if (!validDeviceId(id) || !validUserCode(code) || deviceId !== void 0 && id !== deviceId || userCode !== void 0 && code !== userCode) return null;
    } else if (entries.length === 1) {
      const entry = entries[0];
      if (!["code", "user_code"].includes(entry[0]) || !validUserCode(entry[1]) || userCode !== void 0 && entry[1] !== userCode) return null;
    } else if (entries.length > 2) return null;
    return url.href;
  } catch {
    return null;
  }
}
function validDeviceId(value) {
  return typeof value === "string" && /^[a-z0-9_-]{1,200}$/iu.test(value);
}
function validUserCode(value) {
  return typeof value === "string" && /^[a-z0-9][a-z0-9-]{3,31}$/iu.test(value);
}

// src/browser-login-contract.ts
var browserStatusSchema = z.object({
  jobId: z.string().nullable(),
  state: z.enum(["idle", "launching", "waiting", "verifying", "success", "cancelled", "error"]),
  startedAt: z.string().optional(),
  finishedAt: z.string().optional(),
  message: z.string().optional(),
  errorCode: z.string().optional(),
  activationUrl: z.string().optional(),
  userCode: z.string().optional(),
  expiresAt: z.string().optional(),
  workspaceId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u).optional(),
  configured: z.boolean()
}).strict().superRefine((value, ctx) => {
  if (value.configured !== (value.workspaceId !== void 0)) ctx.addIssue({ code: "custom", message: "Invalid credential status" });
  if (value.state === "waiting") {
    if (!value.userCode || !value.expiresAt || !Number.isFinite(Date.parse(value.expiresAt)) || !validateActivationUrl(value.activationUrl, value.userCode)) ctx.addIssue({ code: "custom", message: "Invalid activation status" });
  } else if (value.activationUrl !== void 0 || value.userCode !== void 0 || value.expiresAt !== void 0) {
    ctx.addIssue({ code: "custom", message: "Unexpected activation data" });
  }
});

// src/browser-remote.ts
var result = { mode: "strict", typeSymbol: "dsh-opendesign-go#BrowserPublicStatus", create: () => browserStatusSchema };
var method = () => ({ service: "openDesignGoLogin", invocation: { kind: "direct" }, parameters: [], result });
var BROWSER_REMOTE = createTypertRemoteInfo({
  package: "dsh-opendesign-go",
  methods: {
    "openDesignGoLogin/syncRuntime": { ...method(), result: { mode: "strict", typeSymbol: "dsh-opendesign-go#RuntimeSyncAccepted", create: () => z2.boolean() } },
    "openDesignGoLogin/startLogin": method(),
    "openDesignGoLogin/loginStatus": method(),
    "openDesignGoLogin/cancelLogin": method(),
    "openDesignGoLogin/logout": method()
  }
}, z2);

// src/typert.ts
var TYPERT = {
  package: BROWSER_REMOTE.package,
  face: "host",
  schemas: [],
  model: { services: [], events: [], objects: [] },
  invocations: BROWSER_REMOTE.descriptors
};
export {
  TYPERT
};
