import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
registerHooks({
  resolve(specifier, context, nextResolve) {
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && specifier.endsWith(".js")) {
      try { return nextResolve(`${specifier.slice(0, -3)}.ts`, context); } catch {}
    }
    return nextResolve(specifier, context);
  },
});
const { previewSynthetic } = await import("../../core/preview/index.ts");
const { previewA19Boundary, previewEligibility } = await import("../../core/preview/eligibility.ts");
const ALPHA_CONTEXT = Object.freeze({ synthetic: true, bot: "bot-alpha", project: "project-atlas", ticket: "ticket-101", flow: "F-201" });
const ALPHA_REQUEST = Object.freeze({ bot: "bot-alpha", project: "project-atlas", ticket: "ticket-101", flow: "F-201" });
const BETA_REQUEST = Object.freeze({ bot: "bot-beta", project: "project-boreal", ticket: "ticket-202", flow: "F-201" });

const REJECTED = { ok: false, error: "ELIGIBILITY_REJECTED" };
const CTX = Object.freeze({ ...ALPHA_CONTEXT, conversation: "conversation-alpha", authorizationSubject: "subject-alpha", configRevision: "config-r1" });
const model = (ref, client, family, patch = {}) => ({ ref, client, project: CTX.project, family,
  discovery: "complete", available: true, verified: true, sourceEvidenceRef: `synthetic://evidence/${ref.slice("synthetic://".length)}`, ...patch });
const makeNode = (id, order, role, client, ref, family, patch = {}) => ({ id, order, role, client, policy: "client_default",
  defaultRef: ref, pinnedRef: null, candidates: [model(ref, client, family)], ...patch });
const BASE = Object.freeze({
  version: 1, synthetic: true, bot: CTX.bot, project: CTX.project, ticket: CTX.ticket, flow: CTX.flow,
  conversation: CTX.conversation, authorizationSubject: CTX.authorizationSubject, configRevision: CTX.configRevision,
  approvedOpenCodeFamilies: ["qwen"], nodes: [
    makeNode("N10", 1, "R-201", "Claude Code", "synthetic://claude-code/default", "claude"),
    makeNode("N20", 2, "R-202", "OpenCode", "synthetic://opencode/qwen", "qwen"),
    makeNode("N30", 3, "R-501", "Codex", "synthetic://codex/default", "gpt"),
  ],
});
const snap = (patch = {}) => ({ ...BASE, ...patch });
const nodeAt = (index, patch = {}) => snap({ nodes: BASE.nodes.map((node, i) => (i === index ? { ...node, ...patch } : node)) });
const candidateAt = (index, patch = {}, extra = []) => nodeAt(index, { candidates: [...BASE.nodes[index].candidates.map((c) => ({ ...c, ...patch })), ...extra] });
const refAt = (index, ref, patch = {}) => nodeAt(index, { defaultRef: ref, candidates: [{ ...BASE.nodes[index].candidates[0], ref, ...patch }] });
const PINNED = nodeAt(0, { policy: "pinned", pinnedRef: "synthetic://claude-code/pinned",
  candidates: [...BASE.nodes[0].candidates, model("synthetic://claude-code/pinned", "Claude Code", "claude")] });
const isDeepFrozen = (value) => value === null || typeof value !== "object" || (Object.isFrozen(value) && Reflect.ownKeys(value).every((key) => isDeepFrozen(value[key])));
const rejected = (value, label = "") => {
  assert.deepEqual(value, REJECTED, label); assert.equal(value.ok, false, label);
  assert.equal("preview" in value, false, label); assert.equal(JSON.stringify(value).includes("bot-alpha"), false, label);
};
const pinUnderDefault = (extra, pinnedRef) => { const changed = candidateAt(0, {}, [extra]);
  return snap({ nodes: changed.nodes.map((n, i) => (i === 0 ? { ...n, pinnedRef } : n)) }); };

test("valid complete synthetic snapshot previews defaults without execution", () => {
  const before = structuredClone([CTX, ALPHA_REQUEST, BASE]);
  const result = previewEligibility(CTX, ALPHA_REQUEST, BASE);
  assert.equal(result.ok, true); const { preview } = result;
  assert.equal(preview.kind, "synthetic-eligibility-preview"); assert.equal(preview.synthetic, true); assert.equal(preview.executable, false);
  assert.deepEqual(preview.dispatch, { allowed: false, performed: false });
  assert.deepEqual(preview.plan, previewSynthetic(CTX, ALPHA_REQUEST).plan);
  assert.deepEqual(preview.verification, { actualSourceVerified: false, modelVerified: false, candidateSnapshotOnly: true });
  assert.deepEqual(preview.snapshot, { version: 1, bot: "bot-alpha", project: "project-atlas", ticket: "ticket-101",
    conversation: "conversation-alpha", authorizationSubject: "subject-alpha", configRevision: "config-r1" });
  assert.deepEqual(preview.nodes.map((n) => [n.id, n.order, n.role, n.client, n.policy, n.modelRef, n.family, n.sourceEvidenceRef, n.configRevision]), [
    ["N10", 1, "R-201", "Claude Code", "client_default", "synthetic://claude-code/default", "claude", "synthetic://evidence/claude-code/default", "config-r1"],
    ["N20", 2, "R-202", "OpenCode", "client_default", "synthetic://opencode/qwen", "qwen", "synthetic://evidence/opencode/qwen", "config-r1"],
    ["N30", 3, "R-501", "Codex", "client_default", "synthetic://codex/default", "gpt", "synthetic://evidence/codex/default", "config-r1"],
  ]);
  for (const node of preview.nodes) assert.deepEqual(node.readiness, { clientDetected: true, modelDiscovered: true, executionAvailableVerified: false, actualReceiptMatched: false });
  assert.ok(isDeepFrozen(result)); assert.throws(() => { result.preview.executable = true; }, TypeError);
  assert.throws(() => { result.preview.nodes[0].modelRef = "synthetic://changed"; }, TypeError);
  assert.deepEqual([CTX, ALPHA_REQUEST, BASE], before);
});
test("pinned selection is separate and default never masks an invalid pin", () => {
  const pinned = previewEligibility(CTX, ALPHA_REQUEST, PINNED); assert.equal(pinned.ok, true);
  assert.equal(pinned.preview.nodes[0].policy, "pinned"); assert.equal(pinned.preview.nodes[0].modelRef, "synthetic://claude-code/pinned");
  const withPin = nodeAt(0, { pinnedRef: "synthetic://claude-code/pinned", candidates: PINNED.nodes[0].candidates });
  const defaulted = previewEligibility(CTX, ALPHA_REQUEST, withPin); assert.equal(defaulted.ok, true);
  assert.equal(defaulted.preview.nodes[0].policy, "client_default"); assert.equal(defaulted.preview.nodes[0].modelRef, "synthetic://claude-code/default");
  rejected(previewEligibility(CTX, ALPHA_REQUEST, nodeAt(0, { policy: "pinned", pinnedRef: null })), "missing pin");
  rejected(previewEligibility(CTX, ALPHA_REQUEST, nodeAt(0, { pinnedRef: "synthetic://claude-code/missing" })), "unknown pin under default");
  rejected(previewEligibility(CTX, ALPHA_REQUEST, pinUnderDefault(model("synthetic://claude-code/offline", "Claude Code", "claude", { discovery: "offline" }), "synthetic://claude-code/offline")), "invalid pin under default");
  const badDefault = nodeAt(0, { policy: "pinned", pinnedRef: "synthetic://claude-code/pinned",
    candidates: [model("synthetic://claude-code/default", "Claude Code", "claude", { available: false }), model("synthetic://claude-code/pinned", "Claude Code", "claude")] });
  rejected(previewEligibility(CTX, ALPHA_REQUEST, badDefault), "invalid default under pinned");
});
test("requests stay four-field and legacy routing fields reject without leakage", () => {
  const cases = [
    ["request routing group", CTX, { ...ALPHA_REQUEST, routingGroup: "bot-alpha" }, BASE],
    ["snapshot routing group", CTX, ALPHA_REQUEST, snap({ routingGroup: "legacy" })],
    ["node routing group", CTX, ALPHA_REQUEST, nodeAt(0, { routingGroup: "legacy" })],
    ["candidate routing group", CTX, ALPHA_REQUEST, candidateAt(0, { routingGroup: "legacy" })],
    ["cross bot", CTX, BETA_REQUEST, BASE],
  ];
  for (const [name, ctx, req, snapshot] of cases) rejected(previewEligibility(ctx, req, snapshot), name);
  const first = previewEligibility(CTX, ALPHA_REQUEST, snap({ routingGroup: "legacy" }));
  const second = previewEligibility(CTX, ALPHA_REQUEST, snap({ routingGroup: "legacy" }));
  assert.equal(first, second); assert.ok(isDeepFrozen(first));
});
test("caller and snapshot bindings, freshness and version must all match", () => {
  const cases = [
    ["non-synthetic caller", { ...CTX, synthetic: false }, ALPHA_REQUEST, BASE],
    ["missing conversation", { ...CTX, conversation: undefined }, ALPHA_REQUEST, BASE],
    ["blank subject", { ...CTX, authorizationSubject: " " }, ALPHA_REQUEST, BASE],
    ["non-F-201 caller", { ...CTX, flow: "F-202" }, { ...ALPHA_REQUEST, flow: "F-202" }, { ...BASE, flow: "F-202" }],
    ["caller extra field", { ...CTX, routingGroup: "legacy" }, ALPHA_REQUEST, BASE],
    ["snapshot bot", CTX, ALPHA_REQUEST, snap({ bot: "bot-beta" })],
    ["snapshot project", CTX, ALPHA_REQUEST, snap({ project: "project-boreal" })],
    ["snapshot ticket", CTX, ALPHA_REQUEST, snap({ ticket: "ticket-202" })],
    ["snapshot conversation", CTX, ALPHA_REQUEST, snap({ conversation: "conversation-other" })],
    ["snapshot subject", CTX, ALPHA_REQUEST, snap({ authorizationSubject: "subject-other" })],
    ["stale config revision", CTX, ALPHA_REQUEST, snap({ configRevision: "config-r0" })],
    ["snapshot non-synthetic", CTX, ALPHA_REQUEST, snap({ synthetic: false })],
    ["unsupported snapshot version", CTX, ALPHA_REQUEST, snap({ version: 2 })],
    ["snapshot extra field", CTX, ALPHA_REQUEST, snap({ generation: 2 })],
    ["snapshot not object", CTX, ALPHA_REQUEST, null],
    ["nodes not array", CTX, ALPHA_REQUEST, snap({ nodes: {} })],
  ];
  for (const [name, ctx, req, snapshot] of cases) rejected(previewEligibility(ctx, req, snapshot), name);
  const betaCtx = { ...CTX, bot: "bot-beta", project: "project-boreal", ticket: "ticket-202" };
  const betaSnap = snap({ bot: betaCtx.bot, project: betaCtx.project, ticket: betaCtx.ticket,
    nodes: BASE.nodes.map((n) => ({ ...n, candidates: n.candidates.map((c) => ({ ...c, project: betaCtx.project })) })) });
  const beta = previewEligibility(betaCtx, BETA_REQUEST, betaSnap); assert.equal(beta.ok, true);
  assert.deepEqual(beta.preview.plan.bindings, { bot: "bot-beta", project: "project-boreal", ticket: "ticket-202", flow: "F-201" });
});
test("snapshot nodes and clients must exactly match the F-201 plan", () => {
  const at = (patch) => BASE.nodes.map((n, i) => (i === 0 ? { ...n, ...patch } : n));
  const badNodes = [
    ["missing node", BASE.nodes.slice(0, 2)], ["extra node", [...BASE.nodes, BASE.nodes[0]]],
    ["duplicate node", [BASE.nodes[0], BASE.nodes[0], BASE.nodes[2]]], ["reordered nodes", [BASE.nodes[1], BASE.nodes[0], BASE.nodes[2]]],
    ["wrong role", at({ role: "R-999" })], ["wrong order", at({ order: 9 })],
    ["wrong node client", at({ client: "OpenCode" })], ["fourth engine", at({ client: "Gemini CLI" })],
  ];
  for (const [name, nodes] of badNodes) rejected(previewEligibility(CTX, ALPHA_REQUEST, snap({ nodes })), name);
  rejected(previewEligibility(CTX, ALPHA_REQUEST, candidateAt(0, { client: "Codex" })), "cross-client candidate");
  rejected(previewEligibility(CTX, ALPHA_REQUEST, candidateAt(0, { project: "project-boreal" })), "cross-project candidate");
  rejected(previewEligibility(CTX, ALPHA_REQUEST, candidateAt(1, { client: "Claude Code", family: "claude" })), "OpenCode node with Claude candidate");
});
test("families are explicit, engine-bound and OpenCode only accepts approved others", () => {
  rejected(previewEligibility(CTX, ALPHA_REQUEST, candidateAt(0, { family: "gpt" })), "Claude Code with GPT");
  rejected(previewEligibility(CTX, ALPHA_REQUEST, candidateAt(0, { family: "qwen" })), "Claude Code with other");
  rejected(previewEligibility(CTX, ALPHA_REQUEST, candidateAt(2, { family: "claude" })), "Codex with Claude");
  rejected(previewEligibility(CTX, ALPHA_REQUEST, candidateAt(1, { family: "gemini" })), "unapproved OpenCode family");
  rejected(previewEligibility(CTX, ALPHA_REQUEST, candidateAt(1, { family: "Claude" })), "OpenCode Claude casing");
  for (const [approved, label] of [[["claude", "qwen"], "Claude approval forbidden"], [["gpt"], "GPT approval forbidden"],
    [["qwen", "qwen"], "duplicate approval"], [[" "], "blank approval"], ["qwen", "approval not array"]])
    rejected(previewEligibility(CTX, ALPHA_REQUEST, snap({ approvedOpenCodeFamilies: approved })), label);
  const other = refAt(1, "synthetic://opencode/deepseek", { family: "deepseek" });
  const approvedOther = previewEligibility(CTX, ALPHA_REQUEST, snap({ approvedOpenCodeFamilies: ["qwen", "deepseek"], nodes: other.nodes }));
  assert.equal(approvedOther.ok, true); assert.equal(approvedOther.preview.nodes[1].family, "deepseek");
});
test("incomplete, offline, unavailable, unverified and evidence-less candidates block", () => {
  for (const discovery of ["reading", "incomplete", "unreadable", "revoked", "offline", "unknown"]) rejected(previewEligibility(CTX, ALPHA_REQUEST, candidateAt(0, { discovery })), discovery);
  const bad = [["unavailable", { available: false }], ["unverified", { verified: false }],
    ["missing evidence", { sourceEvidenceRef: "" }], ["non-synthetic evidence", { sourceEvidenceRef: "real-config:/secret" }]];
  for (const [name, patch] of bad) rejected(previewEligibility(CTX, ALPHA_REQUEST, candidateAt(0, patch)), name);
  rejected(previewEligibility(CTX, ALPHA_REQUEST, refAt(0, "Claude Default")), "display-name ref");
  rejected(previewEligibility(CTX, ALPHA_REQUEST, refAt(0, "claude-default")), "non-synthetic ref");
  rejected(previewEligibility(CTX, ALPHA_REQUEST, nodeAt(0, { defaultRef: "synthetic://claude-code/missing" })), "unresolved reference");
  rejected(previewEligibility(CTX, ALPHA_REQUEST, candidateAt(0, {}, [model("synthetic://claude-code/unused", "Claude Code", "claude", { discovery: "offline" })])), "offline non-selected candidate");
});
test("duplicate and conflicting candidate references reject within one client domain", () => {
  rejected(previewEligibility(CTX, ALPHA_REQUEST, candidateAt(0, {}, [model("synthetic://claude-code/default", "Claude Code", "claude")])), "identical duplicate");
  rejected(previewEligibility(CTX, ALPHA_REQUEST, candidateAt(0, {}, [model("synthetic://claude-code/default", "Claude Code", "claude", { family: "gpt", available: false })])), "conflicting duplicate");
  const evidenceOnly = nodeAt(0, { candidates: [model("synthetic://claude-code/default", "Claude Code", "claude", { sourceEvidenceRef: "synthetic://evidence/ref-a-01-one" }),
    model("synthetic://claude-code/default", "Claude Code", "claude", { sourceEvidenceRef: "synthetic://evidence/ref-a-01-two" })] });
  rejected(previewEligibility(CTX, ALPHA_REQUEST, evidenceOnly), "REF-A-01 evidence-only same-domain duplicate");
  const crossNode = snap({ nodes: BASE.nodes.map((n, i) => (i === 2 ? { ...n, defaultRef: "synthetic://claude-code/default",
    candidates: [model("synthetic://claude-code/default", "Codex", "gpt")] } : n)) });
  const cross = previewEligibility(CTX, ALPHA_REQUEST, crossNode);
  assert.equal(cross.ok, true); assert.deepEqual([cross.preview.nodes[0].modelRef, cross.preview.nodes[2].modelRef, cross.preview.nodes[2].client, cross.preview.nodes[2].family], ["synthetic://claude-code/default", "synthetic://claude-code/default", "Codex", "gpt"]);
});
test("invalid shapes and accessors reject uniformly while inputs stay untouched", () => {
  const accessor = { ...BASE }; Object.defineProperty(accessor, "nodes", { enumerable: true, get: () => BASE.nodes });
  rejected(previewEligibility(CTX, ALPHA_REQUEST, accessor), "snapshot accessor");
  const nodeAccessor = { ...BASE.nodes[0] }; Object.defineProperty(nodeAccessor, "client", { enumerable: true, get: () => "Claude Code" });
  rejected(previewEligibility(CTX, ALPHA_REQUEST, snap({ nodes: [nodeAccessor, BASE.nodes[1], BASE.nodes[2]] })), "node accessor");
  rejected(previewEligibility(CTX, ALPHA_REQUEST, snap({ nodes: [null, BASE.nodes[1], BASE.nodes[2]] })), "null node");
  rejected(previewEligibility(CTX, ALPHA_REQUEST, snap({ nodes: BASE.nodes.map((n, i) => (i === 0 ? { ...n, candidates: [null] } : n)) })), "null candidate");
  rejected(previewEligibility(undefined, ALPHA_REQUEST, BASE), "missing caller");
  rejected(previewEligibility(CTX, ALPHA_REQUEST, undefined), "missing snapshot");
  const before = structuredClone([CTX, ALPHA_REQUEST, BASE]);
  const first = previewEligibility(CTX, ALPHA_REQUEST, BASE); const second = previewEligibility(CTX, ALPHA_REQUEST, BASE);
  assert.equal(first.ok, true); assert.notEqual(first, second);
  assert.deepEqual(first, second); assert.deepEqual([CTX, ALPHA_REQUEST, BASE], before);
});
test("B-01 arrays require dense own data elements without getters or custom iterators", () => {
  const targets = [
    ["nodes", BASE.nodes, (a) => snap({ nodes: a })],
    ["candidates", BASE.nodes[0].candidates, (a) => snap({ nodes: BASE.nodes.map((n, i) => (i === 0 ? { ...n, candidates: a } : n)) })],
    ["approved families", BASE.approvedOpenCodeFamilies, (a) => snap({ approvedOpenCodeFamilies: a })],
  ];
  for (const [name, items, build] of targets) {
    let getterCalls = 0;
    const hole = [...items]; delete hole[0];
    const accessor = [...items];
    Object.defineProperty(accessor, 0, { enumerable: true, get() { getterCalls += 1; return items[0]; } });
    for (const [kind, array] of [["hole", hole], ["accessor", accessor]]) {
      const before = Object.getOwnPropertyDescriptors(array);
      rejected(previewEligibility(CTX, ALPHA_REQUEST, build(array)), `${name} ${kind}`);
      assert.deepEqual({ getterCalls, descriptors: Object.getOwnPropertyDescriptors(array) }, { getterCalls: 0, descriptors: before }, `${name} ${kind} side effects`);
    }
    let iteratorGets = 0;
    const custom = [...items];
    Object.defineProperty(custom, Symbol.iterator, { configurable: true, get() { iteratorGets += 1; throw new Error("custom iterator used"); } });
    const before = Object.getOwnPropertyDescriptors(custom);
    const result = previewEligibility(CTX, ALPHA_REQUEST, build(custom));
    assert.deepEqual({ ok: result.ok, iteratorGets, descriptors: Object.getOwnPropertyDescriptors(custom) }, { ok: true, iteratorGets: 0, descriptors: before }, `${name} custom iterator`);
  }
});
test("B-02 pinned policy rejects missing pinnedRef while default stays valid", () => {
  rejected(previewEligibility(CTX, ALPHA_REQUEST, nodeAt(0, { policy: "pinned", pinnedRef: "synthetic://claude-code/missing" })), "missing pinned ref");
  const pinned = previewEligibility(CTX, ALPHA_REQUEST, PINNED); const normal = previewEligibility(CTX, ALPHA_REQUEST, BASE);
  assert.equal(pinned.ok, true); assert.equal(pinned.preview.nodes[0].modelRef, "synthetic://claude-code/pinned");
  assert.equal(normal.ok, true); assert.equal(normal.preview.nodes[0].modelRef, "synthetic://claude-code/default");
});
test("REF-A same stable ref resolves per client with own evidence; foreign-only pin rejects", () => {
  const shared = "synthetic://shared/model-x";
  const claudePinned = model(shared, "Claude Code", "claude", { sourceEvidenceRef: "synthetic://evidence/claude/pinned" });
  const claudeDefault = model("synthetic://claude-code/default", "Claude Code", "claude", { sourceEvidenceRef: "synthetic://evidence/claude/default" });
  const codexShared = model(shared, "Codex", "gpt", { sourceEvidenceRef: "synthetic://evidence/codex/shared" });
  const n10 = { ...BASE.nodes[0], policy: "pinned", defaultRef: claudeDefault.ref, pinnedRef: shared, candidates: [claudeDefault, claudePinned] };
  const n30 = { ...BASE.nodes[2], defaultRef: shared, pinnedRef: null, candidates: [codexShared] };
  const result = previewEligibility(CTX, ALPHA_REQUEST, snap({ nodes: [n10, BASE.nodes[1], n30] }));
  assert.equal(result.ok, true);
  const [a, b, c] = result.preview.nodes;
  assert.deepEqual([a.client, a.policy, a.family, a.modelRef, a.sourceEvidenceRef], ["Claude Code", "pinned", "claude", shared, claudePinned.sourceEvidenceRef]);
  assert.deepEqual([b.client, b.policy, b.family, b.modelRef, b.sourceEvidenceRef], ["OpenCode", "client_default", "qwen", "synthetic://opencode/qwen", "synthetic://evidence/opencode/qwen"]);
  assert.deepEqual([c.client, c.policy, c.family, c.modelRef, c.sourceEvidenceRef], ["Codex", "client_default", "gpt", shared, codexShared.sourceEvidenceRef]);
  assert.notEqual(a.sourceEvidenceRef, claudeDefault.sourceEvidenceRef); assert.notEqual(n10.defaultRef, n10.pinnedRef);
  assert.notEqual(a.sourceEvidenceRef, c.sourceEvidenceRef); assert.equal(result.preview.executable, false);
  assert.deepEqual(result.preview.dispatch, { allowed: false, performed: false });
  const foreignOnly = snap({ nodes: [{ ...BASE.nodes[0], policy: "pinned", pinnedRef: shared }, BASE.nodes[1], n30] });
  rejected(previewEligibility(CTX, ALPHA_REQUEST, foreignOnly), "pinned ref exists only on other client");
});

// --- T01b-3 A19 synthetic conversation boundary ---
const A19_ZERO = Object.freeze({ starts: 0, externalSessions: 0, backgroundTasks: 0, approvals: 0, modelRequests: 0, businessWrites: 0 });
const A19_REJECTED = Object.freeze({ ok: false, error: "BOUNDARY_REJECTED", effects: A19_ZERO });
const A19_WORKSPACE = "workspace-synth";
const A19_ACTIONS = ["start", "query", "cancel", "approve", "dispatch", "deliver", "foreground", "receipt"];
const a19Bindings = (patch = {}) => ({ bot: "bot-alpha", project: "project-atlas", ticket: "ticket-101", flow: "F-201", ...patch });
const a19Conv = (conversation, subject, patch = {}) => ({ conversation, archived: false,
  authorization: { subject, revoked: false }, configRevision: "config-r1", bindings: a19Bindings(), ...patch });
const a19Caller = (conversation, subject, patch = {}) => ({ synthetic: true, workspace: A19_WORKSPACE,
  conversation, authorizationSubject: subject, configRevision: "config-r1", ...a19Bindings(), ...patch });
const CALLER_A = Object.freeze(a19Caller("conversation-alpha", "subject-alpha"));
const CALLER_B = Object.freeze(a19Caller("conversation-beta", "subject-beta"));
const A19_STATE = Object.freeze({ workspace: A19_WORKSPACE, foreground: null,
  conversations: [a19Conv("conversation-alpha", "subject-alpha"), a19Conv("conversation-beta", "subject-beta")], runs: [] });
const A19_RUN_A = "run-alpha-1", A19_RUN_B = "run-beta-1", A19_REF_A = "synthetic://result/alpha", A19_REF_B = "synthetic://result/beta";
const a19Start = (runId) => ({ type: "start", runId });
const a19Receipt = (runId, resultRef) => ({ type: "receipt", runId, resultRef });
const a19Action = (type, runId = A19_RUN_A, resultRef = A19_REF_A) => type === "start" ? a19Start(runId)
  : type === "receipt" ? a19Receipt(runId, resultRef) : type === "foreground" ? { type } : { type, runId };
const a19Rejected = (value, label = "", needles = []) => {
  assert.deepEqual(value, A19_REJECTED, label); assert.equal("state" in value, false, label); assert.equal("response" in value, false, label);
  for (const needle of [A19_RUN_A, A19_RUN_B, A19_REF_A, A19_REF_B, "conversation-alpha", "conversation-beta",
    "subject-alpha", "subject-beta", ...needles])
    assert.equal(JSON.stringify(value).includes(needle), false, `${label} leaks ${needle}`);
};
const a19Step = (caller, action, state, boundary) => {
  const result = previewA19Boundary(caller, action, state, boundary);
  assert.equal(result.ok, true, `${caller.conversation} ${action.type}`); return result;
};
const a19CompletedRunA = (boundary) => {
  const started = a19Step(CALLER_A, a19Start(A19_RUN_A), A19_STATE, boundary);
  return a19Step(CALLER_A, a19Receipt(A19_RUN_A, A19_REF_A), started.state, boundary);
};
const a19TwoCompletedRuns = (boundary) => {
  const a = a19CompletedRunA(boundary);
  const bStart = a19Step(CALLER_B, a19Start(A19_RUN_B), a.state, boundary);
  return a19Step(CALLER_B, a19Receipt(A19_RUN_B, A19_REF_B), bStart.state, boundary);
};
const A19_WRITE_ACTIONS = ["dispatch", "deliver", "receipt"];
const makeA19Boundary = () => {
  const calls = []; const businessWrites = [];
  const boundary = Object.freeze(Object.fromEntries(A19_ACTIONS.map((method) => [method, (call) => {
    calls.push({ method, call });
    if (A19_WRITE_ACTIONS.includes(method)) businessWrites.push({ method, call });
  }])));
  return { boundary, calls, businessWrites };
};
test("A19 interleaved conversations keep foreground separate and deliver only to origin", () => {
  const state = a19TwoCompletedRuns().state;
  const switched = a19Step(CALLER_B, { type: "foreground" }, state);
  assert.equal(switched.state.foreground, "conversation-beta");
  const runA = switched.state.runs.find((r) => r.id === A19_RUN_A);
  assert.deepEqual([runA.conversation, runA.authorizationSubject, runA.configRevision, runA.bindings],
    ["conversation-alpha", "subject-alpha", "config-r1", a19Bindings()]);
  assert.equal(switched.state.runs.find((r) => r.id === A19_RUN_B).conversation, "conversation-beta");
  const delivered = a19Step(CALLER_A, { type: "deliver", runId: A19_RUN_A }, switched.state);
  assert.deepEqual(delivered.response.delivery, { conversation: "conversation-alpha", runId: A19_RUN_A,
    result: { synthetic: true, ref: A19_REF_A } });
  assert.equal(JSON.stringify(delivered.response).includes("conversation-beta"), false);
  assert.equal(JSON.stringify(delivered.response).includes(A19_RUN_B), false);
  const betaDelivered = a19Step(CALLER_B, { type: "deliver", runId: A19_RUN_B }, switched.state);
  assert.equal(betaDelivered.response.delivery.conversation, "conversation-beta");
});
test("A19 pending runs require synthetic receipt before delivery and receipt is single-use", () => {
  const started = a19Step(CALLER_A, a19Start(A19_RUN_A), A19_STATE);
  assert.equal(started.state.runs[0].result, null);
  assert.equal("resultRef" in started.response, true); assert.equal(started.response.resultRef, null);
  a19Rejected(previewA19Boundary(CALLER_A, { type: "deliver", runId: A19_RUN_A }, started.state), "deliver pending");
  const received = a19Step(CALLER_A, a19Receipt(A19_RUN_A, A19_REF_A), started.state);
  assert.deepEqual(received.state.runs[0].result, { synthetic: true, ref: A19_REF_A });
  assert.equal(received.response.action, "receipt"); assert.equal(received.response.resultRef, A19_REF_A);
  a19Rejected(previewA19Boundary(CALLER_A, a19Receipt(A19_RUN_A, "synthetic://result/other"), received.state), "duplicate receipt");
  const delivered = a19Step(CALLER_A, { type: "deliver", runId: A19_RUN_A }, received.state);
  assert.equal(delivered.response.delivery.result.ref, A19_REF_A);
});
test("A19 cross-conversation query cancel approve dispatch deliver and receipt reject without leakage", () => {
  const completed = a19CompletedRunA();
  const startedB = a19Step(CALLER_B, a19Start(A19_RUN_B), A19_STATE);
  const state = completed.state; const before = structuredClone(state);
  for (const type of ["query", "cancel", "approve", "dispatch", "deliver", "receipt"]) {
    const action = type === "receipt" ? a19Receipt(A19_RUN_B, A19_REF_B) : { type, runId: A19_RUN_A };
    const caller = type === "receipt" ? CALLER_A : CALLER_B;
    a19Rejected(previewA19Boundary(caller, action, state), `${caller.conversation} ${type}`);
  }
  a19Rejected(previewA19Boundary(CALLER_B, a19Receipt(A19_RUN_A, A19_REF_B), startedB.state), "cross late receipt");
  for (const type of ["query", "cancel", "approve", "dispatch"]) {
    const own = a19Step(CALLER_A, { type, runId: A19_RUN_A }, state);
    assert.equal(own.response.executable, false); assert.equal(own.response.conversation, "conversation-alpha");
    assert.deepEqual(own.response.dispatch, { allowed: false, performed: false });
    assert.deepEqual(own.effects, A19_ZERO);
  }
  a19Rejected(previewA19Boundary(CALLER_A, { type: "query", runId: "run-missing" }, state), "unknown run");
  assert.deepEqual(state, before);
});
test("A19 runs retain start bindings and reject replay after synchronized identity or config updates", () => {
  const updates = [
    ["subject", { authorizationSubject: "subject-alpha-v2" }, { authorization: { subject: "subject-alpha-v2", revoked: false } }],
    ["config revision", { configRevision: "config-r2" }, { configRevision: "config-r2" }],
    ["bindings", { bot: "bot-beta", project: "project-boreal", ticket: "ticket-202" },
      { bindings: a19Bindings({ bot: "bot-beta", project: "project-boreal", ticket: "ticket-202" }) }],
  ];
  for (const [name, callerPatch, convPatch] of updates) {
    const completed = a19CompletedRunA().state;
    const nextCaller = { ...CALLER_A, ...callerPatch };
    const nextState = { ...completed, conversations: completed.conversations.map((c) =>
      c.conversation === "conversation-alpha" ? { ...c, ...convPatch } : c) };
    for (const type of ["query", "cancel", "approve", "dispatch", "deliver"])
      a19Rejected(previewA19Boundary(nextCaller, { type, runId: A19_RUN_A }, nextState), `${name} replay ${type}`);
    const pending = a19Step(CALLER_A, a19Start(A19_RUN_A), A19_STATE).state;
    const nextPending = { ...pending, conversations: pending.conversations.map((c) =>
      c.conversation === "conversation-alpha" ? { ...c, ...convPatch } : c) };
    const before = structuredClone(nextPending);
    a19Rejected(previewA19Boundary(nextCaller, a19Receipt(A19_RUN_A, "synthetic://result/replayed"), nextPending), `${name} late receipt`);
    assert.equal(nextPending.runs[0].result, null); assert.deepEqual(nextPending, before);
    const fresh = a19Step(nextCaller, a19Start("run-alpha-fresh"), nextState);
    assert.equal(fresh.state.runs.find((r) => r.id === "run-alpha-fresh").configRevision, nextCaller.configRevision);
  }
});
test("A19 archive revoke config revision and binding changes before return block delivery", () => {
  const state = a19CompletedRunA().state; const before = structuredClone(state);
  const races = [
    ["archive", { archive: true }], ["revoke", { revoke: true }], ["config revision", { configRevision: "config-r2" }],
    ["binding revision", { bindings: a19Bindings({ bot: "bot-hijacked" }) }],
  ];
  for (const [name, beforeReturn] of races)
    a19Rejected(previewA19Boundary(CALLER_A, { type: "deliver", runId: A19_RUN_A, beforeReturn }, state), name);
  const states = [
    ["archived state", { ...state, conversations: state.conversations.map((c) => c.conversation === "conversation-alpha" ? { ...c, archived: true } : c) }],
    ["revoked state", { ...state, conversations: state.conversations.map((c) => c.conversation === "conversation-alpha" ? { ...c, authorization: { ...c.authorization, revoked: true } } : c) }],
    ["stale state revision", { ...state, conversations: state.conversations.map((c) => c.conversation === "conversation-alpha" ? { ...c, configRevision: "config-r2" } : c) }],
    ["changed state bindings", { ...state, conversations: state.conversations.map((c) => c.conversation === "conversation-alpha" ? { ...c, bindings: a19Bindings({ ticket: "ticket-202" }) } : c) }],
  ];
  for (const [name, mutated] of states) a19Rejected(previewA19Boundary(CALLER_A, { type: "deliver", runId: A19_RUN_A }, mutated), name);
  a19Step(CALLER_A, { type: "deliver", runId: A19_RUN_A }, state);
  assert.deepEqual(state, before);
});
test("A19 late synthetic receipts after invalidating lifecycle reject without writing result", () => {
  const pending = a19Step(CALLER_A, a19Start(A19_RUN_A), A19_STATE).state;
  const lateRef = "synthetic://result/late-receipt";
  const cases = [
    ["archive", CALLER_A, { ...pending, conversations: pending.conversations.map((c) => c.conversation === "conversation-alpha" ? { ...c, archived: true } : c) }],
    ["revoke", CALLER_A, { ...pending, conversations: pending.conversations.map((c) => c.conversation === "conversation-alpha" ? { ...c, authorization: { ...c.authorization, revoked: true } } : c) }],
    ["config revision", { ...CALLER_A, configRevision: "config-r2" }, { ...pending, conversations: pending.conversations.map((c) => c.conversation === "conversation-alpha" ? { ...c, configRevision: "config-r2" } : c) }],
    ["binding revision", { ...CALLER_A, bot: "bot-beta" }, { ...pending, conversations: pending.conversations.map((c) => c.conversation === "conversation-alpha" ? { ...c, bindings: a19Bindings({ bot: "bot-beta" }) } : c) }],
  ];
  for (const [name, caller, state] of cases) {
    const before = structuredClone(state); const recorder = makeA19Boundary();
    a19Rejected(previewA19Boundary(caller, a19Receipt(A19_RUN_A, lateRef), state, recorder.boundary), name, [lateRef]);
    assert.equal(state.runs[0].result, null, `${name} wrote result`); assert.deepEqual(state, before);
    assert.equal(recorder.calls.length, 0, `${name} stub called`); assert.equal(recorder.businessWrites.length, 0);
  }
});
test("A19 strict beforeReturn parsing rejects accessors and non-enumerable fields", () => {
  const state = a19CompletedRunA().state; const before = structuredClone(state);
  const fieldCases = ["archive", "revoke", "configRevision", "bindings"];
  const fieldValue = (field) => field === "archive" || field === "revoke" ? true
    : field === "configRevision" ? "config-r2" : a19Bindings({ bot: "bot-hijacked" });
  for (const field of fieldCases) for (const mode of ["getter", "non-enumerable"]) {
    let getterCalls = 0; const beforeReturn = {};
    if (mode === "getter") Object.defineProperty(beforeReturn, field, { enumerable: true, configurable: true,
      get() { getterCalls += 1; return fieldValue(field); } });
    else Object.defineProperty(beforeReturn, field, { enumerable: false, configurable: true, writable: true, value: fieldValue(field) });
    const recorder = makeA19Boundary();
    a19Rejected(previewA19Boundary(CALLER_A, { type: "deliver", runId: A19_RUN_A, beforeReturn }, state, recorder.boundary),
      `${field} ${mode}`, ["bot-hijacked", "config-r2"]);
    assert.equal(getterCalls, 0, `${field} ${mode} invoked getter`);
    assert.equal(recorder.calls.length, 0); assert.equal(recorder.businessWrites.length, 0);
  }
  for (const mode of ["getter", "non-enumerable"]) {
    let getterCalls = 0; const action = { type: "deliver", runId: A19_RUN_A };
    if (mode === "getter") Object.defineProperty(action, "beforeReturn", { enumerable: true, configurable: true,
      get() { getterCalls += 1; return {}; } });
    else Object.defineProperty(action, "beforeReturn", { enumerable: false, configurable: true, writable: true, value: {} });
    const recorder = makeA19Boundary();
    a19Rejected(previewA19Boundary(CALLER_A, action, state, recorder.boundary), `beforeReturn ${mode}`);
    assert.equal(getterCalls, 0, `beforeReturn ${mode} invoked getter`);
    assert.equal(recorder.calls.length, 0); assert.equal(recorder.businessWrites.length, 0);
  }
  assert.deepEqual(state, before);
});
test("A19 untrusted callers zero every action, stub call, business write and mutation", () => {
  const state = a19CompletedRunA().state; const before = structuredClone(state);
  const convA = state.conversations.find((c) => c.conversation === "conversation-alpha");
  const untrusted = [
    ["non-synthetic", { ...CALLER_A, synthetic: false }, state],
    ["wrong workspace", { ...CALLER_A, workspace: "workspace-other" }, state],
    ["spoofed subject", { ...CALLER_A, authorizationSubject: "subject-beta" }, state],
    ["stale revision", { ...CALLER_A, configRevision: "config-r0" }, state],
    ["binding mismatch", { ...CALLER_A, project: "project-boreal" }, state],
    ["missing conversation", CALLER_A, { ...state, conversations: [state.conversations[1]], runs: [] }],
    ["archived", CALLER_A, { ...state, conversations: state.conversations.map((c) => c === convA ? { ...c, archived: true } : c) }],
    ["revoked", CALLER_A, { ...state, conversations: state.conversations.map((c) => c === convA ? { ...c, authorization: { ...c.authorization, revoked: true } } : c) }],
    ["non-F-201", { ...CALLER_A, flow: "F-202" }, state],
    ["caller extra key", { ...CALLER_A, routingGroup: "legacy" }, state],
    ["null caller", null, state],
  ];
  for (const [name, caller, snapshot] of untrusted) for (const type of A19_ACTIONS) {
    const recorder = makeA19Boundary();
    const result = previewA19Boundary(caller, a19Action(type, type === "start" ? "run-evil" : A19_RUN_A, "synthetic://result/evil"), snapshot, recorder.boundary);
    assert.deepEqual(result, A19_REJECTED, `${name} ${type}`);
    assert.deepEqual(Object.keys(result.effects).sort(), Object.keys(A19_ZERO).sort());
    assert.equal(Object.values(result.effects).every((n) => n === 0), true, `${name} effects`);
    assert.equal("state" in result, false, name);
    assert.equal(recorder.calls.length, 0, `${name} ${type} stub called`);
    assert.equal(recorder.businessWrites.length, 0, `${name} ${type} business write`);
  }
  assert.deepEqual(state, before);
  const startRecorder = makeA19Boundary();
  const start = a19Step(CALLER_A, a19Start("run-new"), state, startRecorder.boundary);
  assert.equal(startRecorder.calls.length, 1); assert.equal(startRecorder.calls[0].method, "start");
  assert.equal(startRecorder.businessWrites.length, 0);
});
test("A19 external synthetic boundary stub records only authorized accepted calls", () => {
  const recorder = makeA19Boundary(); let state = A19_STATE; const calls = recorder.calls;
  const runAccepted = (caller, action, method) => {
    const count = calls.length; const result = previewA19Boundary(caller, action, state, recorder.boundary);
    assert.equal(result.ok, true, method); state = result.state;
    assert.equal(calls.length, count + 1, method); assert.equal(calls.at(-1).method, method);
    assert.deepEqual(calls.at(-1).call, { action: method, conversation: caller.conversation,
      runId: action.runId ?? null });
  };
  runAccepted(CALLER_A, a19Start(A19_RUN_A), "start");
  runAccepted(CALLER_A, a19Receipt(A19_RUN_A, A19_REF_A), "receipt");
  for (const type of ["query", "cancel", "approve", "dispatch"]) runAccepted(CALLER_A, { type, runId: A19_RUN_A }, type);
  runAccepted(CALLER_A, { type: "deliver", runId: A19_RUN_A }, "deliver");
  runAccepted(CALLER_A, { type: "foreground" }, "foreground");
  const beforeCalls = calls.length;
  const beforeWrites = recorder.businessWrites.length;
  assert.equal(beforeWrites, 3, "accepted receipt, dispatch and deliver hit business write paths");
  for (const type of A19_ACTIONS) {
    const action = type === "foreground" ? { type, extra: true } : a19Action(type, A19_RUN_A);
    a19Rejected(previewA19Boundary(CALLER_B, action, state, recorder.boundary), `reject ${type}`);
  }
  a19Rejected(previewA19Boundary(CALLER_B, { type: "deliver", runId: A19_RUN_A, beforeReturn: { archive: true } }, state, recorder.boundary), "reject race");
  assert.equal(calls.length, beforeCalls); assert.equal(recorder.businessWrites.length, beforeWrites);
});
test("A19 missing caller conversation rejects authorization on schema-valid state", () => {
  const betaOnly = { workspace: A19_WORKSPACE, foreground: "conversation-beta",
    conversations: [a19Conv("conversation-beta", "subject-beta")], runs: [] };
  const valid = a19Step(CALLER_B, { type: "foreground" }, betaOnly);
  assert.equal(valid.state.foreground, "conversation-beta");
  const recorder = makeA19Boundary();
  a19Rejected(previewA19Boundary(CALLER_A, a19Start("run-alpha-missing"), betaOnly, recorder.boundary), "missing caller conversation");
  assert.equal(recorder.calls.length, 0); assert.equal(recorder.businessWrites.length, 0);
});
test("A19 repeated and reordered unrelated arrivals stay deterministic and inputs stay untouched", () => {
  const first = a19Step(CALLER_A, a19Start(A19_RUN_A), A19_STATE);
  const firstAgain = a19Step(CALLER_A, a19Start(A19_RUN_A), A19_STATE);
  assert.deepEqual(firstAgain, first); assert.notEqual(firstAgain, first);
  const ab = previewA19Boundary(CALLER_B, a19Start(A19_RUN_B), first.state);
  const bFirst = previewA19Boundary(CALLER_B, a19Start(A19_RUN_B), A19_STATE);
  const ba = previewA19Boundary(CALLER_A, a19Start(A19_RUN_A), bFirst.state);
  assert.equal(ab.ok, true); assert.equal(ba.ok, true); assert.deepEqual(ab.state, ba.state);
  a19Rejected(previewA19Boundary(CALLER_A, a19Start(A19_RUN_A), first.state), "duplicate start");
  const state = a19TwoCompletedRuns().state; const before = structuredClone(state);
  const q1 = a19Step(CALLER_A, { type: "query", runId: A19_RUN_A }, state);
  const q2 = a19Step(CALLER_A, { type: "query", runId: A19_RUN_A }, state);
  assert.deepEqual(q1, q2); assert.ok(isDeepFrozen(q1)); assert.ok(isDeepFrozen(ab));
  assert.throws(() => { q1.response.executable = true; }, TypeError);
  assert.throws(() => { ab.state.runs[0].id = "changed"; }, TypeError);
  assert.deepEqual(state, before);
});
test("A19 observer callback exceptions never turn accepted actions into false rejections", () => {
  const assertConsistentStart = (result) => {
    assert.equal(result.ok, true);
    assert.equal(result.response.action, "start");
    assert.deepEqual(result.effects, A19_ZERO);
    const run = result.state.runs.find((entry) => entry.id === A19_RUN_A);
    assert.ok(run);
    assert.equal(run.result, null);
    assert.deepEqual([run.conversation, run.authorizationSubject, run.configRevision, run.bindings],
      ["conversation-alpha", "subject-alpha", "config-r1", a19Bindings()]);
  };
  const recorded = [];
  const recordThenThrow = Object.freeze(Object.fromEntries(A19_ACTIONS.map((method) => [method, (call) => {
    recorded.push({ method, call });
    throw new Error("observer-recorded-then-threw");
  }])));
  const started = previewA19Boundary(CALLER_A, a19Start(A19_RUN_A), A19_STATE, recordThenThrow);
  assertConsistentStart(started);
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].method, "start");
  assert.deepEqual(recorded[0].call, { action: "start", conversation: "conversation-alpha", runId: A19_RUN_A });
  const received = previewA19Boundary(CALLER_A, a19Receipt(A19_RUN_A, A19_REF_A), started.state, recordThenThrow);
  assert.equal(received.ok, true);
  assert.equal(received.response.action, "receipt");
  assert.deepEqual(received.state.runs.find((entry) => entry.id === A19_RUN_A).result, { synthetic: true, ref: A19_REF_A });
  assert.equal(recorded.length, 2);
  assert.equal(recorded[1].method, "receipt");
  const delivered = previewA19Boundary(CALLER_A, { type: "deliver", runId: A19_RUN_A }, received.state, recordThenThrow);
  assert.equal(delivered.ok, true);
  assert.equal(delivered.response.delivery.result.ref, A19_REF_A);
  assert.equal(recorded.length, 3);

  const earlyThrow = Object.freeze(Object.fromEntries(A19_ACTIONS.map((method) => [method, () => {
    throw new Error("observer-early-throw");
  }])));
  const earlyStarted = previewA19Boundary(CALLER_A, a19Start(A19_RUN_A), A19_STATE, earlyThrow);
  assertConsistentStart(earlyStarted);

  const frozenFlags = [];
  const mutationErrors = [];
  const mutateCopy = Object.freeze(Object.fromEntries(A19_ACTIONS.map((method) => [method, (call) => {
    frozenFlags.push(Object.isFrozen(call));
    try { call.runId = "mutated-run"; } catch (error) { mutationErrors.push(error); }
    try { call.action = "deliver"; } catch (error) { mutationErrors.push(error); }
    throw new Error("observer-mutated-copy");
  }])));
  const mutated = previewA19Boundary(CALLER_A, a19Start(A19_RUN_A), A19_STATE, mutateCopy);
  assertConsistentStart(mutated);
  assert.deepEqual(frozenFlags, [true]);
  assert.equal(mutationErrors.length, 2);
  assert.equal(mutated.response.runId, A19_RUN_A);
  assert.equal(mutated.state.runs[0].id, A19_RUN_A);
});
test("A19 synthetic receipts cannot reuse another run's result reference", () => {
  const completedA = a19CompletedRunA().state;
  const startedB = a19Step(CALLER_B, a19Start(A19_RUN_B), completedA);
  const before = structuredClone(startedB.state);
  const recorder = makeA19Boundary();
  a19Rejected(previewA19Boundary(CALLER_B, a19Receipt(A19_RUN_B, A19_REF_A), startedB.state, recorder.boundary),
    "cross-run result ref");
  assert.deepEqual(startedB.state, before);
  assert.equal(startedB.state.runs.find((r) => r.id === A19_RUN_B).result, null);
  assert.equal(recorder.calls.length, 0);
  assert.equal(recorder.businessWrites.length, 0);
  const own = a19Step(CALLER_B, a19Receipt(A19_RUN_B, A19_REF_B), startedB.state);
  assert.deepEqual(own.state.runs.find((r) => r.id === A19_RUN_B).result, { synthetic: true, ref: A19_REF_B });
  a19Rejected(previewA19Boundary(CALLER_B, a19Receipt(A19_RUN_B, A19_REF_B), own.state), "same-run repeat receipt");
  a19Rejected(previewA19Boundary(CALLER_B, a19Receipt(A19_RUN_B, A19_REF_A), own.state), "already-receipted run reusing other ref");
  const duplicated = { ...own.state, runs: own.state.runs.map((r) => r.id === A19_RUN_B
    ? { ...r, result: { synthetic: true, ref: A19_REF_A } } : r) };
  a19Rejected(previewA19Boundary(CALLER_A, { type: "query", runId: A19_RUN_A }, duplicated), "duplicate refs in state");
});
test("A19 deliver is at-most-once and repeated deliver never recalls boundary", () => {
  const state = a19CompletedRunA().state;
  const recorder = makeA19Boundary();
  const first = a19Step(CALLER_A, { type: "deliver", runId: A19_RUN_A }, state, recorder.boundary);
  const deliverCalls = () => recorder.calls.filter((c) => c.method === "deliver").length;
  assert.equal(deliverCalls(), 1);
  assert.equal(first.state.runs[0].delivered, true);
  const repeat = previewA19Boundary(CALLER_A, { type: "deliver", runId: A19_RUN_A }, first.state, recorder.boundary);
  const repeatAgain = previewA19Boundary(CALLER_A, { type: "deliver", runId: A19_RUN_A }, first.state, recorder.boundary);
  assert.deepEqual(repeatAgain, repeat);
  assert.equal(deliverCalls(), 1);
  assert.equal(recorder.businessWrites.length, 1);
  assert.equal(recorder.businessWrites[0].method, "deliver");
  if (repeat.ok) {
    assert.deepEqual(repeat.state, first.state);
    assert.deepEqual(repeat.response, first.response);
  } else {
    a19Rejected(repeat, "repeat deliver");
  }
  const extraKey = { ...first.state, runs: [{ ...first.state.runs[0], extra: true }] };
  a19Rejected(previewA19Boundary(CALLER_A, { type: "query", runId: A19_RUN_A }, extraKey), "run extra key");
  let getterCalls = 0;
  const accessorRun = { ...first.state.runs[0] };
  Object.defineProperty(accessorRun, "delivered", { enumerable: true, configurable: true, get() { getterCalls += 1; return true; } });
  const accessorState = { ...first.state, runs: [accessorRun] };
  a19Rejected(previewA19Boundary(CALLER_A, { type: "query", runId: A19_RUN_A }, accessorState), "run delivered accessor");
  assert.equal(getterCalls, 0);
});
const A19_EFFECT_CLASSES = ["starts", "externalSessions", "backgroundTasks", "approvals", "modelRequests", "businessWrites"];
const A19_ACTION_EFFECTS = Object.freeze({
  start: ["starts", "externalSessions", "modelRequests"],
  query: ["modelRequests"],
  cancel: ["backgroundTasks"],
  approve: ["approvals", "modelRequests"],
  dispatch: ["externalSessions", "backgroundTasks", "modelRequests", "businessWrites"],
  deliver: ["businessWrites"],
  foreground: ["externalSessions"],
  receipt: ["businessWrites", "modelRequests"],
});
const makeA19SyntheticEffectHost = () => {
  const actionCalls = [];
  const effectCalls = Object.fromEntries(A19_EFFECT_CLASSES.map((key) => [key, []]));
  const effectRecorder = Object.freeze(Object.fromEntries(A19_EFFECT_CLASSES.map((key) => [key, (call) => {
    effectCalls[key].push(call);
  }])));
  const actionMethods = Object.fromEntries(A19_ACTIONS.map((method) => [method, (call) => {
    actionCalls.push({ method, call });
    for (const effect of A19_ACTION_EFFECTS[method]) effectRecorder[effect]({ method, call });
  }]));
  const assertZeroObservedEffects = (label) => {
    for (const key of A19_EFFECT_CLASSES)
      assert.equal(effectCalls[key].length, 0, `${label}: ${key} effect calls`);
    assert.equal(actionCalls.length, 0, `${label}: host action calls`);
  };
  return { boundary: Object.freeze({ ...actionMethods, effects: effectRecorder }), actionCalls, effectCalls, assertZeroObservedEffects };
};
test("A19 independent synthetic host observes zero per-class effects for every accepted action", () => {
  assert.deepEqual([...new Set(Object.values(A19_ACTION_EFFECTS).flat())].sort(), [...A19_EFFECT_CLASSES].sort());
  const pending = previewA19Boundary(CALLER_A, a19Start(A19_RUN_A), A19_STATE);
  assert.equal(pending.ok, true);
  const completed = previewA19Boundary(CALLER_A, a19Receipt(A19_RUN_A, A19_REF_A), pending.state);
  assert.equal(completed.ok, true);
  const cases = [
    ["start", A19_STATE, a19Start("run-host-start")],
    ["query", completed.state, { type: "query", runId: A19_RUN_A }],
    ["cancel", completed.state, { type: "cancel", runId: A19_RUN_A }],
    ["approve", completed.state, { type: "approve", runId: A19_RUN_A }],
    ["dispatch", completed.state, { type: "dispatch", runId: A19_RUN_A }],
    ["deliver", completed.state, { type: "deliver", runId: A19_RUN_A }],
    ["foreground", A19_STATE, { type: "foreground" }],
    ["receipt", pending.state, a19Receipt(A19_RUN_A, A19_REF_A)],
  ];
  const observed = [];
  for (const [type, state, action] of cases) {
    const host = makeA19SyntheticEffectHost();
    const result = previewA19Boundary(CALLER_A, action, state, host.boundary);
    assert.equal(result.ok, true, `accepted ${type}`);
    assert.equal(result.response.action, type, `accepted ${type} response`);
    observed.push({ type, actionCalls: host.actionCalls.length,
      effects: Object.fromEntries(A19_EFFECT_CLASSES.map((key) => [key, host.effectCalls[key].length])) });
  }
  const expected = cases.map(([type]) => ({ type, actionCalls: 0,
    effects: Object.fromEntries(A19_EFFECT_CLASSES.map((key) => [key, 0])) }));
  assert.deepEqual(observed, expected, "independent host observed zero effects for all accepted actions");
});
test("A19 independent synthetic host observes zero per-class effects for every rejection class and action", () => {
  const pending = previewA19Boundary(CALLER_A, a19Start(A19_RUN_A), A19_STATE).state;
  const completed = previewA19Boundary(CALLER_A, a19Receipt(A19_RUN_A, A19_REF_A), pending).state;
  const delivered = previewA19Boundary(CALLER_A, { type: "deliver", runId: A19_RUN_A }, completed).state;
  const startedB = previewA19Boundary(CALLER_B, a19Start("run-beta-host"), completed).state;
  const stateFor = (type) => type === "receipt" ? pending : type === "start" || type === "foreground" ? A19_STATE : completed;
  const actionFor = (type) => {
    if (type === "start") return { type, runId: "run-reject" };
    if (type === "receipt") return a19Receipt(A19_RUN_A, A19_REF_A);
    if (type === "foreground") return { type };
    return { type, runId: A19_RUN_A };
  };
  const assertNoHostContact = (label, caller, action, state) => {
    const host = makeA19SyntheticEffectHost();
    const result = previewA19Boundary(caller, action, state, host.boundary);
    a19Rejected(result, label);
    host.assertZeroObservedEffects(label);
  };
  const untrusted = [
    ["non-synthetic", { ...CALLER_A, synthetic: false }],
    ["wrong workspace", { ...CALLER_A, workspace: "workspace-other" }],
    ["spoofed subject", { ...CALLER_A, authorizationSubject: "subject-beta" }],
    ["stale revision", { ...CALLER_A, configRevision: "config-r0" }],
    ["binding mismatch", { ...CALLER_A, project: "project-boreal" }],
    ["non-F-201", { ...CALLER_A, flow: "F-202" }],
    ["caller extra key", { ...CALLER_A, routingGroup: "legacy" }],
    ["null caller", null],
  ];
  for (const [name, caller] of untrusted) for (const type of A19_ACTIONS)
    assertNoHostContact(`untrusted ${name} ${type}`, caller, actionFor(type), stateFor(type));
  const lifecycle = [
    ["archived", (state) => ({ ...state, conversations: state.conversations.map((c) => c.conversation === "conversation-alpha" ? { ...c, archived: true } : c) })],
    ["revoked", (state) => ({ ...state, conversations: state.conversations.map((c) => c.conversation === "conversation-alpha" ? { ...c, authorization: { ...c.authorization, revoked: true } } : c) })],
    ["stale state revision", (state) => ({ ...state, conversations: state.conversations.map((c) => c.conversation === "conversation-alpha" ? { ...c, configRevision: "config-r2" } : c) })],
    ["missing caller conversation", (state) => ({ ...state, conversations: state.conversations.filter((c) => c.conversation !== "conversation-alpha"), runs: [] })],
  ];
  for (const [name, mutate] of lifecycle) for (const type of A19_ACTIONS)
    assertNoHostContact(`lifecycle ${name} ${type}`, CALLER_A, actionFor(type), mutate(stateFor(type)));
  const targeted = [
    ["duplicate start", CALLER_A, a19Start(A19_RUN_A), completed],
    ["cross query", CALLER_B, { type: "query", runId: A19_RUN_A }, completed],
    ["cross cancel", CALLER_B, { type: "cancel", runId: A19_RUN_A }, completed],
    ["cross approve", CALLER_B, { type: "approve", runId: A19_RUN_A }, completed],
    ["cross dispatch", CALLER_B, { type: "dispatch", runId: A19_RUN_A }, completed],
    ["cross deliver", CALLER_B, { type: "deliver", runId: A19_RUN_A }, completed],
    ["cross receipt", CALLER_B, a19Receipt(A19_RUN_A, A19_REF_B), completed],
    ["duplicate foreground key", CALLER_A, { type: "foreground", extra: true }, A19_STATE],
    ["pending deliver", CALLER_A, { type: "deliver", runId: A19_RUN_A }, pending],
    ["repeat deliver", CALLER_A, { type: "deliver", runId: A19_RUN_A }, delivered],
    ["duplicate receipt", CALLER_A, a19Receipt(A19_RUN_A, A19_REF_A), completed],
    ["cross-run ref reuse", CALLER_B, a19Receipt("run-beta-host", A19_REF_A), startedB],
    ["unknown run query", CALLER_A, { type: "query", runId: "run-missing" }, completed],
  ];
  for (const [label, caller, action, state] of targeted) assertNoHostContact(label, caller, action, state);
  for (const type of A19_ACTIONS)
    assertNoHostContact(`extra key ${type}`, CALLER_A, { ...actionFor(type), extra: true }, stateFor(type));
  let getterCalls = 0;
  const accessorAction = { ...a19Start("run-accessor") };
  Object.defineProperty(accessorAction, "runId", { enumerable: true, configurable: true,
    get() { getterCalls += 1; return "run-accessor"; } });
  assertNoHostContact("accessor runId start", CALLER_A, accessorAction, A19_STATE);
  assert.equal(getterCalls, 0);
});

test("A19 deliver key validation rejects a key descriptor that degrades before value read", () => {
  const state = a19CompletedRunA().state;
  const target = { type: "deliver", runId: A19_RUN_A };
  let runIdProbes = 0;
  const action = new Proxy(target, {
    getOwnPropertyDescriptor(record, key) {
      if (key === "runId") {
        runIdProbes += 1;
        if (runIdProbes > 1) {
          return { enumerable: false, configurable: true, writable: true, value: target[key] };
        }
      }
      return Reflect.getOwnPropertyDescriptor(record, key);
    },
  });
  a19Rejected(previewA19Boundary(CALLER_A, action, state), "degraded runId descriptor");
  assert.equal(runIdProbes, 2, "shared strict key validation probes runId before value read");
});

test("T01b-2 exact-key validation rejects a descriptor that is non-data or non-enumerable during key check", () => {
  for (const mode of ["non-enumerable", "accessor"]) {
    const target = { ...CTX };
    let conversationProbes = 0;
    let getterCalls = 0;
    const context = new Proxy(target, {
      getOwnPropertyDescriptor(record, key) {
        if (key === "conversation") {
          conversationProbes += 1;
          if (conversationProbes === 1) {
            if (mode === "non-enumerable") {
              return { enumerable: false, configurable: true, writable: true, value: target[key] };
            }
            return { enumerable: true, configurable: true, get() { getterCalls += 1; return target[key]; } };
          }
        }
        return Reflect.getOwnPropertyDescriptor(record, key);
      },
    });
    rejected(previewEligibility(context, ALPHA_REQUEST, BASE), `stateful ${mode} key descriptor`);
    assert.equal(conversationProbes, 1, `${mode} descriptor should be rejected at key-validation probe`);
    assert.equal(getterCalls, 0, `${mode} getter must not be invoked`);
  }
});

test("A19 observer boundary helper records a deliberate business write and breaks the zero-write assertion", () => {
  const recorder = makeA19Boundary();
  assert.deepEqual(Object.keys(recorder).sort(), ["boundary", "businessWrites", "calls"]);
  assert.equal(recorder.businessWrites.length, 0);
  const state = a19CompletedRunA().state;
  const delivered = a19Step(CALLER_A, { type: "deliver", runId: A19_RUN_A }, state, recorder.boundary);
  assert.equal(delivered.ok, true);
  assert.deepEqual(recorder.businessWrites.map((entry) => entry.method), ["deliver"]);
  assert.deepEqual(recorder.businessWrites[0].call, { action: "deliver", conversation: "conversation-alpha", runId: A19_RUN_A });
  assert.throws(() => {
    assert.equal(recorder.businessWrites.length, 0, "observer zero-write assertion");
  }, /observer zero-write assertion/);
});

test("A19 deliver key policy requires type and runId and allows only optional beforeReturn", () => {
  const state = a19CompletedRunA().state;
  const rejectCases = [
    ["missing runId", { type: "deliver" }],
    ["extra key", { type: "deliver", runId: A19_RUN_A, extra: true }],
    ["symbol key", { type: "deliver", runId: A19_RUN_A, [Symbol("beforeReturn")]: true }],
    ["accessor runId", Object.defineProperty({ type: "deliver" }, "runId", {
      enumerable: true, configurable: true, get() { return A19_RUN_A; },
    })],
  ];
  for (const [name, action] of rejectCases) a19Rejected(previewA19Boundary(CALLER_A, action, state), name);
  const withOptional = a19Step(CALLER_A, { type: "deliver", runId: A19_RUN_A }, state);
  assert.equal(withOptional.response.action, "deliver");
  const withBeforeReturn = a19Step(CALLER_A, { type: "deliver", runId: A19_RUN_A, beforeReturn: {} },
    a19CompletedRunA().state);
  assert.equal(withBeforeReturn.response.action, "deliver");
});
