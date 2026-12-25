import { Button } from "./Button";
export function Installer() {
  return (
    <>
      <section className="view" id="view-models">
        <div className="page-content">
          <div className="page-heading">
            <div>
              <h1>Модели</h1>
              <div className="eyebrow">OLLAMA LIBRARY</div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <Button className="secondary-button" id="installOllama" hidden>
                Установить Ollama
              </Button>
              <Button
                className="secondary-button btn-spin"
                id="refreshModels"
                type="button"
              >
                <svg
                  className="spin-ico"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
                  <path d="M21 3v5h-5" />
                </svg>
                <span className="spin-clip">
                  <span className="spin-label">Обновить</span>
                </span>
              </Button>
            </div>
          </div>
          <div className="model-grid" id="modelGrid"></div>
          <div className="custom-model">
            <div>
              <b>Установить другую модель</b>
              <p>Введите имя модели из библиотеки Ollama.</p>
            </div>
            <div className="custom-model-input">
              <input id="customModelName" placeholder="например, llama3.2:3b" />
              <Button className="primary-button" id="customPull">
                Установить
              </Button>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
