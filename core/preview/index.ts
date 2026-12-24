// Pure, offline F-201 synthetic preview. No dispatch, IO, or host integration.

export type BindingKey = "bot" | "project" | "ticket" | "flow";

export interface TrustedSyntheticContext {
  readonly synthetic: true;
  readonly bot: string;
  readonly project: string;
  readonly ticket: string;
  readonly flow: "F-201";
}

export interface PreviewRequest {
  readonly bot: string;
  readonly project: string;
  readonly ticket: string;
  readonly flow: string;
}

export interface SyntheticModelReference {
  readonly synthetic: true;
  readonly ref: string;
}

export interface PreviewNode {
  readonly id: "N10" | "N20" | "N30";
  readonly order: 1 | 2 | 3;
  readonly role: "R-201" | "R-202" | "R-501";
  readonly engine: "Claude Code" | "OpenCode" | "Codex";
  readonly sessionMode: "new" | "isolated";
  readonly prerequisites: readonly ("N10" | "N20" | "N30")[];
  readonly modelReference: SyntheticModelReference;
}

export interface SyntheticPreviewPlan {
  readonly kind: "synthetic-preview";
  readonly synthetic: true;
  readonly executable: false;
  readonly dispatch: { readonly allowed: false; readonly performed: false };
  readonly template: { readonly id: "F-201"; readonly registered: true; readonly previewOnly: true };
  readonly approval: { readonly required: true; readonly approved: false };
  readonly verification: { readonly actualSourceVerified: false; readonly modelVerified: false };
  readonly bindings: {
    readonly bot: string;
    readonly project: string;
    readonly ticket: string;
    readonly flow: "F-201";
  };
  readonly nodes: readonly PreviewNode[];
}

export type PreviewResult =
  | { readonly ok: true; readonly plan: SyntheticPreviewPlan }
  | { readonly ok: false; readonly error: "PREVIEW_REJECTED" };

const BINDING_KEYS: readonly BindingKey[] = Object.freeze(["bot", "project", "ticket", "flow"]);

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    const record = value as unknown as Record<PropertyKey, unknown>;
    for (const key of Reflect.ownKeys(record)) {
      deepFreeze(record[key]);
    }
    Object.freeze(value);
  }
  return value;
}

const REJECTED: PreviewResult = deepFreeze({ ok: false, error: "PREVIEW_REJECTED" });

function isPlainRecord(value: unknown): value is Record<PropertyKey, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function readOwnData(record: object, key: PropertyKey): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(record, key);
  if (descriptor === undefined || !("value" in descriptor) || !descriptor.enumerable) return undefined;
  return descriptor.value;
}

function isBindingValue(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isTrustedSyntheticContext(value: unknown): value is TrustedSyntheticContext {
  if (!isPlainRecord(value) || readOwnData(value, "synthetic") !== true) return false;
  for (const key of BINDING_KEYS) {
    if (!isBindingValue(readOwnData(value, key))) return false;
  }
  return readOwnData(value, "flow") === "F-201";
}

function isPreviewRequest(value: unknown): value is PreviewRequest {
  if (!isPlainRecord(value) || Reflect.ownKeys(value).length !== BINDING_KEYS.length) return false;
  for (const key of BINDING_KEYS) {
    if (!isBindingValue(readOwnData(value, key))) return false;
  }
  return true;
}

function buildPlan(context: TrustedSyntheticContext): SyntheticPreviewPlan {
  const nodes: readonly PreviewNode[] = [
    {
      id: "N10",
      order: 1,
      role: "R-201",
      engine: "Claude Code",
      sessionMode: "new",
      prerequisites: [],
      modelReference: { synthetic: true, ref: "synthetic://claude-code/new" },
    },
    {
      id: "N20",
      order: 2,
      role: "R-202",
      engine: "OpenCode",
      sessionMode: "isolated",
      prerequisites: ["N10"],
      modelReference: { synthetic: true, ref: "synthetic://opencode/isolated" },
    },
    {
      id: "N30",
      order: 3,
      role: "R-501",
      engine: "Codex",
      sessionMode: "isolated",
      prerequisites: ["N20"],
      modelReference: { synthetic: true, ref: "synthetic://codex/isolated" },
    },
  ];
  const plan: SyntheticPreviewPlan = {
    kind: "synthetic-preview",
    synthetic: true,
    executable: false,
    dispatch: { allowed: false, performed: false },
    template: { id: "F-201", registered: true, previewOnly: true },
    approval: { required: true, approved: false },
    verification: { actualSourceVerified: false, modelVerified: false },
    bindings: {
      bot: context.bot,
      project: context.project,
      ticket: context.ticket,
      flow: context.flow,
    },
    nodes,
  };
  return deepFreeze(plan);
}

export function previewSynthetic(trustedContext: unknown, request: unknown): PreviewResult {
  try {
    if (!isTrustedSyntheticContext(trustedContext) || !isPreviewRequest(request)) return REJECTED;
    for (const key of BINDING_KEYS) {
      if (request[key] !== trustedContext[key]) return REJECTED;
    }
    const accepted: PreviewResult = { ok: true, plan: buildPlan(trustedContext) };
    return deepFreeze(accepted);
  } catch {
    return REJECTED;
  }
}
