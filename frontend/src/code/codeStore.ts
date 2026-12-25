import { api } from "../chatApi";
import { state as chat } from "../chatStore";
import type {
  CodeEvents,
  Context,
  Action,
  Approval,
  Task,
  TaskSummary,
  Project,
  CodeModel,
  CodeSettings,
  Level,
  Limits,
  Capabilities,
  Entry,
} from "./codeApi";
import { listenToCode } from "./codeEvents";
import {
  checked,
  installed,
  modelId,
  modelKey,
  readPref,
  savePref,
  t,
} from "./helpers";

type Upload = {
  name: string;
  kind: "image" | "text";
  size: number;
  data: string;
};
type Draft = { text: string; files: Upload[] };
type Run = {
  id: string;
  project: Project;
  task: Task;
  contextPolicy: string;
  stage: string;
  stopping: boolean;
};
type AgentName =
  | "code_agent_action"
  | "code_agent_done"
  | "code_agent_error"
  | "code_agent_status"
  | "code_agent_text"
  | "code_context"
  | "code_approval_request";
type Pending = { task: Task; events: (() => void)[]; overflow: boolean };
type Line = { text: string; stream: string; count: number };
export type Command = {
  id: string;
  project: string;
  task: string | null;
  run: string;
  command: string;
  lines: Line[];
  done?: CodeEvents["code_terminal_done"];
};
const EMPTY: Draft = { text: "", files: [] };
// When the application itself starts, Kernel Code opens a fresh workspace.
// Saved projects stay in the sidebar for a one-click return.
let freshOnNextOpen = false;
export function startCodeSessionFresh() {
  freshOnNextOpen = true;
}
// Backend requests use a snapshot of the shared settings at send time. A
// response can arrive while a different task or the settings page is open.
function contextPolicy() {
  const { context_mode, num_ctx_label, num_predict } = chat.settings;
  const label = num_ctx_label || "Авто (по умолчанию)";
  const mode = context_mode || (label === "Авто (по умолчанию)" ? "auto" : "manual");
  return [mode, label, num_predict || 4096].join("|");
}
export function appendLine(lines: Line[], data: Pick<Line, "text" | "stream">) {
  const last = lines.at(-1);
  const text =
    data.text.length > 4000 ? data.text.slice(0, 4000) + " …" : data.text;
  if (last && last.text === text && last.stream === data.stream) last.count++;
  else {
    lines.push({ text, stream: data.stream, count: 1 });
    if (lines.length > 400) lines.shift();
  }
}
function readUpload(file: File) {
  return new Promise<Upload>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onabort = () =>
      reject(new Error(t("Чтение отменено", "File read cancelled")));
    reader.onload = () =>
      resolve({
        name: file.name,
        kind:
          /^(image\/(png|jpeg|gif|webp|bmp|avif))$/i.test(file.type) ||
          /\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(file.name)
            ? "image"
            : "text",
        data: String(reader.result).split(",")[1] || "",
        size: file.size,
      });
    reader.readAsDataURL(file);
  });
}

// The selected task and the task being executed are independent. In-flight
// events always update the latter, even while the user is reading another task.
export class CodeSession {
  private revision = 0;
  private listeners = new Set<() => void>();
  private terminalFrame = 0;
  private expiry = 0;
  private seenApprovals = new Set<string>();
  private early: Pending | null = null;
  private manual: {
    project: string;
    task: string | null;
    kind: "manual" | "revert";
  } | null = null;
  private modelRevision = 0;
  private contexts = new Map<string, { policy: string; value: Context }>();
  private drafts = new Map<string, Draft>();
  private commands = new Map<string, Command>();
  private commandDrafts = new Map<string, string>();
  private terminalOpen = !!readPref("TerminalOpen", 0);
  projects: Project[] = [];
  project: Project | null = null;
  tasks: TaskSummary[] = [];
  task: Task | null = null;
  models: CodeModel[] = [];
  model = "";
  level: Level = "medium";
  capabilities?: Capabilities;
  settings: CodeSettings = {};
  limits!: Limits;
  run: Run | null = null;
  approvals: Approval[] = [];
  mic = { owner: "", recording: false, transcribing: false };
  ready = false;
  active = false;
  locked = false;
  refreshing = false;
  error = "";
  treeRevision = 0;
  changesRevision = 0;
  get mock() {
    return !!chat.developerSettings.mock_mode;
  }
  get offline() {
    return !!chat.developerSettings.force_offline;
  }
  get owner() {
    return (this.project?.id || "") + "/" + (this.task?.id || "");
  }
  get draft() {
    return this.drafts.get(this.owner) || EMPTY;
  }
  get recording() {
    return this.mic.recording || this.mic.transcribing;
  }
  get blocked() {
    return this.locked || this.recording || !!this.approvals.length;
  }
  get terminal() {
    return this.terminalOpen;
  }
  get log() {
    return [...this.commands.values()].filter(
      (c) =>
        c.project === this.project?.id &&
        (c.task === null || c.task === this.task?.id),
    );
  }
  get command() {
    return this.commandDrafts.get(this.project?.id || "") || "";
  }
  get context() {
    const saved = this.contexts.get(this.owner);
    if (!saved || saved.policy !== contextPolicy()) return;
    if (modelKey(saved.value.model) === modelKey(this.model)) return saved.value;
  }
  get available() {
    return this.models.some(
      (m) => modelKey(modelId(m)) === modelKey(this.model),
    );
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  snapshot = () => this.revision;
  changed() {
    this.revision++;
    this.listeners.forEach((fn) => fn());
  }
  report = (error: unknown) => {
    this.error = error instanceof Error ? error.message : String(error);
    this.changed();
  };
  private async exclusive(op: () => Promise<void>) {
    if (this.blocked) return;
    this.locked = true;
    this.error = "";
    this.changed();
    try {
      await op();
    } catch (error) {
      this.report(error);
    } finally {
      this.locked = false;
      this.changed();
    }
  }
  get activity() {
    return {
      busy:
        this.locked ||
        !!this.run ||
        this.recording ||
        [...this.commands.values()].some((c) => !c.done),
      dirty: this.drafts.size > 0 || this.commandDrafts.size > 0,
      pendingApproval: !!this.approvals.length,
    };
  }
  async open() {
    this.level = chat.settings.thinking_level || "medium";
    if (!this.ready) {
      await this.exclusive(async () => {
        const result = checked(await api().code_bootstrap());
        const fresh = freshOnNextOpen;
        freshOnNextOpen = false;
        this.projects = result.projects;
        this.project = fresh
          ? null
          : result.projects.find((p) => p.id === result.active_project_id) ||
            null;
        this.tasks = fresh ? [] : result.tasks;
        this.model = result.model || "";
        if (
          !fresh &&
          this.project &&
          result.active_task_id &&
          this.tasks.some((t) => t.id === result.active_task_id)
        ) {
          this.task = checked(
            await api().code_get_task(this.project.id, result.active_task_id),
          ).task;
        }
        this.settings = result.settings;
        this.limits = result.limits;
        this.ready = true;
      });
    } else if (!this.run && !this.locked) {
      const current = checked(await api().code_get_model());
      this.model = current.model || "";
    }
    if (!this.ready || this.refreshing) return;
    this.models = installed(chat.models);
    this.changed();
    if (!this.mock && !this.offline && !this.run) await this.refreshModels();
  }
  async refreshModels() {
    if (this.refreshing || this.offline) return;
    this.refreshing = true;
    this.changed();
    try {
      const r = checked(await api().code_refresh_models());
      if (!r.running && !this.mock)
        throw Error(t("Ollama не запущена", "Ollama is offline"));
      this.models = installed(r.models);
      const current = this.models.find(
        (m) => modelKey(modelId(m)) === modelKey(this.model),
      );
      if (current) {
        this.model = modelId(current);
        await this.readCapabilities();
      } else if (!this.model && this.models.length)
        await this.chooseModel(modelId(this.models[0]));
      else this.capabilities = undefined;
    } catch (e) {
      this.report(e);
    } finally {
      this.refreshing = false;
      this.changed();
    }
  }
  private async readCapabilities() {
    const token = ++this.modelRevision;
    this.capabilities = undefined;
    if (!this.model || this.mock || this.offline) return;
    const r = await api().code_model_capabilities(this.model);
    if (token === this.modelRevision && r.ok) this.capabilities = r;
  }
  chooseModel(id: string) {
    return this.exclusive(async () => {
      const r = checked(await api().code_set_model(id));
      this.model = r.model || id;
      chat.settings.model = this.model;
      await this.readCapabilities();
    });
  }
  chooseLevel(level: Level) {
    return this.exclusive(async () => {
      checked<object>(await api().update_setting("thinking_level", level));
      chat.settings.thinking_level = this.level = level;
    });
  }
  updateSettings(patch: CodeSettings) {
    return this.exclusive(async () => {
      this.settings = checked(await api().code_update_settings(patch)).settings;
    });
  }
  selectProject(id?: string, prompt?: string) {
    return this.exclusive(async () => {
      const r = id
        ? await api().code_select_project(id)
        : await api().code_pick_project_folder();
      if (!r.ok && r.cancelled) return;
      const { project, tasks, task } = checked(r);
      const startDraft = !this.project && !this.drafts.has(project.id + "/")
        ? this.drafts.get(this.owner)
        : undefined;
      if (startDraft) this.drafts.delete(this.owner);
      this.project = project;
      this.projects = [
        project,
        ...this.projects.filter((p) => p.id !== project.id),
      ];
      this.tasks = tasks;
      // Text entered before picking a folder belongs to a new task, never to
      // the project's previously selected conversation.
      this.task = startDraft || prompt || this.drafts.has(project.id + "/")
        ? null
        : this.run?.project.id === project.id ? this.run.task : task || null;
      if (startDraft) this.drafts.set(this.owner, startDraft);
      if (prompt) this.suggest(prompt);
    });
  }
  closeProject(id: string) {
    if (
      this.run?.project.id === id ||
      [...this.commands.values()].some((c) => c.project === id && !c.done)
    ) {
      this.report(
        t(
          "Сначала остановите работу в проекте",
          "Stop running tasks and commands first",
        ),
      );
      return;
    }
    return this.exclusive(async () => {
      checked(await api().code_close_project(id));
      this.dropProject(id);
    });
  }
  private dropProject(id: string) {
    this.projects = this.projects.filter((p) => p.id !== id);
    if (this.project?.id === id) {
      this.project = null;
      this.tasks = [];
      this.task = null;
    }
    for (const key of this.drafts.keys())
      if (key.startsWith(id + "/")) this.drafts.delete(key);
    this.commandDrafts.delete(id);
    this.changed();
  }
  private upsert(brief: TaskSummary) {
    const { id, title, updated } = brief;
    this.tasks = [
      { id, title, updated },
      ...this.tasks.filter((t) => t.id !== id),
    ].sort((a, b) => (b.updated || 0) - (a.updated || 0));
    if (this.task?.id === id) this.task.title = title;
    this.changed();
  }
  private async create(project: Project) {
    const { task } = checked(await api().code_create_task(project.id, null));
    const pending = !this.task && this.drafts.get(this.owner);
    if (pending) this.drafts.delete(this.owner);
    this.task = task;
    if (pending) this.drafts.set(this.owner, pending);
    this.upsert(task);
    return task;
  }
  newTask() {
    const project = this.project;
    if (project)
      return this.exclusive(async () => {
        await this.create(project);
      });
  }
  selectTask(id: string) {
    const project = this.project;
    if (!project || this.task?.id === id) return;
    return this.exclusive(async () => {
      const { task } = checked(await api().code_select_task(project.id, id));
      this.task =
        this.run?.task.id === id && this.run.project.id === project.id
          ? this.run.task
          : task;
    });
  }
  rename(id: string, title: string) {
    const project = this.project;
    if (!project || !title.trim()) return;
    return this.exclusive(async () => {
      const r = checked(
        await api().code_rename_task(project.id, id, title.trim()),
      );
      this.upsert(r.task);
    });
  }
  remove(id: string) {
    const project = this.project;
    if (!project || this.run?.task.id === id) return;
    return this.exclusive(async () => {
      checked(await api().code_delete_task(project.id, id));
      this.dropTask(project.id, id);
    });
  }
  private dropTask(project: string, id: string) {
    this.drafts.delete(project + "/" + id);
    this.contexts.delete(project + "/" + id);
    if (project !== this.project?.id) return;
    this.tasks = this.tasks.filter((t) => t.id !== id);
    if (this.task?.id === id) this.task = null;
    this.changed();
  }
  write(patch: Partial<Draft>, owner = this.owner) {
    const value = { ...(this.drafts.get(owner) || EMPTY), ...patch };
    if (value.text || value.files.length) this.drafts.set(owner, value);
    else this.drafts.delete(owner);
    this.changed();
  }
  suggest(prompt: string) {
    if (!this.project) return this.selectProject(undefined, prompt);
    this.write({ text: [this.draft.text, prompt].filter(Boolean).join("\n") });
  }
  attach(files: File[]) {
    return this.exclusive(async () => {
      const owner = this.owner;
      const { attachment_bytes, total_attachment_bytes, count } = this.limits;
      const next = this.draft.files.slice();
      let bytes = next.reduce((n, f) => n + f.size, 0);
      for (const file of files) {
        bytes += file.size;
        if (
          next.length >= count ||
          file.size > attachment_bytes ||
          bytes > total_attachment_bytes
        ) {
          throw Error(
            file.name +
              " · " +
              t("Превышен лимит вложений", "Attachment limit exceeded"),
          );
        }
        next.push(await readUpload(file));
      }
      this.write({ files: next }, owner);
    });
  }
  send() {
    const { text, files } = this.draft;
    const project = this.project;
    if (this.run || (!text.trim() && !files.length)) return;
    if (!project)
      return this.report(t("Сначала откройте папку проекта.", "Open a project folder first."));
    if (!this.mock && (!this.available || this.offline || this.refreshing)) return;
    return this.exclusive(async () => {
      if (text.length > this.limits.text_chars)
        throw Error(t("Сократите запрос", "Shorten your prompt"));
      if (!this.task) await this.create(project);
      const task = this.task!;
      const pending: Pending = { task, events: [], overflow: false };
      this.early = pending;
      try {
        const payload = files.map(({ name, kind, data }) => ({
          name,
          kind,
          data,
        }));
        const policy = contextPolicy();
        const r = checked(
          await api().code_send(project.id, task.id, text.trim(), payload),
        );
        if (r.task_id !== task.id || !r.run_id)
          throw Error(t("Неизвестный запуск", "Unknown run"));
        this.run = {
          id: r.run_id,
          project,
          task,
          contextPolicy: policy,
          stage: "",
          stopping: false,
        };
        task.messages.push({
          role: "user",
          text: text.trim(),
          files: files.filter((f) => f.kind !== "image").map(({ name }) => ({ name })),
          images: files.filter((f) => f.kind === "image").map((f) => f.data),
          image_names: files.filter((f) => f.kind === "image").map((f) => f.name),
        });
        this.drafts.delete(this.owner);
        this.early = null;
        pending.events.forEach((apply) => apply());
        if (pending.overflow) await this.syncTask(task);
      } finally {
        this.early = null;
      }
    });
  }
  private async syncTask(task: Task) {
    try {
      const result = checked(
        await api().code_get_task(task.project_id, task.id),
      );
      if (this.task === task && this.run?.task !== task)
        this.task = result.task;
      if (
        this.project?.id === task.project_id &&
        this.tasks.some((t) => t.id === task.id)
      )
        this.upsert(result.task);
    } catch (error) {
      this.report(error);
    }
  }
  async stop() {
    const run = this.run;
    if (!run || run.stopping) return;
    run.stopping = true;
    this.changed();
    try {
      for (const a of this.approvals)
        if (a.run_id === run.id) void this.decide(a, false);
      const result = checked(await api().code_stop(run.task.id));
      if (!result.stopped && this.run === run) {
        run.stopping = false;
        this.report(
          t("Остановка ещё не подтверждена", "Stop has not been confirmed yet"),
        );
      }
    } catch (error) {
      run.stopping = false;
      this.report(error);
    }
  }

  private agent<K extends AgentName>(
    name: K,
    d: CodeEvents[K],
    apply: (run: Run) => void,
  ) {
    const pending = this.early;
    if (
      pending &&
      pending.task.id === d.task_id &&
      pending.task.project_id === d.project_id
    ) {
      if (pending.events.length < 256)
        pending.events.push(() => this.agent(name, d, apply));
      else if (name === "code_agent_done" || name === "code_approval_request") {
        pending.overflow = true;
        pending.events.shift();
        pending.events.push(() => this.agent(name, d, apply));
      } else pending.overflow = true;
      return;
    }
    const run = this.run;
    if (
      !run ||
      d.task_id !== run.task.id ||
      d.run_id !== run.id ||
      d.project_id !== run.project.id
    )
      return;
    apply(run);
    this.changed();
  }
  private addAction(run: Run, d: CodeEvents["code_agent_action"]) {
    const messages = run.task.messages;
    const action: Action = {
      id: d.action_id,
      tool: d.tool,
      args: d.args,
      status: d.status,
      result: d.result || d.excerpt,
      diff: d.diff,
      title: d.title,
      duration: d.duration,
    };
    const entry = messages.find((m) => m.action?.id === action.id);
    if (entry) {
      if (entry.action?.status === "running") entry.action = action;
    } else messages.push({ role: "action", text: "", action });
    if (d.status !== "running") this.treeRevision++;
  }
  private finish(run: Run, d: CodeEvents["code_agent_done"]) {
    this.approvals = this.approvals.filter((a) => a.run_id !== run.id);
    const text =
      d.error ||
      (d.stopped
        ? t("Остановлено", "Stopped")
        : d.ok
          ? t("Завершено", "Completed")
          : t("Ошибка агента", "Agent failed"));
    run.task.messages.push({
      role: "status",
      text,
      duration: d.active ?? d.elapsed,
      approval: d.approval,
    });
    this.run = null;
    this.treeRevision++;
    this.changesRevision++;
    void this.syncTask(run.task);
  }
  private receiveApproval(d: Approval) {
    if (!d.request_id || this.seenApprovals.has(d.request_id)) return;
    this.seenApprovals.add(d.request_id);
    if (this.seenApprovals.size > 256)
      this.seenApprovals.delete(this.seenApprovals.values().next().value!);
    if (
      !this.owns(d) ||
      !Number.isFinite(d.expires_at) ||
      d.expires_at * 1000 <= Date.now()
    ) {
      void api().code_approve(d.request_id, false).catch(this.report);
      return;
    }
    this.approvals.push(d);
    if (!this.active) window.dispatchEvent(new Event("code-needs-attention"));
    this.changed();
    if (!this.expiry)
      this.expiry = window.setInterval(() => {
        for (const request of this.approvals) {
          if (request.expires_at * 1000 <= Date.now())
            void this.decide(request, false);
        }
        if (!this.approvals.length) {
          window.clearInterval(this.expiry);
          this.expiry = 0;
        } else this.changed();
      }, 500);
  }
  private owns(d: Approval) {
    if (!d.run_id || !d.project_id) return false;
    if (d.kind === "manual" || d.kind === "revert") {
      return (
        !!this.manual &&
        this.manual.kind === d.kind &&
        this.manual.project === d.project_id &&
        this.manual.task === d.task_id
      );
    }
    return (
      !!this.run &&
      !this.run.stopping &&
      this.run.id === d.run_id &&
      this.run.project.id === d.project_id &&
      this.run.task.id === d.task_id
    );
  }
  async decide(request: Approval, allow: boolean) {
    if (!this.approvals.includes(request)) return;
    const approved =
      allow === true &&
      this.active &&
      request === this.approvals[0] &&
      this.owns(request) &&
      request.expires_at * 1000 > Date.now();
    this.approvals = this.approvals.filter((a) => a !== request);
    this.changed();
    try {
      checked(await api().code_approve(request.request_id, approved));
    } catch (error) {
      this.report(error);
    }
  }
  denyAll = () => {
    for (const request of this.approvals) void this.decide(request, false);
  };
  showTerminal(open: boolean) {
    this.terminalOpen = open;
    savePref("TerminalOpen", Number(open));
    this.changed();
  }
  setCommand(value: string) {
    const project = this.project;
    if (!project) return;
    if (value) this.commandDrafts.set(project.id, value);
    else this.commandDrafts.delete(project.id);
    this.changed();
  }
  execute() {
    const project = this.project;
    const command = this.command.trim();
    if (!project || !command || this.offline) return;
    return this.exclusive(async () => {
      this.manual = { project: project.id, task: null, kind: "manual" };
      try {
        checked(await api().code_run_command(project.id, command));
        this.setCommand("");
      } finally {
        this.manual = null;
      }
    });
  }
  revert(id: string) {
    const project = this.project,
      task = this.task;
    if (!project || !task || this.run) return;
    return this.exclusive(async () => {
      this.manual = { project: project.id, task: task.id, kind: "revert" };
      try {
        checked(await api().code_revert_change(project.id, task.id, id));
        this.treeRevision++;
        this.changesRevision++;
      } finally {
        this.manual = null;
      }
    });
  }
  async stopCommand(id: string) {
    try {
      checked(await api().code_stop_command(id));
    } catch (error) {
      this.report(error);
    }
  }
  clearTerminal() {
    for (const c of this.log) {
      if (c.done) this.commands.delete(c.id);
      else c.lines = [];
    }
    this.changed();
  }
  private commandFor(
    d: CodeEvents["code_terminal_output"] | CodeEvents["code_terminal_done"],
  ) {
    const c = this.commands.get(d.command_id);
    if (
      c &&
      c.project === d.project_id &&
      c.task === d.task_id &&
      c.run === d.run_id &&
      !c.done
    )
      return c;
  }
  listen() {
    const unsubscribe = listenToCode({
      code_project_changed: (d) => {
        if (d.closed) this.dropProject(d.closed);
        if (d.project) {
          this.projects = [
            d.project,
            ...this.projects.filter((p) => p.id !== d.project!.id),
          ];
          this.changed();
        }
      },
      code_task_changed: (d) => {
        if (this.project?.id === d.project_id) this.upsert(d.task);
      },
      code_task_deleted: (d) => this.dropTask(d.project_id, d.task_id),
      code_changes_changed: (d) => {
        if (this.project?.id === d.project_id) {
          this.treeRevision++;
          if (d.task_id === this.task?.id) this.changesRevision++;
          this.changed();
        }
      },
      code_agent_status: (d) =>
        this.agent("code_agent_status", d, (r) => {
          r.stage = d.stage;
        }),
      code_agent_text: (d) =>
        this.agent("code_agent_text", d, (r) => {
          if (
            d.message_id &&
            r.task.messages.some((m) => m.id === d.message_id)
          )
            return;
          const entry: Entry = {
            role: "assistant",
            text: d.text,
            id: d.message_id,
            duration: d.duration,
          };
          r.task.messages.push(entry);
        }),
      code_agent_action: (d) =>
        this.agent("code_agent_action", d, (r) => this.addAction(r, d)),
      code_agent_error: (d) =>
        this.agent("code_agent_error", d, () => this.report(d.error)),
      code_agent_done: (d) =>
        this.agent("code_agent_done", d, (r) => this.finish(r, d)),
      code_context: (d) =>
        this.agent("code_context", d, (r) => {
          this.contexts.set(r.project.id + "/" + r.task.id, {
            policy: r.contextPolicy,
            value: d,
          });
        }),
      code_approval_request: (d) => {
        if (d.kind === "manual" || d.kind === "revert") this.receiveApproval(d);
        else
          this.agent("code_approval_request", d, () => this.receiveApproval(d));
      },
      code_terminal_started: (d) => {
        if (!d.project_id || !d.run_id || this.commands.has(d.command_id))
          return;
        this.commands.set(d.command_id, {
          project: d.project_id,
          task: d.task_id,
          id: d.command_id,
          run: d.run_id,
          command: d.command,
          lines: [],
        });
        if (
          this.project?.id === d.project_id &&
          (!d.task_id || d.task_id === this.task?.id)
        )
          this.showTerminal(true);
        this.changed();
      },
      code_terminal_output: (d) => {
        const c = this.commandFor(d);
        if (!c) return;
        appendLine(c.lines, d);
        if (!this.terminalFrame)
          this.terminalFrame = requestAnimationFrame(() => {
            this.terminalFrame = 0;
            this.changed();
          });
      },
      code_terminal_done: (d) => {
        const c = this.commandFor(d);
        if (!c) return;
        c.done = d;
        for (const entry of this.commands.values()) {
          if (this.commands.size <= 30) break;
          if (entry.done) this.commands.delete(entry.id);
        }
        this.treeRevision++;
        this.changed();
      },
    });
    const onMic = (e: Event) => {
      this.mic = (e as CustomEvent<typeof this.mic>).detail;
      this.changed();
    };
    const transcript = (e: Event) => {
      const { owner, text } = (
        e as CustomEvent<{ owner: string; text: string }>
      ).detail;
      if (!text || !owner) return;
      this.write(
        {
          text: [this.drafts.get(owner)?.text, text].filter(Boolean).join(" "),
        },
        owner,
      );
    };
    const onOllamaOnline = () => {
      if (this.ready && this.active && !this.run) void this.refreshModels();
    };
    window.addEventListener("ollama-online", onOllamaOnline);
    window.addEventListener("code-mic-state", onMic);
    window.addEventListener("code-transcript", transcript);
    window.addEventListener("pagehide", this.denyAll);
    return () => {
      unsubscribe();
      window.removeEventListener("ollama-online", onOllamaOnline);
      window.removeEventListener("code-mic-state", onMic);
      window.removeEventListener("code-transcript", transcript);
      window.removeEventListener("pagehide", this.denyAll);
      this.denyAll();
      cancelAnimationFrame(this.terminalFrame);
      clearInterval(this.expiry);
    };
  }
}
