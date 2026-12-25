import { Button } from "../Button";
import { SidebarListButton, SidebarPrimaryAction } from "../Sidebar";
import { observeSidebarList } from "../sidebarControls";
import { useState } from "react";
import { createPortal } from "react-dom";
import type { Dialogs } from "../uiTypes";
import type { Project, TaskSummary } from "./codeApi";
import type { CodeSession } from "./codeStore";
import { Icon } from "./controls";
import { t } from "./helpers";
import "./sidebar.css";

export type CodeSidebarActions = {
  uiConfirm: Dialogs["uiConfirm"];
  showWorkspace: () => Promise<boolean>;
  isCodeWorkspace: () => boolean;
  isWorkspaceVisible: () => boolean;
  openPopup: (
    anchor: HTMLElement,
    setPopup: (menu: HTMLElement | null) => void,
  ) => void;
  closePopup: () => void;
  openTaskMenu: (
    anchor: HTMLElement,
    rename: () => void,
    remove: () => void,
  ) => void;
};

export function ProjectSidebar({
  s,
  uiConfirm,
  showWorkspace,
  isCodeWorkspace,
  isWorkspaceVisible,
  openPopup,
  closePopup,
  openTaskMenu,
}: { s: CodeSession } & CodeSidebarActions) {
  const [popup, setPopup] = useState<HTMLElement | null>(null);
  const locked = s.blocked || !s.ready;
  const projectId = s.project?.id;
  const taskVisible = isWorkspaceVisible();
  const folderLabel = t("Открыть папку проекта", "Open project folder");
  const listLabel = t("Проекты и задачи", "Projects and tasks");
  const taskLabel = t("Новая задача", "New task");
  const closeLabel = t("Закрыть проект", "Close project");

  async function visitWorkspace(action: () => void) {
    if (popup) closePopup();
    if (await showWorkspace()) action();
  }

  async function closeProject(project: Project) {
    const confirmed = await uiConfirm({
      title: t("Закрыть проект?", "Close project?"),
      message:
        project.name +
        " · " +
        t(
          "История задач сохранится. Несохранённые черновики проекта будут удалены.",
          "Task history will be kept. Unsaved project drafts will be discarded.",
        ),
      confirmText: t("Закрыть", "Close"),
      danger: true,
    });
    if (confirmed === true && isCodeWorkspace())
      await s.closeProject(project.id);
  }

  async function editTask(task: TaskSummary, rename: boolean) {
    const result = await uiConfirm(
      rename
        ? {
            title: t("Переименовать задачу", "Rename task"),
            input: { value: task.title, maxLength: 120 },
            confirmText: t("Сохранить", "Save"),
          }
        : {
            title: t("Удалить задачу?", "Delete task?"),
            message:
              task.title +
              " · " +
              t(
                "Сообщения задачи будут удалены. Изменения, журнал и резервные копии останутся.",
                "Task messages will be deleted. Project changes, the journal and backups will remain.",
              ),
            confirmText: t("Удалить", "Delete"),
            danger: true,
          },
    );
    if (
      !isCodeWorkspace() ||
      s.project?.id !== projectId ||
      s.run?.task.id === task.id
    )
      return;
    if (rename && typeof result === "string" && result.trim() !== task.title)
      await s.rename(task.id, result.trim());
    if (!rename && result === true) await s.remove(task.id);
  }

  const rowClass = (current: boolean) =>
    popup
      ? "float-item popup-chat-select kc-item" + (current ? " selected" : "")
      : "sidebar-chat kc-item" + (current ? " active" : "");
  const lists = (
    <div
      className={popup ? "popup-list kc-popup" : "sidebar-chats"}
      data-no-i18n=""
    >
      <div className="sidebar-chats-heading">
        <span>{t("Проекты", "Projects")}</span>
      </div>
      <div
        className="sidebar-chat-list kc-projects"
        id="codeProjectList"
        ref={observeSidebarList}
      >
        {!s.projects.length && (
          <div className={popup ? "popup-empty" : "sidebar-empty"}>
            {t("Пока нет открытых проектов", "No open projects yet")}
          </div>
        )}
        {s.projects.map((p) => (
          <div
            key={p.id}
            className={popup ? "popup-chat-row" : "sidebar-chat-row"}
            data-current={p.id === projectId}
          >
            <Button
              role={popup ? "menuitem" : undefined}
              className={rowClass(p.id === projectId)}
              title={p.path}
              disabled={locked || p.missing}
              onClick={() => visitWorkspace(() => s.selectProject(p.id))}
            >
              <Icon name="folder" />
              <span className="sidebar-chat-title">{p.name}</span>
              {p.missing && <small>{t("Недоступна", "Missing")}</small>}
            </Button>
            <Button
              className={
                popup
                  ? "chat-dots popup-chat-dots kc-side-action"
                  : "chat-dots kc-side-action"
              }
              role={popup ? "menuitem" : undefined}
              aria-label={closeLabel + " " + p.name}
              data-tip={closeLabel}
              data-tip-always
              disabled={locked}
              onClick={() => closeProject(p)}
            >
              <Icon name="close" />
            </Button>
          </div>
        ))}
      </div>
      <div className="sidebar-chats-heading">
        <span>{t("Задачи", "Tasks")}</span>
        <Button
          id="codeNewTask"
          className="sb-toggle"
          data-tip={taskLabel}
          data-tip-always
          aria-label={taskLabel}
          disabled={locked || !s.project || s.project.missing}
          role={popup ? "menuitem" : undefined}
          onClick={() => visitWorkspace(() => s.newTask())}
        >
          <Icon name="add" />
        </Button>
      </div>
      <div
        className="sidebar-chat-list kc-tasks"
        id="codeTaskList"
        ref={observeSidebarList}
      >
        {!s.tasks.length && (
          <div className={popup ? "popup-empty" : "sidebar-empty"}>
            {s.project
              ? t(
                  "Задач пока нет. Нажмите «＋» или напишите агенту.",
                  "No tasks yet. Click ＋ or message the agent.",
                )
              : t(
                  "Откройте проект, чтобы увидеть задачи.",
                  "Open a project to see tasks.",
                )}
          </div>
        )}
        {s.tasks.map((task) => (
          <div
            key={task.id}
            className={popup ? "popup-chat-row" : "sidebar-chat-row"}
            data-current={task.id === s.task?.id}
          >
            <Button
              role={popup ? "menuitem" : undefined}
              className={rowClass(taskVisible && task.id === s.task?.id)}
              disabled={locked}
              data-tip={task.title}
              data-tip-always
              data-tip-overflow
              onClick={() => visitWorkspace(() => s.selectTask(task.id))}
            >
              {s.run?.task.id === task.id && <i className="kc-dot" />}
              <span className="sidebar-chat-title">{task.title}</span>
            </Button>
            <Button
              className={
                popup
                  ? "chat-dots popup-chat-dots kc-side-action"
                  : "chat-dots kc-side-action"
              }
              role={popup ? "menuitem" : undefined}
              data-tip={t("Действия", "Actions")}
              data-tip-always
              aria-label={
                t("Действия с задачей", "Task actions") +
                " «" +
                task.title +
                "»"
              }
              aria-haspopup="menu"
              disabled={locked || s.run?.task.id === task.id}
              onClick={(event) =>
                openTaskMenu(
                  event.currentTarget,
                  () => editTask(task, true),
                  () => editTask(task, false),
                )
              }
            >
              •••
            </Button>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <>
      <SidebarPrimaryAction
        id="codeOpenProject"
        label={folderLabel}
        disabled={locked}
        onClick={() => visitWorkspace(() => s.selectProject())}
      />
      <SidebarListButton
        id="codeProjectsButton"
        data-tip={listLabel}
        aria-label={listLabel}
        onClick={(event) => openPopup(event.currentTarget, setPopup)}
      >
        <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
          <use href="#layers" />
        </svg>
      </SidebarListButton>
      {popup ? createPortal(lists, popup) : lists}
    </>
  );
}
