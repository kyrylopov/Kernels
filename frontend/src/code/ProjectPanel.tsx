import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "../Button";
import { api } from "../chatApi";
import type { FileChange, TreeItem } from "./codeApi";
import type { CodeSession } from "./codeStore";
import { Copy, Icon, Splitter, Tool, usePanelSize } from "./controls";
import { checked, size, t } from "./helpers";
import { DiffView } from "./Timeline";

type Preview = {
  name: string;
  value: string;
  truncated?: boolean;
  change?: FileChange;
};
function FileList({
  s,
  files,
  preview,
}: {
  s: CodeSession;
  files: TreeItem[];
  preview: (p: Preview) => void;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const ticket = useRef(0);
  useEffect(
    () => () => {
      ticket.current++;
    },
    [],
  );
  const click = async (item: TreeItem) => {
    if (item.dir) {
      const next = new Set(collapsed);
      if (next.has(item.path)) next.delete(item.path);
      else next.add(item.path);
      setCollapsed(next);
      return;
    }
    const current = ++ticket.current;
    try {
      const result = checked(
        await api().code_read_file(s.project!.id, item.path),
      );
      if (current === ticket.current)
        preview({
          name: item.path,
          value: result.text,
          truncated: result.truncated,
        });
    } catch (e) {
      if (current === ticket.current) s.report(e);
    }
  };
  return (
    <div id="codeFileTree" className="kc-list">
      {files.map((item) => {
        const parts = item.path.split("/");
        if (
          parts.some(
            (_, i) => i > 0 && collapsed.has(parts.slice(0, i).join("/")),
          )
        )
          return null;
        const hidden = collapsed.has(item.path);
        return (
          <Button
            key={item.path}
            className="sidebar-chat kc-tree-row"
            disabled={!!item.secret}
            title={item.path}
            aria-expanded={item.dir ? !hidden : undefined}
            style={{ paddingLeft: `min(25%, ${8 + Math.min(14, item.depth) * 13}px)` }}
            onClick={() => click(item)}
          >
            <Icon
              name={
                item.secret
                  ? "lock"
                  : item.dir
                    ? hidden
                      ? "right"
                      : "down"
                    : "file"
              }
            />
            <span className="sidebar-chat-title">{item.name}</span>
            {!item.dir && item.size != null && <small>{size(item.size)}</small>}
          </Button>
        );
      })}
    </div>
  );
}

function needsRecovery(change?: FileChange) {
  return change?.state === "prepared" || change?.state === "reverting";
}

function Changes({ s, rev }: { s: CodeSession; rev: number }) {
  const [changes, setChanges] = useState<FileChange[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const ticket = useRef(0);
  const project = s.project!.id,
    task = s.task?.id;
  useEffect(() => {
    if (!task) return;
    let active = true;
    api()
      .code_list_changes(project, task)
      .then((r) => {
        if (active) setChanges(checked(r).changes);
      })
      .catch((e) => {
        if (active) s.report(e);
      });
    return () => {
      active = false;
      ticket.current++;
    };
  }, [s, project, task, rev, s.changesRevision]);
  async function show(change: FileChange) {
    if (!task) return;
    const token = ++ticket.current;
    try {
      const diff = checked(await api().code_get_diff(project, task, change.id));
      if (token === ticket.current)
        setPreview({ name: change.path, value: diff.diff, change });
    } catch (error) {
      if (token === ticket.current) s.report(error);
    }
  }
  if (!task) return <p>{t("Выберите задачу", "Choose a task")}</p>;
  if (preview?.change) {
    const id = preview.change.id;
    const current = changes.find((c) => c.id === id);
    return (
      <>
        <div className="kc-line">
          <Tool
            icon="left"
            label={t("Изменения", "Changes")}
            onClick={() => setPreview(null)}
          />
          <small title={preview.name}>{preview.name}</small>
        </div>
        {needsRecovery(current) && (
          <p className="kc-neg">
            {t(
              "Действие прервано. Проверьте файлы перед восстановлением.",
              "Action interrupted. Check the files before restoring.",
            )}
          </p>
        )}
        <DiffView value={preview.value} />
        <Button
          id="codeRevert"
          className="set-button"
          disabled={!current || current.reverted || s.blocked || !!s.run}
          onClick={() => s.revert(id)}
        >
          {needsRecovery(current)
            ? t("Восстановить исходное состояние", "Restore original state")
            : current?.reverted
              ? t("Изменение отменено", "Reverted")
              : t("Отменить изменение", "Revert change")}
        </Button>
      </>
    );
  }
  return (
    <div id="codeChangeList" className="kc-list">
      {!changes.length && (
        <p>{t("Изменений файлов пока нет", "No file changes yet")}</p>
      )}
      {changes
        .slice()
        .reverse()
        .map((c) => (
          <Button
            className="sidebar-chat kc-tree-row"
            key={c.id}
            title={c.path}
            onClick={() => show(c)}
          >
            <small className={needsRecovery(c) ? "kc-neg" : ""}>
              {needsRecovery(c)
                ? t("Прервано", "Interrupted")
                : c.reverted
                  ? "↶"
                  : c.kind}
            </small>
            <span className="sidebar-chat-title">
              {c.path}
              {c.new_path && " → " + c.new_path}
            </span>
            <small className="kc-pos">+{c.added}</small>
            <small className="kc-neg">−{c.removed}</small>
          </Button>
        ))}
    </div>
  );
}

export function ProjectPanel({
  s,
  open,
  changes,
}: {
  s: CodeSession;
  open: boolean;
  changes: boolean;
}) {
  // The minimum desktop window with an expanded left sidebar leaves ~486px.
  const { ref, size: width, splitter } = usePanelSize("x", "RightW", 380, 180);
  const [mounted, setMounted] = useState(open);
  useLayoutEffect(() => {
    // Keep the content intact while sliding out, then stop loading files.
    // A rapid reversal cancels the previous transition.
    const transition = ref.current!.getAnimations()[0];
    if (open || !transition) {
      setMounted(open);
      return;
    }
    let active = true;
    const finish = () => {
      if (active) setMounted(false);
    };
    transition.finished.then(finish, finish);
    return () => { active = false; };
  }, [open, ref]);
  return (
    <div
      ref={ref}
      className="kc-dock"
      inert={!open}
      data-open={open}
      style={{ "--kc-panel-width": width + "px" } as React.CSSProperties}
    >
      {(open || mounted) && (
        <aside className="kc-panel" id="codeProjectPanel">
          <Splitter
            {...splitter}
            label={t("Ширина панели", "Panel width")}
          />
          <ProjectContents key={s.project?.id} s={s} changes={changes} />
        </aside>
      )}
    </div>
  );
}

function ProjectContents({ s, changes }: { s: CodeSession; changes: boolean }) {
  const [tree, setTree] = useState<TreeItem[]>([]);
  const [issues, setIssues] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [file, setFile] = useState<Preview | null>(null);
  const [rev, refresh] = useState(0);
  const project = s.project?.id;
  const previous = useRef(s.treeRevision);
  useEffect(() => {
    if (!project || changes || file) return;
    let current = true;
    const delay = previous.current === s.treeRevision ? 0 : 300;
    previous.current = s.treeRevision;
    const timer = setTimeout(async () => {
      setPending(true);
      try {
        const r = checked(await api().code_project_tree(project));
        if (current) {
          setTree(r.tree);
          setIssues(r.errors || []);
        }
      } catch (e) {
        if (current) {
          setTree([]);
          setIssues([String(e)]);
        }
      } finally {
        if (current) setPending(false);
      }
    }, delay);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [s, project, s.treeRevision, rev, changes, file]);
  return (
    <>
      <div className="kc-line">
        <strong>
          {changes ? t("Изменения", "Changes") : t("Файлы", "Files")}
        </strong>
        <Tool
          icon="refresh"
          label={t("Обновить", "Refresh")}
          disabled={!project}
          onClick={() => {
            setFile(null);
            refresh((n) => n + 1);
          }}
        />
      </div>
      {!project ? (
        <p>{t("Откройте папку проекта", "Open a project folder")}</p>
      ) : changes ? (
        <Changes s={s} rev={rev} key={s.owner} />
      ) : file ? (
        <>
          <div className="kc-line">
            <Tool
              icon="left"
              label={t("К списку файлов", "Back to files")}
              onClick={() => setFile(null)}
            />
            <small title={file.name}>{file.name}</small>
            <Copy text={file.value} />
          </div>
          {file.truncated && (
            <small>
              {t("Показано начало файла", "Showing part of this file")}
            </small>
          )}
          <pre className="kc-file">{file.value}</pre>
        </>
      ) : (
        <>
          {!!issues.length && (
            <small className="kc-neg">{issues.join(" · ")}</small>
          )}
          {!tree.length && !issues.length && (
            <p>
              {pending
                ? t("Загрузка…", "Loading…")
                : t("В папке нет доступных файлов", "No files to display")}
            </p>
          )}
          <FileList s={s} files={tree} preview={setFile} />
        </>
      )}
    </>
  );
}
