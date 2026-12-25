import { Button } from "./Button";
export type Model = {
  id: string;
  name: string;
  installed: boolean | null;
  category?: string;
  categories?: string[];
  installed_id?: string;
  description?: string;
  size?: string;
  memory?: string;
  vision?: boolean | null;
};
type Props = {
  models: Model[];
  pending: string | null;
  tr: (text: string) => string;
  action: (m: Model) => void;
  cancel: (id: string) => void;
};
export function ModelGrid({ models, pending, tr, action, cancel }: Props) {
  return models.map((m) => (
    <article key={m.id} className="model-card" data-model-id={m.id}>
      <h3>
        {m.name}{" "}
        <span className="model-tag">
          {m.categories?.join(" · ") || m.category || "Ollama"}
        </span>
      </h3>
      <p>{m.description || tr("Локальная языковая модель.")}</p>
      <div className="model-meta">
        {m.size || "—"} · {m.memory || ""}
        {m.vision ? " · Vision" : ""}
      </div>
      <div className="model-card-actions">
        <Button
          className={m.installed ? "secondary-button" : "primary-button"}
          disabled={pending === m.id || m.installed === null}
          data-action={m.installed ? "delete" : "pull"}
          onClick={() => action(m)}
        >
          {tr(m.installed ? "Удалить" : "Установить")}
        </Button>
        <Button
          className="model-cancel-button"
          data-action="cancel-pull"
          hidden={pending !== m.id}
          onClick={() => cancel(m.id)}
          data-tip={tr("Отменить загрузку")}
          data-tip-pos="top"
          data-tip-round=""
          aria-label={tr("Отменить загрузку")}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </Button>
      </div>
    </article>
  ));
}
