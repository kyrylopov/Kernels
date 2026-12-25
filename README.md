# Kernel AI Developer

## Запуск

Откройте каталог developer_version в VS Code и запустите Kernel AI (Developer) или используйте run.bat. Для работы нужны Python 3.11+ и WebView2. Готовый интерфейс находится в frontend/dist. При запуске main.py проверяет содержимое исходников, конфигурации, списка зависимостей и файлов dist по SHA-256. При изменениях сначала выполняются строгая проверка TypeScript и сборка Vite. При ошибке запуск останавливается. Удалять dist вручную не нужно.

На этом компьютере в frontend/.tools установлены переносимые Node.js 24.24.0 и npm 10.9.2. Скрипт сборки сам находит их без изменения системного PATH. Для новой копии проекта установите Node.js 22.12+ с npm. Каталог .tools не входит в исходники. При первой сборке и изменениях package-lock.json или package.json запускается npm ci. Для запуска уже проверенной сборки Node.js не нужен.

По умолчанию тестовый чат отвечает без Ollama. В настройках разработчика доступны шаблоны, задержки, ошибки и имитация загрузки. Чтобы использовать локальную модель, отключите тестовые ответы и выберите установленную модель. Данные этой версии находятся в %APPDATA%/AIModelStore-Developer.

## Изменение кода

- frontend/src/App.tsx собирает экраны React. ChatInput, ChatMessage и ModelGrid отвечают за ввод, ответы и модели. Интерфейс и редактор используют Button.tsx, theme.ts и общие CSS. Временные меню получают копию шаблона Button. Предпросмотр изолирован в Shadow DOM, использует тот же CSS и текущие правила темы.
- frontend/src/chatApi.ts описывает мост pywebview. chatStore.ts хранит состояние, controller.tsx связывает события окна и операции экрана. В редакторе и всплывающих меню часть взаимодействий управляется через DOM.
- backend/app.py создаёт окно. backend/api/bridge.py собирает API из модулей services и storage. В models/chat.py находится проверка настроек чата. backend/core содержит функции интеграции с Windows, голосовыми движками и локальными ресурсами.
- models.json остаётся рядом с main.py или EXE. Для сборки EXE запустите build_exe.bat. Переносите весь каталог сборки вместе с frontend/dist.

## Проверки

Выполняйте команды из developer_version. Первая команда проверяет TypeScript, собирает интерфейс и запускает тесты JavaScript и Python. Две следующие проверяют реальный мост и стили кнопки отправки в скрытом окне WebView2 с временным хранилищем.

```powershell
python scripts/build.py --check
python -m scripts.smoke_webview
$env:TEST_FROST="off"
python -m scripts.smoke_webview
Remove-Item Env:TEST_FROST
```

Для чистой установки зависимостей из файла блокировки и всех автоматических проверок запустите `python scripts/build.py --ci --check`. В frontend при наличии npm в PATH доступны npm ci, npm run typecheck, npm run build и npm test. Vite в браузере не предоставляет API Python. Для полноценной проверки используйте main.py. Скрипт update_ui.bat позволяет импортировать свежие исходники из загрузок с подтверждением, резервным копированием и проверкой сборки.
