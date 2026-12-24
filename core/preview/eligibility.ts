// Pure, offline F-201 eligibility validation over a versioned synthetic candidate snapshot.
import { previewSynthetic } from "./index.js";
import type { PreviewNode, SyntheticPreviewPlan, TrustedSyntheticContext } from "./index.js";

export type PreviewEngine = "Claude Code" | "OpenCode" | "Codex";
export type ModelPolicy = "client_default" | "pinned";
export type DiscoveryState = "reading" | "complete" | "incomplete" | "unreadable" | "revoked" | "offline";

export interface EligibilityContext extends TrustedSyntheticContext {
  readonly conversation: string; readonly authorizationSubject: string; readonly configRevision: string;
}
export interface SyntheticModelCandidate {
  readonly ref: string; readonly client: PreviewEngine; readonly project: string; readonly family: string;
  readonly discovery: DiscoveryState; readonly available: boolean; readonly verified: boolean; readonly sourceEvidenceRef: string;
}
export interface SyntheticCandidateNode {
  readonly id: "N10" | "N20" | "N30"; readonly order: 1 | 2 | 3; readonly role: "R-201" | "R-202" | "R-501";
  readonly client: PreviewEngine; readonly policy: ModelPolicy; readonly defaultRef: string; readonly pinnedRef: string | null;
  readonly candidates: readonly SyntheticModelCandidate[];
}
export interface SyntheticCandidateSnapshotV1 {
  readonly version: 1; readonly synthetic: true; readonly bot: string; readonly project: string; readonly ticket: string;
  readonly flow: "F-201"; readonly conversation: string; readonly authorizationSubject: string; readonly configRevision: string;
  readonly approvedOpenCodeFamilies: readonly string[]; readonly nodes: readonly SyntheticCandidateNode[];
}
export interface EligibleNode {
  readonly id: "N10" | "N20" | "N30"; readonly order: 1 | 2 | 3; readonly role: "R-201" | "R-202" | "R-501";
  readonly client: PreviewEngine; readonly policy: ModelPolicy; readonly modelRef: string; readonly family: string;
  readonly discovery: "complete"; readonly sourceEvidenceRef: string; readonly configRevision: string;
  readonly readiness: { readonly clientDetected: true; readonly modelDiscovered: true; readonly executionAvailableVerified: false; readonly actualReceiptMatched: false };
}
export interface EligibilityPreview {
  readonly kind: "synthetic-eligibility-preview"; readonly synthetic: true; readonly executable: false;
  readonly dispatch: { readonly allowed: false; readonly performed: false }; readonly plan: SyntheticPreviewPlan;
  readonly snapshot: { readonly version: 1; readonly bot: string; readonly project: string; readonly ticket: string; readonly conversation: string; readonly authorizationSubject: string; readonly configRevision: string };
  readonly verification: { readonly actualSourceVerified: false; readonly modelVerified: false; readonly candidateSnapshotOnly: true };
  readonly nodes: readonly EligibleNode[];
}
export type EligibilityResult =
  | { readonly ok: true; readonly preview: EligibilityPreview }
  | { readonly ok: false; readonly error: "ELIGIBILITY_REJECTED" };

const TEXT_KEYS = ["bot", "project", "ticket", "conversation", "authorizationSubject", "configRevision"] as const;
const CONTEXT_KEYS = ["synthetic", "bot", "project", "ticket", "flow", "conversation", "authorizationSubject", "configRevision"] as const;
const SNAPSHOT_KEYS = ["version", "synthetic", "bot", "project", "ticket", "flow", "conversation", "authorizationSubject", "configRevision", "approvedOpenCodeFamilies", "nodes"] as const;
const NODE_KEYS = ["id", "order", "role", "client", "policy", "defaultRef", "pinnedRef", "candidates"] as const;
const CANDIDATE_KEYS = ["ref", "client", "project", "family", "discovery", "available", "verified", "sourceEvidenceRef"] as const;
const ENGINES: readonly PreviewEngine[] = ["Claude Code", "OpenCode", "Codex"];
const REF_PREFIX = "synthetic://";

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const key of Reflect.ownKeys(value)) deepFreeze((value as Record<PropertyKey, unknown>)[key]);
    Object.freeze(value);
  }
  return value;
}
function isPlainRecord(value: unknown): value is Record<PropertyKey, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
function readOwnData(record: object, key: PropertyKey): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(record, key);
  return descriptor !== undefined && "value" in descriptor && descriptor.enumerable ? descriptor.value : undefined;
}
function readDataArray(value: unknown): readonly unknown[] | null {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return null;
  const items: unknown[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, index);
    if (descriptor === undefined || !("value" in descriptor) || !descriptor.enumerable) return null;
    items.push(descriptor.value);
  }
  return items;
}
function hasExactKeys(
  record: Record<PropertyKey, unknown>,
  keys: readonly string[],
  optionalKeys: readonly string[] = [],
): boolean {
  const own = Reflect.ownKeys(record);
  const allowed = optionalKeys.length === 0 ? keys : [...keys, ...optionalKeys];
  if (own.length < keys.length || own.length > allowed.length) return false;
  for (const key of own) {
    if (typeof key !== "string" || !allowed.includes(key)) return false;
    const descriptor = Object.getOwnPropertyDescriptor(record, key);
    if (descriptor === undefined || !("value" in descriptor) || !descriptor.enumerable) return false;
  }
  for (const key of keys) {
    if (!own.includes(key)) return false;
  }
  return true;
}
function isText(value: unknown): value is string { return typeof value === "string" && value.trim().length > 0; }
function isToken(value: unknown): value is string { return typeof value === "string" && value.length > 0 && !/\s/.test(value); }
function isSyntheticRef(value: unknown): value is string {
  return typeof value === "string" && value.startsWith(REF_PREFIX) && value.length > REF_PREFIX.length && !/\s/.test(value);
}
function isEngine(value: unknown): value is PreviewEngine {
  return typeof value === "string" && (ENGINES as readonly string[]).includes(value);
}
function readApprovedFamilies(value: unknown): readonly string[] | null {
  const raw = readDataArray(value); if (raw === null) return null;
  const seen = new Set<string>(); const families: string[] = [];
  for (let index = 0; index < raw.length; index += 1) {
    const family = raw[index]; if (!isToken(family)) return null;
    const lower = family.toLowerCase();
    if (lower === "claude" || lower === "gpt" || seen.has(family)) return null;
    seen.add(family); families.push(family);
  }
  return families;
}
function isAllowedFamily(client: PreviewEngine, family: unknown, approved: readonly string[]): family is string {
  if (!isToken(family)) return false;
  if (client === "Claude Code") return family === "claude";
  if (client === "Codex") return family === "gpt";
  return !["claude", "gpt"].includes(family.toLowerCase()) && approved.includes(family);
}
function isTrustedCaller(value: unknown): value is EligibilityContext {
  if (!isPlainRecord(value) || !hasExactKeys(value, CONTEXT_KEYS)) return false;
  return readOwnData(value, "synthetic") === true && readOwnData(value, "flow") === "F-201" && TEXT_KEYS.every((key) => isText(readOwnData(value, key)));
}
function readCandidate(raw: unknown, client: PreviewEngine, project: string, approved: readonly string[]): SyntheticModelCandidate | null {
  if (!isPlainRecord(raw) || !hasExactKeys(raw, CANDIDATE_KEYS)) return null;
  const ref = readOwnData(raw, "ref"); const candidateClient = readOwnData(raw, "client");
  const family = readOwnData(raw, "family"); const evidence = readOwnData(raw, "sourceEvidenceRef");
  if (!isSyntheticRef(ref) || !isEngine(candidateClient) || candidateClient !== client) return null;
  if (readOwnData(raw, "project") !== project || !isAllowedFamily(client, family, approved)) return null;
  if (readOwnData(raw, "discovery") !== "complete" || readOwnData(raw, "available") !== true || readOwnData(raw, "verified") !== true || !isSyntheticRef(evidence)) return null;
  return { ref, client, project, family, discovery: "complete", available: true, verified: true, sourceEvidenceRef: evidence };
}
function readNode(raw: unknown, planNode: PreviewNode, caller: EligibilityContext, approved: readonly string[]): EligibleNode | null {
  if (!isPlainRecord(raw) || !hasExactKeys(raw, NODE_KEYS)) return null;
  const client = readOwnData(raw, "client"); const policy = readOwnData(raw, "policy");
  const defaultRef = readOwnData(raw, "defaultRef"); const rawPinned = readOwnData(raw, "pinnedRef");
  const rawCandidates = readDataArray(readOwnData(raw, "candidates"));
  if (readOwnData(raw, "id") !== planNode.id || readOwnData(raw, "order") !== planNode.order || readOwnData(raw, "role") !== planNode.role) return null;
  if (!isEngine(client) || client !== planNode.engine || (policy !== "client_default" && policy !== "pinned")) return null;
  if (!isSyntheticRef(defaultRef) || rawCandidates === null || rawCandidates.length === 0) return null;
  let pinnedRef: string | null = null;
  if (rawPinned !== null) { if (!isSyntheticRef(rawPinned)) return null; pinnedRef = rawPinned; }
  if (policy === "pinned" && pinnedRef === null) return null;
  const byRef = new Map<string, SyntheticModelCandidate>();
  for (let index = 0; index < rawCandidates.length; index += 1) {
    const candidate = readCandidate(rawCandidates[index], client, caller.project, approved);
    if (candidate === null || byRef.has(candidate.ref)) return null;
    byRef.set(candidate.ref, candidate);
  }
  const defaultCandidate = byRef.get(defaultRef); if (defaultCandidate === undefined) return null;
  let effective = defaultCandidate;
  if (pinnedRef !== null) {
    const pinned = byRef.get(pinnedRef);
    if (pinned === undefined) return null;
    if (policy === "pinned") effective = pinned;
  }
  return {
    id: planNode.id, order: planNode.order, role: planNode.role, client, policy, modelRef: effective.ref, family: effective.family,
    discovery: "complete", sourceEvidenceRef: effective.sourceEvidenceRef, configRevision: caller.configRevision,
    readiness: { clientDetected: true, modelDiscovered: true, executionAvailableVerified: false, actualReceiptMatched: false },
  };
}
function validateSnapshot(raw: unknown, caller: EligibilityContext, plan: SyntheticPreviewPlan): readonly EligibleNode[] | null {
  if (!isPlainRecord(raw) || !hasExactKeys(raw, SNAPSHOT_KEYS)) return null;
  if (readOwnData(raw, "version") !== 1 || readOwnData(raw, "synthetic") !== true || readOwnData(raw, "flow") !== "F-201") return null;
  if (!TEXT_KEYS.every((key) => readOwnData(raw, key) === caller[key])) return null;
  const approved = readApprovedFamilies(readOwnData(raw, "approvedOpenCodeFamilies")); const rawNodes = readDataArray(readOwnData(raw, "nodes"));
  if (approved === null || rawNodes === null || rawNodes.length !== plan.nodes.length) return null;
  const nodes: EligibleNode[] = [];
  for (let index = 0; index < rawNodes.length; index += 1) {
    const planNode = plan.nodes[index]; if (planNode === undefined) return null;
    const node = readNode(rawNodes[index], planNode, caller, approved); if (node === null) return null;
    nodes.push(node);
  }
  return nodes;
}

const REJECTED: EligibilityResult = deepFreeze({ ok: false, error: "ELIGIBILITY_REJECTED" });
export function previewEligibility(trustedContext: unknown, request: unknown, snapshot: unknown): EligibilityResult {
  try {
    const base = previewSynthetic(trustedContext, request);
    if (!base.ok || !isTrustedCaller(trustedContext)) return REJECTED;
    const nodes = validateSnapshot(snapshot, trustedContext, base.plan); if (nodes === null) return REJECTED;
    const preview: EligibilityPreview = {
      kind: "synthetic-eligibility-preview", synthetic: true, executable: false,
      dispatch: { allowed: false, performed: false }, plan: base.plan,
      snapshot: {
        version: 1, bot: trustedContext.bot, project: trustedContext.project, ticket: trustedContext.ticket,
        conversation: trustedContext.conversation, authorizationSubject: trustedContext.authorizationSubject, configRevision: trustedContext.configRevision,
      },
      verification: { actualSourceVerified: false, modelVerified: false, candidateSnapshotOnly: true },
      nodes,
    };
    return deepFreeze<EligibilityResult>({ ok: true, preview });
  } catch {
    return REJECTED;
  }
}


// --- T01b-3 A19 synthetic conversation boundary: pure offline preview only ---
export interface A19Bindings { readonly bot: string; readonly project: string; readonly ticket: string; readonly flow: "F-201"; }
export interface A19Caller extends A19Bindings {
  readonly synthetic: true; readonly workspace: string; readonly conversation: string;
  readonly authorizationSubject: string; readonly configRevision: string;
}
export interface A19Conversation {
  readonly conversation: string; readonly archived: boolean;
  readonly authorization: { readonly subject: string; readonly revoked: boolean };
  readonly configRevision: string; readonly bindings: A19Bindings;
}
export interface A19Run {
  readonly id: string; readonly workspace: string; readonly conversation: string;
  readonly authorizationSubject: string; readonly configRevision: string; readonly bindings: A19Bindings;
  readonly result: { readonly synthetic: true; readonly ref: string } | null;
  readonly delivered: boolean;
}
export interface A19WorkspaceState {
  readonly workspace: string; readonly foreground: string | null;
  readonly conversations: readonly A19Conversation[]; readonly runs: readonly A19Run[];
}
export interface A19BeforeReturn {
  readonly archive?: boolean; readonly revoke?: boolean;
  readonly configRevision?: string; readonly bindings?: A19Bindings;
}
export type A19ActionType = "start" | "foreground" | "query" | "cancel" | "approve" | "dispatch" | "deliver" | "receipt";
export type A19Action =
  | { readonly type: "start"; readonly runId: string }
  | { readonly type: "foreground" }
  | { readonly type: "receipt"; readonly runId: string; readonly resultRef: string }
  | { readonly type: "query" | "cancel" | "approve" | "dispatch"; readonly runId: string }
  | { readonly type: "deliver"; readonly runId: string; readonly beforeReturn?: A19BeforeReturn };
export interface A19SyntheticCall {
  readonly action: A19ActionType; readonly conversation: string; readonly runId: string | null;
}
export interface A19SyntheticEffectRecorder {
  readonly starts: (call: A19SyntheticCall) => void;
  readonly externalSessions: (call: A19SyntheticCall) => void;
  readonly backgroundTasks: (call: A19SyntheticCall) => void;
  readonly approvals: (call: A19SyntheticCall) => void;
  readonly modelRequests: (call: A19SyntheticCall) => void;
  readonly businessWrites: (call: A19SyntheticCall) => void;
}
export interface A19SyntheticBoundary {
  readonly start: (call: A19SyntheticCall) => void;
  readonly query: (call: A19SyntheticCall) => void;
  readonly cancel: (call: A19SyntheticCall) => void;
  readonly approve: (call: A19SyntheticCall) => void;
  readonly dispatch: (call: A19SyntheticCall) => void;
  readonly deliver: (call: A19SyntheticCall) => void;
  readonly foreground: (call: A19SyntheticCall) => void;
  readonly receipt: (call: A19SyntheticCall) => void;
  // Observation callbacks run only without an effect recorder. When `effects`
  // is present this boundary is a synthetic external effect host whose action
  // methods and effect channels must never be invoked by preview.
  readonly effects?: A19SyntheticEffectRecorder;
}
export interface A19Effects {
  readonly starts: number; readonly externalSessions: number; readonly backgroundTasks: number;
  readonly approvals: number; readonly modelRequests: number; readonly businessWrites: number;
}
export interface A19Response {
  readonly kind: "a19-boundary-preview"; readonly synthetic: true; readonly executable: false;
  readonly action: A19ActionType; readonly conversation: string; readonly runId: string | null;
  readonly resultRef: string | null;
  readonly dispatch: { readonly allowed: false; readonly performed: false };
  readonly approval: { readonly required: true; readonly approved: false };
  readonly delivery: { readonly conversation: string; readonly runId: string;
    readonly result: { readonly synthetic: true; readonly ref: string } } | null;
}
export type A19BoundaryResult =
  | { readonly ok: true; readonly response: A19Response; readonly state: A19WorkspaceState; readonly effects: A19Effects }
  | { readonly ok: false; readonly error: "BOUNDARY_REJECTED"; readonly effects: A19Effects };

const A19_BINDING_KEYS = ["bot", "project", "ticket", "flow"] as const;
const A19_CALLER_KEYS = ["synthetic", "workspace", "conversation", "authorizationSubject", "configRevision", ...A19_BINDING_KEYS] as const;
const A19_STATE_KEYS = ["workspace", "foreground", "conversations", "runs"] as const;
const A19_CONVERSATION_KEYS = ["conversation", "archived", "authorization", "configRevision", "bindings"] as const;
const A19_RUN_KEYS = ["id", "workspace", "conversation", "authorizationSubject", "configRevision", "bindings", "result", "delivered"] as const;
const A19_BOUNDARY_KEYS = ["start", "query", "cancel", "approve", "dispatch", "deliver", "foreground", "receipt"] as const;
const A19_EFFECT_KEYS = ["starts", "externalSessions", "backgroundTasks", "approvals", "modelRequests", "businessWrites"] as const;
const A19_BEFORE_RETURN_KEYS = ["archive", "revoke", "configRevision", "bindings"] as const;
const A19_ZERO: A19Effects = deepFreeze({ starts: 0, externalSessions: 0, backgroundTasks: 0, approvals: 0, modelRequests: 0, businessWrites: 0 });
const A19_REJECTED: A19BoundaryResult = deepFreeze({ ok: false, error: "BOUNDARY_REJECTED", effects: A19_ZERO });

type A19Field = { readonly present: false } | { readonly present: true; readonly value: unknown };
function readA19Field(record: object, key: PropertyKey): A19Field | null {
  const descriptor = Object.getOwnPropertyDescriptor(record, key);
  if (descriptor === undefined) return { present: false };
  if (!("value" in descriptor) || !descriptor.enumerable) return null;
  return { present: true, value: descriptor.value };
}
function equalA19Bindings(left: A19Bindings, right: A19Bindings): boolean {
  return left.bot === right.bot && left.project === right.project && left.ticket === right.ticket && left.flow === right.flow;
}
function readA19Bindings(raw: unknown): A19Bindings | null {
  if (!isPlainRecord(raw) || !hasExactKeys(raw, A19_BINDING_KEYS)) return null;
  const bot = readOwnData(raw, "bot"); const project = readOwnData(raw, "project");
  const ticket = readOwnData(raw, "ticket"); const flow = readOwnData(raw, "flow");
  if (!isToken(bot) || !isToken(project) || !isToken(ticket) || flow !== "F-201") return null;
  return { bot, project, ticket, flow };
}
function readA19Caller(raw: unknown): A19Caller | null {
  if (!isPlainRecord(raw) || !hasExactKeys(raw, A19_CALLER_KEYS)) return null;
  if (readOwnData(raw, "synthetic") !== true) return null;
  const workspace = readOwnData(raw, "workspace"); const conversation = readOwnData(raw, "conversation");
  const authorizationSubject = readOwnData(raw, "authorizationSubject"); const configRevision = readOwnData(raw, "configRevision");
  if (!isText(workspace) || !isText(conversation) || !isText(authorizationSubject) || !isText(configRevision)) return null;
  const bot = readOwnData(raw, "bot"); const project = readOwnData(raw, "project");
  const ticket = readOwnData(raw, "ticket"); const flow = readOwnData(raw, "flow");
  if (!isToken(bot) || !isToken(project) || !isToken(ticket) || flow !== "F-201") return null;
  return { synthetic: true, workspace, conversation, authorizationSubject, configRevision, bot, project, ticket, flow };
}
function readA19Conversation(raw: unknown): A19Conversation | null {
  if (!isPlainRecord(raw) || !hasExactKeys(raw, A19_CONVERSATION_KEYS)) return null;
  const conversation = readOwnData(raw, "conversation"); const archived = readOwnData(raw, "archived");
  const authorization = readOwnData(raw, "authorization"); const configRevision = readOwnData(raw, "configRevision");
  const bindings = readA19Bindings(readOwnData(raw, "bindings"));
  if (!isText(conversation) || typeof archived !== "boolean" || !isText(configRevision) || bindings === null) return null;
  if (!isPlainRecord(authorization) || !hasExactKeys(authorization, ["subject", "revoked"])) return null;
  const subject = readOwnData(authorization, "subject"); const revoked = readOwnData(authorization, "revoked");
  if (!isText(subject) || typeof revoked !== "boolean") return null;
  return { conversation, archived, authorization: { subject, revoked }, configRevision, bindings };
}
function readA19Run(raw: unknown, expectedWorkspace: string): A19Run | null {
  if (!isPlainRecord(raw) || !hasExactKeys(raw, A19_RUN_KEYS)) return null;
  const id = readOwnData(raw, "id"); const workspace = readOwnData(raw, "workspace");
  const conversation = readOwnData(raw, "conversation"); const authorizationSubject = readOwnData(raw, "authorizationSubject");
  const configRevision = readOwnData(raw, "configRevision"); const bindings = readA19Bindings(readOwnData(raw, "bindings"));
  const rawResult = readOwnData(raw, "result"); const delivered = readOwnData(raw, "delivered");
  if (!isToken(id) || workspace !== expectedWorkspace || !isText(conversation) || !isText(authorizationSubject) ||
    !isText(configRevision) || bindings === null || typeof delivered !== "boolean") return null;
  let result: A19Run["result"] = null;
  if (rawResult !== null) {
    if (!isPlainRecord(rawResult) || !hasExactKeys(rawResult, ["synthetic", "ref"])) return null;
    const ref = readOwnData(rawResult, "ref");
    if (readOwnData(rawResult, "synthetic") !== true || !isSyntheticRef(ref)) return null;
    result = { synthetic: true, ref };
  }
  if (delivered && result === null) return null;
  return { id, workspace: expectedWorkspace, conversation, authorizationSubject, configRevision, bindings, result, delivered };
}
function sortA19State(state: A19WorkspaceState): A19WorkspaceState {
  return { workspace: state.workspace, foreground: state.foreground,
    conversations: [...state.conversations].sort((a, b) => a.conversation < b.conversation ? -1 : a.conversation > b.conversation ? 1 : 0),
    runs: [...state.runs].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0) };
}
function readA19State(raw: unknown, expectedWorkspace: string): A19WorkspaceState | null {
  if (!isPlainRecord(raw) || !hasExactKeys(raw, A19_STATE_KEYS)) return null;
  if (readOwnData(raw, "workspace") !== expectedWorkspace) return null;
  const foreground = readOwnData(raw, "foreground");
  if (foreground !== null && !isText(foreground)) return null;
  const rawConversations = readDataArray(readOwnData(raw, "conversations"));
  const rawRuns = readDataArray(readOwnData(raw, "runs"));
  if (rawConversations === null || rawConversations.length === 0 || rawRuns === null) return null;
  const conversations: A19Conversation[] = []; const ids = new Set<string>();
  for (let index = 0; index < rawConversations.length; index += 1) {
    const conversation = readA19Conversation(rawConversations[index]);
    if (conversation === null || ids.has(conversation.conversation)) return null;
    ids.add(conversation.conversation); conversations.push(conversation);
  }
  if (foreground !== null && !ids.has(foreground)) return null;
  const runs: A19Run[] = []; const runIds = new Set<string>(); const resultRefs = new Set<string>();
  for (let index = 0; index < rawRuns.length; index += 1) {
    const run = readA19Run(rawRuns[index], expectedWorkspace);
    if (run === null || runIds.has(run.id) || !ids.has(run.conversation)) return null;
    if (run.result !== null) {
      if (resultRefs.has(run.result.ref)) return null;
      resultRefs.add(run.result.ref);
    }
    runIds.add(run.id); runs.push(run);
  }
  return sortA19State({ workspace: expectedWorkspace, foreground, conversations, runs });
}
function authorizedA19Conversation(caller: A19Caller, state: A19WorkspaceState): A19Conversation | null {
  const conversation = state.conversations.find((entry) => entry.conversation === caller.conversation);
  if (conversation === undefined || conversation.archived || conversation.authorization.revoked) return null;
  if (conversation.authorization.subject !== caller.authorizationSubject || conversation.configRevision !== caller.configRevision) return null;
  if (conversation.bindings.bot !== caller.bot || conversation.bindings.project !== caller.project) return null;
  if (conversation.bindings.ticket !== caller.ticket || conversation.bindings.flow !== caller.flow) return null;
  return conversation;
}
function runMatchesA19(run: A19Run, caller: A19Caller, conversation: A19Conversation): boolean {
  if (run.workspace !== caller.workspace || run.conversation !== caller.conversation) return false;
  if (run.authorizationSubject !== caller.authorizationSubject || run.authorizationSubject !== conversation.authorization.subject) return false;
  if (run.configRevision !== caller.configRevision || run.configRevision !== conversation.configRevision) return false;
  return equalA19Bindings(run.bindings, caller) && equalA19Bindings(run.bindings, conversation.bindings);
}
function readA19BeforeReturn(raw: unknown): A19BeforeReturn | null {
  if (!isPlainRecord(raw)) return null;
  for (const key of Reflect.ownKeys(raw)) {
    if (typeof key !== "string" || !(A19_BEFORE_RETURN_KEYS as readonly string[]).includes(key)) return null;
    const field = readA19Field(raw, key);
    if (field === null || !field.present) return null;
  }
  let archive: boolean | undefined; let revoke: boolean | undefined;
  let configRevision: string | undefined; let bindings: A19Bindings | undefined;
  const archiveField = readA19Field(raw, "archive"); if (archiveField === null) return null;
  if (archiveField.present) { if (typeof archiveField.value !== "boolean") return null; archive = archiveField.value; }
  const revokeField = readA19Field(raw, "revoke"); if (revokeField === null) return null;
  if (revokeField.present) { if (typeof revokeField.value !== "boolean") return null; revoke = revokeField.value; }
  const configField = readA19Field(raw, "configRevision"); if (configField === null) return null;
  if (configField.present) { if (!isText(configField.value)) return null; configRevision = configField.value; }
  const bindingsField = readA19Field(raw, "bindings"); if (bindingsField === null) return null;
  if (bindingsField.present) { const parsed = readA19Bindings(bindingsField.value); if (parsed === null) return null; bindings = parsed; }
  return { ...(archive === undefined ? {} : { archive }), ...(revoke === undefined ? {} : { revoke }),
    ...(configRevision === undefined ? {} : { configRevision }), ...(bindings === undefined ? {} : { bindings }) };
}
function applyA19BeforeReturn(state: A19WorkspaceState, conversationId: string, patch: A19BeforeReturn): A19WorkspaceState {
  const conversations = state.conversations.map((entry) => entry.conversation !== conversationId ? entry : {
    ...entry,
    archived: patch.archive === true ? true : entry.archived,
    authorization: patch.revoke === true ? { ...entry.authorization, revoked: true } : entry.authorization,
    configRevision: patch.configRevision === undefined ? entry.configRevision : patch.configRevision,
    bindings: patch.bindings === undefined ? entry.bindings : patch.bindings,
  });
  return sortA19State({ ...state, conversations });
}
function readA19Boundary(raw: unknown): A19SyntheticBoundary | null {
  if (!isPlainRecord(raw)) return null;
  const hasEffects = Reflect.ownKeys(raw).includes("effects");
  const keys = hasEffects ? [...A19_BOUNDARY_KEYS, "effects"] : A19_BOUNDARY_KEYS;
  if (!hasExactKeys(raw, keys)) return null;
  for (const key of A19_BOUNDARY_KEYS) {
    const value = readOwnData(raw, key);
    if (typeof value !== "function") return null;
  }
  let effects: A19SyntheticEffectRecorder | undefined;
  if (hasEffects) {
    const rawEffects = readOwnData(raw, "effects");
    if (!isPlainRecord(rawEffects) || !hasExactKeys(rawEffects, A19_EFFECT_KEYS)) return null;
    for (const key of A19_EFFECT_KEYS) {
      if (typeof readOwnData(rawEffects, key) !== "function") return null;
    }
    effects = {
      starts: readOwnData(rawEffects, "starts") as A19SyntheticEffectRecorder["starts"],
      externalSessions: readOwnData(rawEffects, "externalSessions") as A19SyntheticEffectRecorder["externalSessions"],
      backgroundTasks: readOwnData(rawEffects, "backgroundTasks") as A19SyntheticEffectRecorder["backgroundTasks"],
      approvals: readOwnData(rawEffects, "approvals") as A19SyntheticEffectRecorder["approvals"],
      modelRequests: readOwnData(rawEffects, "modelRequests") as A19SyntheticEffectRecorder["modelRequests"],
      businessWrites: readOwnData(rawEffects, "businessWrites") as A19SyntheticEffectRecorder["businessWrites"],
    };
  }
  const boundary: A19SyntheticBoundary = {
    start: readOwnData(raw, "start") as A19SyntheticBoundary["start"],
    query: readOwnData(raw, "query") as A19SyntheticBoundary["query"],
    cancel: readOwnData(raw, "cancel") as A19SyntheticBoundary["cancel"],
    approve: readOwnData(raw, "approve") as A19SyntheticBoundary["approve"],
    dispatch: readOwnData(raw, "dispatch") as A19SyntheticBoundary["dispatch"],
    deliver: readOwnData(raw, "deliver") as A19SyntheticBoundary["deliver"],
    foreground: readOwnData(raw, "foreground") as A19SyntheticBoundary["foreground"],
    receipt: readOwnData(raw, "receipt") as A19SyntheticBoundary["receipt"],
  };
  return effects === undefined ? boundary : { ...boundary, effects };
}
function a19Response(action: A19ActionType, conversation: string, runId: string | null = null,
  resultRef: string | null = null, delivery: A19Response["delivery"] = null): A19Response {
  return deepFreeze({ kind: "a19-boundary-preview", synthetic: true, executable: false, action, conversation, runId, resultRef,
    dispatch: { allowed: false, performed: false }, approval: { required: true, approved: false }, delivery });
}
function a19Accepted(response: A19Response, state: A19WorkspaceState, boundary: A19SyntheticBoundary | null,
  action: A19ActionType, conversation: string, runId: string | null): A19BoundaryResult {
  if (boundary !== null && boundary.effects === undefined) {
    // Observer-only boundary; its exceptions must not turn an accepted action
    // into a false rejection. An effects-bearing host is never invoked in preview.
    try {
      boundary[action](deepFreeze({ action, conversation, runId }));
    } catch {
      // Observer failures are ignored; the accepted result and state stay authoritative.
    }
  }
  return deepFreeze({ ok: true, response, state: deepFreeze(state), effects: A19_ZERO });
}
export function previewA19Boundary(callerRaw: unknown, actionRaw: unknown, stateRaw: unknown, boundaryRaw?: unknown): A19BoundaryResult {
  try {
    const caller = readA19Caller(callerRaw); if (caller === null) return A19_REJECTED;
    const state = readA19State(stateRaw, caller.workspace); if (state === null) return A19_REJECTED;
    const boundary = boundaryRaw === undefined ? null : readA19Boundary(boundaryRaw);
    if (boundaryRaw !== undefined && boundary === null) return A19_REJECTED;
    if (!isPlainRecord(actionRaw)) return A19_REJECTED;
    const typeField = readA19Field(actionRaw, "type");
    if (typeField === null || !typeField.present || typeof typeField.value !== "string") return A19_REJECTED;
    const type = typeField.value;
    const activeConversation = authorizedA19Conversation(caller, state);
    if (activeConversation === null) return A19_REJECTED;
    if (type === "start") {
      if (!hasExactKeys(actionRaw, ["type", "runId"])) return A19_REJECTED;
      const runId = readOwnData(actionRaw, "runId");
      if (!isToken(runId) || state.runs.some((run) => run.id === runId)) return A19_REJECTED;
      const run: A19Run = { id: runId, workspace: caller.workspace, conversation: caller.conversation,
        authorizationSubject: caller.authorizationSubject, configRevision: caller.configRevision,
        bindings: { bot: caller.bot, project: caller.project, ticket: caller.ticket, flow: caller.flow }, result: null, delivered: false };
      const next = sortA19State({ ...state, runs: [...state.runs, run] });
      return a19Accepted(a19Response("start", caller.conversation, runId), next, boundary, "start", caller.conversation, runId);
    }
    if (type === "foreground") {
      if (!hasExactKeys(actionRaw, ["type"])) return A19_REJECTED;
      const next = { ...state, foreground: caller.conversation };
      return a19Accepted(a19Response("foreground", caller.conversation), next, boundary, "foreground", caller.conversation, null);
    }
    if (type === "receipt") {
      if (!hasExactKeys(actionRaw, ["type", "runId", "resultRef"])) return A19_REJECTED;
      const runId = readOwnData(actionRaw, "runId"); const resultRef = readOwnData(actionRaw, "resultRef");
      if (!isToken(runId) || !isSyntheticRef(resultRef)) return A19_REJECTED;
      const run = state.runs.find((entry) => entry.id === runId);
      if (run === undefined || run.conversation !== caller.conversation) return A19_REJECTED;
      if (!runMatchesA19(run, caller, activeConversation) || run.result !== null) return A19_REJECTED;
      if (state.runs.some((entry) => entry.id !== run.id && entry.result !== null && entry.result.ref === resultRef)) return A19_REJECTED;
      const updated: A19Run = { ...run, result: { synthetic: true, ref: resultRef } };
      const next = sortA19State({ ...state, runs: state.runs.map((entry) => entry.id === runId ? updated : entry) });
      return a19Accepted(a19Response("receipt", caller.conversation, runId, resultRef), next, boundary, "receipt", caller.conversation, runId);
    }
    if (type === "query" || type === "cancel" || type === "approve" || type === "dispatch") {
      if (!hasExactKeys(actionRaw, ["type", "runId"])) return A19_REJECTED;
      const runId = readOwnData(actionRaw, "runId");
      if (!isToken(runId)) return A19_REJECTED;
      const run = state.runs.find((entry) => entry.id === runId);
      if (run === undefined || run.conversation !== caller.conversation) return A19_REJECTED;
      if (!runMatchesA19(run, caller, activeConversation)) return A19_REJECTED;
      const resultRef = type === "query" && run.result !== null ? run.result.ref : null;
      return a19Accepted(a19Response(type, caller.conversation, run.id, resultRef), state, boundary, type, caller.conversation, run.id);
    }
    if (type === "deliver") {
      if (!hasExactKeys(actionRaw, ["type", "runId"], ["beforeReturn"])) return A19_REJECTED;
      const runIdField = readA19Field(actionRaw, "runId");
      if (runIdField === null || !runIdField.present || !isToken(runIdField.value)) return A19_REJECTED;
      const beforeField = readA19Field(actionRaw, "beforeReturn");
      if (beforeField === null) return A19_REJECTED;
      let patch: A19BeforeReturn = {};
      if (beforeField.present) { const parsed = readA19BeforeReturn(beforeField.value); if (parsed === null) return A19_REJECTED; patch = parsed; }
      const runId = runIdField.value;
      const run = state.runs.find((entry) => entry.id === runId);
      if (run === undefined || run.conversation !== caller.conversation || run.result === null) return A19_REJECTED;
      if (!runMatchesA19(run, caller, activeConversation) || run.delivered) return A19_REJECTED;
      const next = beforeField.present ? applyA19BeforeReturn(state, caller.conversation, patch) : state;
      const nextConversation = authorizedA19Conversation(caller, next);
      if (nextConversation === null || !runMatchesA19(run, caller, nextConversation)) return A19_REJECTED;
      const deliveredRun: A19Run = { ...run, delivered: true };
      const deliveredState = sortA19State({ ...next, runs: next.runs.map((entry) => entry.id === run.id ? deliveredRun : entry) });
      const delivery = { conversation: run.conversation, runId: run.id, result: run.result };
      return a19Accepted(a19Response("deliver", caller.conversation, run.id, run.result.ref, delivery), deliveredState,
        boundary, "deliver", caller.conversation, run.id);
    }
    return A19_REJECTED;
  } catch {
    return A19_REJECTED;
  }
}
