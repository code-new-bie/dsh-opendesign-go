import { z } from 'zod';
/** Strict public RPC shape. No credentials, raw server responses or private polling fields. */
export declare const browserStatusSchema: z.ZodObject<{
    jobId: z.ZodNullable<z.ZodString>;
    state: z.ZodEnum<{
        error: "error";
        success: "success";
        cancelled: "cancelled";
        idle: "idle";
        launching: "launching";
        waiting: "waiting";
        verifying: "verifying";
    }>;
    startedAt: z.ZodOptional<z.ZodString>;
    finishedAt: z.ZodOptional<z.ZodString>;
    message: z.ZodOptional<z.ZodString>;
    errorCode: z.ZodOptional<z.ZodString>;
    activationUrl: z.ZodOptional<z.ZodString>;
    userCode: z.ZodOptional<z.ZodString>;
    expiresAt: z.ZodOptional<z.ZodString>;
    workspaceId: z.ZodOptional<z.ZodString>;
    configured: z.ZodBoolean;
}, z.core.$strict>;
export type BrowserPublicStatus = z.infer<typeof browserStatusSchema>;
export type BrowserLoginAction = 'startLogin' | 'loginStatus' | 'cancelLogin' | 'logout';
export type BrowserLoginCaller = (action: BrowserLoginAction) => Promise<BrowserPublicStatus>;
