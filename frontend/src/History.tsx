import { useMemo, useState } from "react";
import { Button } from "./Button";
import type { Chat } from "./chatApi";
import { lang, tr } from "./i18n";

const PAGE_SIZE = 100;

type HistoryProps = {
  chats: Chat[];
  open: (chat: Chat) => void;
  menu: (anchor: HTMLButtonElement, chat: Chat) => void;
  remove: (chats: Chat[], scope: "selected" | "all") => Promise<boolean>;
};

function TrashIcon() {
  return (
    <svg className="ico" aria-hidden="true" viewBox="0 0 24 24">
      <use href="#trash" />
    </svg>
  );
}

export function History({ chats, open, menu, remove }: HistoryProps) {
  const [query, setQuery] = useState("");
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [pending, setPending] = useState(false);
  const search = query.trim().toLocaleLowerCase();
  const matches = useMemo(() => {
    if (!search) return chats;
    // Older conversations may contain attachment-only messages with no text.
    const contains = (text = "") => text.toLocaleLowerCase().includes(search);
    return chats.filter(
      (chat) => contains(chat.title) || chat.messages?.some((m) => contains(m.content)),
    );
  }, [chats, search]);
  // Use IDs across history updates and include matches beyond the current page.
  const chosen = selected ? matches.filter((chat) => selected.has(chat.id)) : [];
  const allChecked = matches.length > 0 && chosen.length === matches.length;
  const date = useMemo(
    () => new Intl.DateTimeFormat(lang === "en" ? "en-US" : "ru-RU", {
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    }),
    [lang],
  );

  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  }
  async function confirmDelete() {
    if (pending) return;
    setPending(true);
    try {
      if (await remove(selected ? chosen : chats, selected ? "selected" : "all"))
        setSelected(null);
    } finally {
      setPending(false);
    }
  }

  return (
    <div
      className="page-content"
      data-no-i18n=""
      onKeyDown={(e) => {
        if (e.key === "Escape" && selected && !pending) {
          e.preventDefault();
          setSelected(null);
        }
      }}
    >
      <div className="page-heading"><h1>{tr("История")}</h1></div>
      <label className="history-search">
        <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="7.5" /><path d="m16 16 5 5" />
        </svg>
        <input
          className="search-input"
          id="historySearch"
          value={query}
          aria-label={tr("Поиск по истории")}
          placeholder={tr("Поиск по истории…")}
          onInput={(e) => {
            setQuery(e.currentTarget.value);
            setVisible(PAGE_SIZE);
            if (selected) setSelected(new Set());
          }}
        />
      </label>
      {selected ? (
        <div className="history-selection">
          <div className="history-selection-top">
            <label>
              <input
                type="checkbox"
                className="history-check"
                autoFocus
                checked={allChecked}
                disabled={!matches.length || pending}
                onChange={() => setSelected(new Set(allChecked ? [] : matches.map((c) => c.id)))}
              />
              {tr("Выбрать всё")}
            </label>
            <span role="status">{tr("Выбрано: {n}", { n: chosen.length })}</span>
          </div>
          <div className="history-selection-actions">
            <Button className="history-link" disabled={pending} onClick={() => setSelected(null)}>
              {tr("Отменить")}
            </Button>
            <Button
              className="history-remove"
              data-act="delete-selected"
              disabled={pending || !chosen.length}
              onClick={confirmDelete}
            >
              <TrashIcon />{tr("Удалить выбранное")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="history-toolbar">
          <span role="status">
            {search
              ? tr("Найдено: {n} из {total}", { n: matches.length, total: chats.length })
              : tr("Всего чатов: {n}", { n: chats.length })}
          </span>
          <Button
            className="history-link"
            data-act="select"
            disabled={pending || !matches.length}
            onClick={() => setSelected(new Set())}
          >
            <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
              <path d="m3 6 2 2 4-4M13 6h8M3 16l2 2 4-4m4 2h8" />
            </svg>
            {tr("Выбрать")}
          </Button>
          <Button
            className="history-link history-delete-all"
            data-act="delete-all"
            disabled={pending || !chats.length}
            onClick={confirmDelete}
          >
            <TrashIcon />{tr("Удалить всё")}
          </Button>
        </div>
      )}
      <div className="history-list" id="historyList">
        {!matches.length && <div className="empty-state">{tr("История пуста или ничего не найдено.")}</div>}
        {matches.slice(0, visible).map((chat) => {
          const title = chat.title || tr("Новый чат");
          const updated = chat.updated ? new Date(chat.updated * 1000) : null;
          const info = (
            <span className="history-info">
              <b>{title}</b>
              {updated && Number.isFinite(updated.getTime()) && <small>{date.format(updated)}</small>}
            </span>
          );
          if (selected)
            return (
              <label className="history-item selectable" key={chat.id}>
                <input
                  className="history-check"
                  type="checkbox"
                  checked={selected.has(chat.id)}
                  onChange={() => toggle(chat.id)}
                  disabled={pending}
                />
                {info}
              </label>
            );
          return (
            <div className="history-item" key={chat.id}>
              <span className="history-icon">
                <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M5 18a9 9 0 1 1 5 2.8L4 22Z" />
                </svg>
              </span>
              {info}
              <div className="history-actions">
                <Button data-act="open" onClick={() => open(chat)}>{tr("Открыть")}</Button>
                <Button
                  data-act="more"
                  className="history-link"
                  aria-haspopup="menu"
                  aria-label={tr("Действия с чатом «{title}»", { title })}
                  data-tip={tr("Действия")}
                  data-tip-always=""
                  data-tip-pos="top"
                  onClick={(event) => menu(event.currentTarget, chat)}
                >•••</Button>
              </div>
            </div>
          );
        })}
        {matches.length > visible && (
          <Button className="history-more secondary-button" onClick={() => setVisible(visible + PAGE_SIZE)}>
            {tr("Показать ещё")} ({matches.length - visible})
          </Button>
        )}
      </div>
    </div>
  );
}
