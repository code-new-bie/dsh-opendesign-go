import { z } from 'zod'
import { validateActivationUrl } from './device-auth.ts'

/** Strict public RPC shape. No credentials, raw server responses or private polling fields. */
export const browserStatusSchema = z.object({
  jobId: z.string().nullable(),
  state: z.enum(['idle','launching','waiting','verifying','success','cancelled','error']),
  startedAt: z.string().optional(),
  finishedAt: z.string().optional(),
  message: z.string().optional(),
  errorCode: z.string().optional(),
  activationUrl: z.string().optional(),
  userCode: z.string().optional(),
  expiresAt: z.string().optional(),
  workspaceId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u).optional(),
  configured: z.boolean(),
}).strict().superRefine((value, ctx) => {
  if (value.configured !== (value.workspaceId !== undefined)) ctx.addIssue({ code: 'custom', message: 'Invalid credential status' })
  if (value.state === 'waiting') {
    if (!value.userCode || !value.expiresAt || !Number.isFinite(Date.parse(value.expiresAt)) ||
      !validateActivationUrl(value.activationUrl, value.userCode)) ctx.addIssue({ code: 'custom', message: 'Invalid activation status' })
  } else if (value.activationUrl !== undefined || value.userCode !== undefined || value.expiresAt !== undefined) {
    ctx.addIssue({ code: 'custom', message: 'Unexpected activation data' })
  }
})
export type BrowserPublicStatus = z.infer<typeof browserStatusSchema>
export type BrowserLoginAction = 'startLogin' | 'loginStatus' | 'cancelLogin' | 'logout'
export type BrowserLoginCaller = (action: BrowserLoginAction) => Promise<BrowserPublicStatus>
