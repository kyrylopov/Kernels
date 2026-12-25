import test from "node:test";
import assert from "node:assert/strict";
import { build } from "vite";
import { JSDOM } from "jsdom";

// Build the real TS modules in memory. Loading the workspace this way lets us
// exercise native callback ordering without touching real projects or Ollama.
const bundle = await build({
  configFile: false,
  logLevel: "silent",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  plugins: [{
    name: "code-test-entry",
    resolveId(id) {
      if (id.endsWith("code-entry.tsx")) return id.replaceAll("\\", "/");
    },
    load(id) {
      if (id.endsWith("/tests/code-entry.tsx")) return `
        import { snapshot } from "../src/Button";
        import { ContextMeter } from "../src/code/Timeline";
        export { CodeSession, startCodeSessionFresh } from "../src/code/codeStore";
        export { state } from "../src/chatStore";
        export function meter(value) {
          return snapshot(<ContextMeter value={value} />).firstElementChild;
        }
      `;
    },
  }],
  build: {
    write: false,
    minify: false,
    lib: {
      entry: "tests/code-entry.tsx",
      formats: ["iife"],
      name: "CodeTest",
    },
  },
});
const source = [bundle].flat()[0].output.find((o) => o.type === "chunk").code;
const p = { id: "project", path: "X:/example", name: "example" };
const other = {
  id: "b",
  project_id: p.id,
  title: "B",
  messages: [],
  changes: [],
};
const initial = {
  id: "a",
  project_id: p.id,
  title: "A",
  messages: [],
  changes: [],
};
const owner = { project_id: p.id, task_id: "a", run_id: "run" };
function setup(t) {
  const dom = new JSDOM("<body></body>", {
    url: "https://kernel.local/",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  const w = dom.window;
  const api = {
    code_bootstrap: async () => ({
      ok: true,
      projects: [p],
      active_project_id: p.id,
      tasks: [other],
      settings: {},
      model: "local",
      limits: { text_chars: 8000 },
    }),
    code_refresh_models: async () => ({
      ok: true,
      running: true,
      models: [{ id: "local:latest", name: "Local", installed: true }],
    }),
    code_model_capabilities: async () => ({ ok: true, thinking: true }),
    code_get_task: async () => ({ ok: true, task: structuredClone(initial) }),
    code_select_project: async () => ({
      ok: true, project: p, tasks: [initial, other],
      task: structuredClone(initial),
    }),
    code_select_task: async () => ({ ok: true, task: structuredClone(other) }),
    code_create_task: async () => ({
      ok: true,
      task: structuredClone(initial),
    }),
  };
  w.pywebview = { api };
  w.eval(source);
  const session = new w.CodeTest.CodeSession();
  session.active = true;
  const detach = session.listen();
  t.after(() => {
    detach();
    w.close();
  });
  const emit = (name, detail) =>
    w.dispatchEvent(new w.CustomEvent(name, { detail }));
  return {
    session, api, emit,
    meter: w.CodeTest.meter,
    state: w.CodeTest.state,
    freshStart: w.CodeTest.startCodeSessionFresh,
  };
}

test("a fresh app launch opens a new Code chat but keeps saved projects in the sidebar", async (t) => {
  const { session: s, freshStart } = setup(t);
  freshStart();
  await s.open();
  assert.equal(s.project, null);
  assert.equal(s.task, null);
  assert.equal(s.tasks.length, 0);
  assert.deepEqual([...s.projects].map((p) => p.id), ["project"]);
  await s.selectProject("project");
  assert.equal(s.project?.id, "project");
  assert.equal(s.task?.id, "a");
});

test("the context ring follows each model call, including partial and missing counters", (t) => {
  const { meter } = setup(t);
  const render = (used, context_limit = 8192, exact = true) => {
    const button = meter({ ...owner, model: "local", used, context_limit, exact });
    const ring = button.querySelector("#codeContextRing");
    assert.equal(ring.getAttribute("pathLength"), "100");
    assert.equal(ring.getAttribute("stroke-dasharray"), "100 100");
    return {
      offset: Number(ring.getAttribute("stroke-dashoffset")),
      stroke: ring.getAttribute("stroke"),
      label: button.dataset.tip,
      detail: button.dataset.tipSub,
    };
  };
  for (const used of [null, 0, -1, NaN, Infinity]) {
    assert.equal(render(used).offset, 100);
    assert.doesNotMatch(render(used).label, /%/);
  }
  assert.equal(render(1, 0).offset, 100);
  assert.equal(render(1000).offset, 100 - 1000 / 8192 * 100);
  const partial = render(1000, 8192, false);
  assert.match(partial.label, /≈12,2%/);
  assert.match(partial.detail, /Приблизительное/);
  assert.equal(render(6144).stroke, "var(--tone-e2aa5e, #e2aa5e)");
  assert.equal(render(90, 100).stroke, "var(--danger)");
  const exact = render(30924, 32768);
  assert.match(exact.label, /94,4%/);
  assert.match(exact.detail, /Осталось 1\s844/);
  assert.match(exact.detail, /Точное/);
  assert.equal(render(8300).offset, 0);
  assert.match(render(8300).detail, /Осталось 0/);
});

test("context stays with its task, model and original request settings", async (t) => {
  const { session: s, api, emit, state } = setup(t);
  await s.open();
  const update = (used, changes = {}) =>
    emit("code_context", { ...owner, model: "local", used, context_limit: 8192, exact: true, ...changes });
  api.code_send = async () => {
    update(125);
    return { ok: true, ...owner };
  };
  api.code_select_task = async (_, id) => ({
    ok: true, task: structuredClone(id === "a" ? initial : other),
  });
  s.write({ text: "question" });
  await s.send();
  assert.equal(s.context.used, 125);
  update(600, { run_id: "stale" });
  update(700, { project_id: "unrelated" });
  assert.equal(s.context.used, 125);
  await s.selectTask("b");
  update(900);
  assert.equal(s.context, undefined);
  await s.selectTask("a");
  assert.equal(s.context.used, 900);
  state.settings.num_predict = 1024;
  update(1500, { exact: false });
  assert.equal(s.context, undefined);
  state.settings.num_predict = 4096;
  assert.equal(s.context.used, 1500);
  assert.equal(s.context.exact, false);
  emit("code_agent_done", { ...owner, ok: true });
  update(1600);
  state.settings.context_mode = "max";
  assert.equal(s.context, undefined);
  state.settings.context_mode = "auto";
  api.code_get_model = async () => ({ ok: true, model: "other" });
  await s.open();
  assert.equal(s.context, undefined);
  api.code_get_model = async () => ({ ok: true, model: "local:latest" });
  await s.open();
  assert.equal(s.context.used, 1500);
  emit("code_task_deleted", owner);
  await s.selectTask("a");
  assert.equal(s.context, undefined);
});
test("the initial draft survives folder cancellation and goes to a new task", async (t) => {
  const { session: s, api } = setup(t);
  api.code_bootstrap = async () => ({
    ok: true, projects: [], tasks: [], settings: {}, model: "local", limits: { text_chars: 8000 },
  });
  await s.open();
  s.write({ text: "new work" });
  await s.send();
  assert.ok(s.error);
  api.code_pick_project_folder = async () => ({ ok: false, cancelled: true });
  await s.selectProject();
  assert.equal(s.project, null);
  assert.equal(s.draft.text, "new work");
  api.code_pick_project_folder = async () => ({ ok: true, project: p, tasks: [other], task: other });
  await s.selectProject();
  assert.equal(s.task, null);
  assert.equal(s.draft.text, "new work");
  await s.newTask();
  assert.equal(s.draft.text, "new work");
  await s.selectTask(other.id);
  assert.equal(s.draft.text, "");
});
test("double send, early callbacks, switching and stopping the owner", async (t) => {
  const { session: s, api, emit } = setup(t);
  await s.open();
  assert.ok(s.available);
  let count = 0;
  api.code_send = async () => {
    count++;
    emit("code_task_changed", { project_id: p.id, task: initial });
    emit("code_agent_status", { ...owner, stage: "A" });
    emit("code_agent_text", { ...owner, text: "result", message_id: "1" });
    emit("code_agent_text", { ...owner, text: "result", message_id: "1" });
    return { ok: true, ...owner };
  };
  s.write({ text: "question" });
  await Promise.all([s.send(), s.send()]);
  assert.equal(count, 1);
  assert.equal(s.tasks.length, 2);
  assert.equal(s.task.messages.length, 2);
  assert.equal(s.run.stage, "A");
  await s.selectTask("b");
  s.write({ text: "draft B" });
  emit("code_agent_text", { ...owner, text: "late" });
  emit("code_agent_done", { ...owner, run_id: "old", ok: true });
  assert.equal(s.task.messages.length, 0);
  assert.equal(s.run.task.messages.length, 3);
  api.code_stop = async (id) => {
    assert.equal(id, "a");
    return { ok: true, stopped: true };
  };
  await s.stop();
  emit("code_agent_done", { ...owner, ok: true, stopped: true });
  assert.equal(s.run, null);
  assert.equal(s.draft.text, "draft B");
  assert.equal(s.task.id, "b");
});
test("negative replies preserve drafts and changes are accepted only once", async (t) => {
  const { session: s, api, emit } = setup(t);
  await s.open();
  s.write({ text: "draft" });
  api.code_send = async () => ({ ok: false, error: "error" });
  await s.send();
  assert.equal(s.draft.text, "draft");
  assert.equal(s.task.messages.length, 0);
  api.code_send = async () => ({ ok: true, ...owner });
  await s.send();
  const approvals = [];
  api.code_approve = async (id, value) => {
    approvals.push([id, value]);
    return { ok: true };
  };
  const request = {
    ...owner,
    kind: "write_file",
    request_id: "1",
    expires_at: Date.now() / 1000 + 60,
  };
  emit("code_approval_request", {
    ...request,
    expires_at: 0,
    request_id: "expired",
  });
  emit("code_approval_request", request);
  emit("code_approval_request", request);
  assert.equal(s.approvals.length, 1);
  await Promise.all([s.decide(request, false), s.decide(request, true)]);
  assert.deepEqual(approvals, [
    ["expired", false],
    ["1", false],
  ]);
});
test("manual terminal approval reaches the UI before the RPC resolves, clear keeps a running command", async (t) => {
  const { session: s, api, emit } = setup(t);
  await s.open();
  const command = {
    ...owner,
    task_id: null,
    command_id: "cmd",
    command: "example",
  };
  let resume;
  api.code_run_command = () =>
    new Promise((resolve) => {
      resume = resolve;
      emit("code_approval_request", {
        ...command,
        request_id: "manual",
        kind: "manual",
        expires_at: Date.now() / 1000 + 60,
      });
    });
  api.code_approve = async (id, ok) => {
    assert.equal(ok, true);
    emit("code_terminal_started", command);
    resume({ ok: true, command_id: "cmd" });
    return { ok: true };
  };
  s.setCommand("example");
  const running = s.execute();
  await s.decide(s.approvals[0], true);
  await running;
  const write = (text) =>
    emit("code_terminal_output", { ...command, stream: "stdout", text });
  write("line");
  write("line");
  assert.equal(s.log[0].lines[0].count, 2);
  for (let n = 0; n < 401; n++) write(String(n));
  assert.equal(s.log[0].lines.length, 400);
  s.clearTerminal();
  assert.equal(s.log.length, 1);
  emit("code_terminal_done", { ...command, code: 0 });
  s.clearTerminal();
  assert.equal(s.log.length, 0);
});

test("terminal events and visibility follow the task as well as the project", async (t) => {
  const { session: s, api, emit } = setup(t);
  await s.open();
  await s.newTask();
  const cmd = { ...owner, command_id: "agent", command: "test" };
  emit("code_terminal_started", cmd);
  emit("code_terminal_output", {
    ...cmd,
    task_id: "b",
    stream: "stdout",
    text: "foreign",
  });
  assert.equal(s.log[0].lines.length, 0);
  emit("code_terminal_output", { ...cmd, stream: "stdout", text: "owned" });
  assert.equal(s.log[0].lines[0].text, "owned");
  await s.selectTask("b");
  assert.equal(s.log.length, 0);
  api.code_get_model = async () => ({ ok: true, model: "uninstalled" });
  await s.open();
  assert.equal(s.available, false);
});
