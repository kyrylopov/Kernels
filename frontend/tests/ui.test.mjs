import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM, VirtualConsole } from "jsdom";
const read = (p) => readFileSync(p, "utf8");
const wait = () => new Promise((r) => setTimeout(r, 60));
for (const frost of ["on", "off"])
  test(
    "desktop bootstrap, shared buttons, streaming, preview, glass " + frost,
    async (t) => {
      const errors = [];
      const log = new VirtualConsole();
      log
        .on("jsdomError", (e) => errors.push(String(e)))
        .on("error", (...args) =>
          errors.push(args.map((x) => x.stack || x).join(" ")),
        );
      const html = read("dist/index.html");
      assert.match(html, /script defer/);
      const dom = new JSDOM(html, {
        url: "https://kernel.local/",
        runScripts: "outside-only",
        pretendToBeVisual: true,
        virtualConsole: log,
      });
      const w = dom.window,
        d = w.document;
      t.after(() => w.close());
      w.structuredClone = structuredClone;
      w.HTMLElement.prototype.getAnimations = () => [];
      w.HTMLElement.prototype.animate = () => ({
        cancel() {},
        finished: Promise.resolve(),
      });
      w.matchMedia = () => ({ matches: false, addEventListener() {} });
      w.ResizeObserver = class {
        observe() {}
        disconnect() {}
      };
      w.HTMLElement.prototype.scrollIntoView = () => {};
      w.HTMLCanvasElement.prototype.getContext = () => ({
        fillRect() {},
        getImageData() {
          return { data: new Uint8ClampedArray([32, 32, 32, 255]) };
        },
      });
      w.CSS = { escape: String, supports: () => true };
      let request, library;
      let canSave = true;
      const draft = { base: "dark", values: { frost, radius: 14, area: "shell", wallImage: "on" } };
      const models = [{ id: "test", name: "Test", installed: false }];
      w.pywebview = {
        api: {
          update_setting: async () => ({ ok: true }),
          bootstrap: async () => ({
            app: { version: "test" },
            appearance: {
              version: 1,
              draft, selected: "test",
              profiles: [{ id: "test", name: "Test", theme: draft }],
            },
            models,
            settings: {},
            developer_settings: { mock_mode: true },
            chats: [],
            ollama: { installed: true },
            voice: {},
            tts: { voices: [] },
          }),
          get_models: async () => models,
          get_chats: async () => [],
          get_voice_status: async () => ({}),
          get_connection_status: async () => ({
            installed: true,
            running: true,
          }),
          get_metrics: async () => ({}),
          save_appearance: async (data) => {
            if (canSave) library = structuredClone(data);
            return canSave;
          },
          send_message: async (p) => {
            request = p;
            const detail = {
              chat_id: "c",
              task_id: "t",
              text: "Ответ",
              answer: "Ответ",
            };
            for (const type of ["chat_chunk", "chat_done"])
              w.dispatchEvent(new w.CustomEvent(type, { detail }));
            return {
              ...detail,
              ok: true,
              user_message: { role: "user", content: p.content },
            };
          },
        },
      };
      w.eval(read("dist/" + d.querySelector("script").getAttribute("src")));
      await wait();
      assert.deepEqual(errors, []);
      assert.equal(d.body.classList.contains("booting"), false);
      assert.ok(d.querySelector(".model-card button"));
      const navigation = (root) => [...root.querySelectorAll(".sidebar-nav [data-view]")];
      const buttons = navigation(d);
      assert.deepEqual(buttons.map((b) => b.dataset.view), ["models", "history", "settings"]);
      assert.deepEqual(buttons.map((b) => b.dataset.tip), ["Модели", "История", "Настройки"]);
      for (const button of buttons) {
        assert.equal(button.getAttribute("aria-label"), button.dataset.tip);
        assert.equal(button.textContent, button.dataset.tip);
      }
      const toggle = d.getElementById("sidebarToggle");
      const more = d.querySelector('.sidebar-nav [aria-haspopup="menu"]');
      const menu = () => d.querySelector('.float-menu[role="menu"]');
      toggle.click();
      for (const [index, button] of buttons.entries()) {
        more.click();
        assert.equal(more.getAttribute("aria-expanded"), "true");
        const items = [...menu().querySelectorAll('[role="menuitem"]')];
        assert.deepEqual(items.map(item => item.querySelector("span").textContent), buttons.map(b => b.dataset.tip));
        items[index].click();
        assert.equal(menu(), null);
        assert.equal(more.getAttribute("aria-expanded"), "false");
        assert.equal(d.querySelector(".view.active").id, "view-" + button.dataset.view);
      }
      more.click();
      assert.equal(menu().querySelector('[aria-current="page"] span').textContent, "Настройки");
      more.click();
      assert.equal(menu(), null);
      more.click();
      d.getElementById("sidebarResizer").dispatchEvent(
        new w.KeyboardEvent("keydown", {key: "ArrowRight", bubbles: true}),
      );
      assert.equal(d.getElementById("sidebar").classList.contains("collapsed"), false);
      assert.equal(menu(), null);
      toggle.click();
      more.click();
      toggle.click();
      assert.equal(menu(), null);
      d.getElementById("newChat").click();
      assert.equal(d.querySelector("#view-models h1 + .eyebrow").textContent, "OLLAMA LIBRARY");
      const emit = (type, detail) => w.dispatchEvent(new w.CustomEvent(type, { detail }));
      const progress = (n) => emit("model_progress", {
        id: "test", progress: n / 100, text: n + "%",
      });
      progress(0);
      const slot = d.getElementById("taskSlot");
      const readBounds = slot.getBoundingClientRect.bind(slot);
      let reads = 0;
      slot.getBoundingClientRect = () => { reads++; return readBounds(); };
      for (let n = 1; n <= 75; n++) progress(n);
      assert.equal(d.getElementById("taskMeta").textContent, "0%");
      await wait();
      assert.equal(reads, 0);
      assert.equal(d.getElementById("taskMeta").textContent, "75%");
      // Progress lives only in the top-bar task card, not duplicated on the model card.
      assert.equal(d.getElementById("status-test"), null);
      assert.equal(d.getElementById("progress-test"), null);
      assert.equal(d.getElementById("taskFill").style.transform, "scaleX(0.75)");
      emit("model_progress", {
        id: "test", progress: 0.8, text: "80%", speed: 1e6, eta: 90,
        done: 858993459, total: 7301444403,
      });
      await wait();
      assert.equal(
        d.getElementById("taskDetail").textContent,
        "819 МБ из 6,8 ГБ · 8 Мбит/с · ~1 мин 30 сек",
      );
      progress(90);
      emit("model_operation_done", { id: "test", ok: true, models: [{...models[0], installed: true}] });
      await wait();
      assert.equal(slot.dataset.state, "done");
      assert.equal(d.getElementById("taskFill").style.transform, "scaleX(1)");
      assert.equal(d.getElementById("taskMeta").textContent, "✓");
      const ids = [...d.querySelectorAll("[id]")].map((el) => el.id);
      assert.equal(new Set(ids).size, ids.length);
      assert.ok(ids.includes("settingCreativity"));
      const input = d.getElementById("promptInput");
      input.value = "Тест";
      input.dispatchEvent(new w.Event("input", { bubbles: true }));
      d.getElementById("sendButton").click();
      await wait();
      assert.deepEqual(errors, []);
      assert.equal(request?.content, "Тест");
      assert.deepEqual({...request.generation_options}, {
        creativity:"Сбалансированно",num_ctx_label:"Авто (по умолчанию)"
      });
      assert.match(d.getElementById("messages").textContent, /Ответ/);
      await t.test("chat and Code share the theme, preserve drafts and separate late events", async()=>{
        const project = {id:"project", name:"Sample", path:"X:/Sample"};
        const task = {id:"job",project_id:project.id,title:"Task",messages:[],changes:[]};
        const run = {project_id:project.id,task_id:task.id,run_id:"run"};
        const model = "test";
        Object.assign(w.pywebview.api,{
          code_bootstrap: async()=>({ok:true,projects:[project],tasks:[task],active_project_id:project.id,
            active_task_id:task.id,model,settings:{},limits:{text_chars:8000}}),
          code_get_task: async()=>({ok:true,task:structuredClone(task)}),
          code_get_model: async()=>({ok:true,model}),
          code_project_tree: async()=>({ok:true,tree:[]}),
          code_list_changes: async()=>({ok:true,changes:[]}),
          code_send: async(pid,tid,content)=>{
            assert.equal(pid,project.id);
            assert.equal(tid,task.id);
            task.messages.push({role:"user", text:content});
            emit("code_agent_status",{...run,stage:"Running"});
            return {ok:true,...run};
          },
        });
        input.value = "draft AI";
        input.dispatchEvent(new w.Event("input",{bubbles:true}));
        const changeMode = (mode) => {
          const button = d.getElementById("modeSwitch");
          button.click();
          assert.equal(button.getAttribute("aria-expanded"), "true");
          assert.equal(d.querySelectorAll(".mode-switch-item").length, 2);
          const icon = ".mode-switch-icon use";
          assert.equal(button.querySelector(icon).getAttribute("href"),
            d.querySelector(".mode-switch-item.selected " + icon).getAttribute("href"));
          assert.notEqual(d.querySelector("#openChat " + icon).getAttribute("href"),
            d.querySelector("#openCode " + icon).getAttribute("href"));
          d.getElementById(mode).click();
          assert.equal(button.getAttribute("aria-expanded"), "false");
        };
        const sidebar = d.getElementById("sidebar");
        const pageTitle = d.getElementById("pageTitle");
        toggle.click();
        assert.ok(sidebar.classList.contains("collapsed"));
        changeMode("openCode");
        await wait();
        assert.equal(d.body.dataset.frost,frost);
        assert.equal(d.body.classList.contains("code-active"),true);
        assert.equal(d.getElementById("modeSwitchLabel").textContent, "Kernel Code");
        assert.equal(d.querySelectorAll("[data-code-prompt] small").length, 5);
        assert.equal(d.getElementById("pageTitle"), pageTitle);
        assert.equal(pageTitle.textContent, project.name);
        assert.equal(d.querySelectorAll(".sidebar").length, 1);
        assert.equal(d.querySelector("#codeOpenProject").closest(".sidebar"), sidebar);
        assert.ok(sidebar.classList.contains("collapsed"));
        d.getElementById("codeProjectsButton").click();
        assert.ok(d.querySelector(".chats-popup .kc-projects .selected"));
        d.querySelector(".chats-popup .kc-tasks .selected").click();
        await wait();
        assert.equal(d.querySelector(".chats-popup"), null);
        assert.ok(sidebar.classList.contains("collapsed"));
        toggle.click();
        assert.equal(d.querySelector(".kc-tasks [data-current=true] .kc-item").textContent, task.title);
        assert.deepEqual([...d.querySelectorAll(".kc-tools > button")].map(b=>b.id),
          ["codeSummary","codeToggleTerminal","codeToggleRight"]);
        assert.ok(d.querySelector(".topbar .top-actions #codeContextMeter"));
        assert.equal(d.querySelector(".kc-tools #codeContextMeter"), null);
        assert.ok(d.querySelector(".kc-main .composer .send-button"));
        d.getElementById("codeModelTrigger").click();
        await wait();
        d.getElementById("codeThinking").dispatchEvent(
          new w.KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }),
        );
        assert.equal(d.querySelectorAll(".float-menu[role=listbox] [role=option]").length, 4);
        assert.equal(d.querySelector(".float-menu [role=option].selected").textContent, "Средний");
        d.querySelector(".float-menu [role=option].selected").click();
        d.getElementById("codeModelTrigger").click();
        await wait();
        assert.equal(d.getElementById("codeOptions"), null);
        d.getElementById("codeSummary").click();
        assert.deepEqual([...d.querySelectorAll(".float-menu [data-code-tab]")].map(b=>b.dataset.codeTab),
          ["files","changes"]);
        d.querySelector("[data-code-tab=changes]").click();
        await wait();
        assert.equal(d.getElementById("codeSummary").getAttribute("aria-expanded"), "false");
        assert.equal(d.getElementById("codeToggleRight").getAttribute("aria-expanded"), "true");
        d.querySelector("[data-code-prompt]").click();
        await wait();
        const codeText=d.getElementById("codeInput").value;
        assert.ok(codeText.length);
        const codeRoot = d.getElementById("codeRoot");
        const taskButton = d.querySelector(".kc-tasks [data-current=true] .kc-item");
        const checkPage = (page) => {
          assert.ok(d.body.classList.contains("code-active"));
          assert.equal(d.getElementById("modeSwitchLabel").textContent, "Kernel Code");
          assert.equal(d.querySelector("#modeSwitch use").getAttribute("href"), "#mode-code");
          assert.equal(d.querySelector(".view.active")?.id, page && "view-" + page);
          assert.equal(codeRoot.hidden, !!page);
          assert.equal(d.querySelector(".kc-tasks [data-current=true] .kc-item"), taskButton);
          assert.equal(taskButton.classList.contains("active"), !page);
          assert.equal(d.getElementById("codeInput").value, codeText);
        };
        d.getElementById("codeModelTrigger").click();
        await wait();
        const addModel = d.getElementById("addCodeModel");
        assert.equal(addModel.textContent.trim(), "＋ Добавить модель");
        addModel.click();
        await wait();
        checkPage("models");
        assert.equal(d.getElementById("codeOptions"), null);
        for (const page of ["history", "settings"]) {
          d.querySelector(`.sidebar-nav [data-view=${page}]`).click();
          await wait();
          checkPage(page);
          assert.equal(d.getElementById("codeOptions"), null);
        }
        await mouse(w, 3);
        checkPage("history");
        await mouse(w, 4);
        checkPage("settings");
        for (const [language, heading, label] of [
          ["en", "Settings", "Open project folder"],
          ["ru", "Настройки", "Открыть папку проекта"],
        ]) {
          d.querySelector(`.seg[data-for=settingLanguage] button[data-value=${language}]`).click();
          await wait();
          checkPage("settings");
          assert.equal(pageTitle.textContent, heading);
          assert.equal(d.querySelector("#codeOpenProject .label").textContent, label);
          assert.equal(taskButton.textContent, task.title);
        }
        taskButton.click();
        await wait();
        checkPage();
        assert.equal(pageTitle.textContent, project.name);
        d.querySelector(".sidebar-nav [data-view=settings]").click();
        await wait();
        changeMode("openCode");
        await wait();
        checkPage();
        changeMode("openChat");
        await wait();
        assert.equal(d.getElementById("modeSwitchLabel").textContent, "Kernel AI");
        assert.equal(sidebar.classList.contains("collapsed"), false);
        assert.equal(pageTitle.textContent, "Чат");
        assert.equal(input.value,"draft AI");
        changeMode("openCode");
        await wait();
        assert.equal(d.getElementById("codeInput").value,codeText);
        d.getElementById("codeSend").click();
        await wait();
        assert.ok(d.getElementById("codeStop"));
        d.getElementById("codeContextMeter").click();
        await wait();
        for (const used of [250, 750, 900]) {
          emit("code_context", { ...run, model, used, context_limit:1000, exact:true });
          await wait();
          assert.equal(Number(d.getElementById("codeContextRing").getAttribute("stroke-dashoffset")), 100 - used / 10);
          assert.match(d.querySelector(".tooltip.show .tip-title").textContent, new RegExp(used / 10 + "%"));
          assert.ok(d.querySelector(".tooltip.show .tip-sub").textContent.includes(String(used)));
        }
        changeMode("openChat");
        await wait();
        const response = {id:"response",role:"assistant",text:"Code result <img src=x onerror=alert(1)>"};
        task.messages.push(response);
        emit("code_agent_text",{...run,text:response.text,message_id:response.id});
        emit("code_agent_done",{...run,ok:true,reason:"completed"});
        await wait();
        assert.doesNotMatch(d.getElementById("messages").textContent,/Code result/);
        changeMode("openCode");
        await wait();
        assert.match(d.getElementById("codeMessages").textContent,/Code result/);
        assert.ok(d.querySelector("#codeMessages .message.assistant .message-content"));
        assert.equal(d.querySelector("#codeMessages img"),null);
        changeMode("openChat");
        await wait();
        assert.equal(input.value,"draft AI");
        assert.match(d.getElementById("messages").textContent,/Ответ/);
        input.value="";
        input.dispatchEvent(new w.Event("input",{bubbles:true}));
        assert.deepEqual(errors,[]);
      });
      d.querySelector('[data-tab="appearance"]').click();
      await wait();
      assert.deepEqual(errors, []);
      for(const id of ["general","glass","wallpaper","sidebar","top","settings","menus"]){
        d.querySelector('[data-route="'+id+'"]').click();
        await wait();
        assert.deepEqual(errors, [], id);
        assert.ok(d.querySelector(".ap-back"),id);
        if (id === "wallpaper") {
          const areas = [...d.querySelectorAll(".ap-area")];
          assert.deepEqual(areas.map(b => b.dataset.area), ["main", "window"]);
          assert.equal(areas[1].getAttribute("aria-pressed"), "true");
          areas[1].click();
          assert.ok(d.querySelector(".ap-toolbar button").disabled);
        }
        if (id === "sidebar") {
          const preview = d.querySelector(".studio-preview").shadowRoot;
          assert.deepEqual(navigation(preview).map(b => b.dataset.view), buttons.map(b => b.dataset.view));
        }
        d.querySelector(".ap-back").click();
      }
      const route = d.querySelector('[data-route="chat"]');
      assert.ok(
        route,
        [...d.querySelectorAll("[data-route]")]
          .map((b) => b.dataset.route)
          .join(),
      );
      route.click();
      await wait();
      assert.deepEqual(errors, []);
      const shadow = d.querySelector(".studio-preview").shadowRoot;
      assert.equal(
        shadow.querySelector("link").href,
        d.querySelector("link").href,
      );
      assert.ok(shadow.querySelector(".send-button"));
      assert.equal(d.body.dataset.frost, frost);
      assert.equal(shadow.querySelector("body").dataset.frost, frost);
      const theme = [...d.head.querySelectorAll("style")].find((el) =>
        el.textContent.includes("[data-kernel-button]"),
      );
      assert.ok(theme);
      assert.ok(
        [...shadow.querySelectorAll("style")].some(
          (el) => el.textContent === theme.textContent,
        ),
      );
      for (const root of [d, shadow])
        assert.equal(
          root.querySelector("button:not([data-kernel-button])")?.outerHTML,
          undefined,
        );

      buttons[2].click();
      d.querySelector(".ap-back").click();
      d.querySelector("[data-route=glass]").click();
      const tools = () => [...d.querySelectorAll(".ap-toolbar button")];
      const disabled = () => tools().map(b => b.disabled);
      const modal = () => [...d.querySelectorAll(".modal-actions button")];
      const blur = () => d.querySelector("[data-key=frostBlur] input");
      const changeBlur = (n) => {
        const slider = blur();
        slider.value = n;
        for (const type of ["input", "change"]) slider.dispatchEvent(new w.Event(type));
        assert.equal(slider.nextElementSibling.value, n + "%");
      };
      assert.equal(tools()[1].textContent, "Вернуть");
      assert.deepEqual(disabled(), [true, true, true]);
      assert.equal(blur().max, "100");
      assert.equal(blur().step, "1");
      assert.equal(blur().value, "38"); // 12 px in legacy profiles
      if (frost === "off") d.querySelector("[data-key=frost] input").click();
      changeBlur(68);
      changeBlur(69);
      assert.deepEqual(disabled(), [false, true, false]);
      tools()[0].click();
      assert.equal(blur().value, "68");
      assert.deepEqual(disabled(), [false, false, false]);
      tools()[1].click();
      assert.equal(blur().value, "69");
      tools()[0].click();
      changeBlur(70);
      assert.equal(tools()[1].disabled, true);
      for (let i = 0; i < 3 && !tools()[0].disabled; i++) tools()[0].click();
      assert.deepEqual(disabled(), [true, false, true]);
      tools()[1].click();
      changeBlur(69);
      for (const target of [buttons[0], buttons[1], d.getElementById("newChat"), d.getElementById("windowClose")]) {
        target.click();
        assert.equal(modal().length, 3);
        modal()[0].click();
        await wait();
        assert.equal(d.querySelector(".view.active").id, "view-settings");
        assert.ok(!tools()[0].disabled);
      }
      buttons[0].click();
      modal()[1].click();
      await wait();
      assert.equal(d.querySelector(".view.active").id, "view-models");
      assert.equal(library.draft.values.frostBlur, 22.08);
      assert.equal(library.profiles[0].theme.values.frostBlur, undefined);
      buttons[2].click();
      canSave = false;
      buttons[1].click();
      modal()[2].click();
      await wait();
      assert.equal(d.querySelector(".view.active").id, "view-settings");
      assert.equal(tools()[0].disabled, false);
      canSave = true;
      buttons[1].click();
      modal()[2].click();
      await wait();
      assert.equal(d.querySelector(".view.active").id, "view-history");
      assert.equal(library.profiles[0].theme.values.frostBlur, 22.08);
      assert.deepEqual(disabled(), [true, true, true]);

      // A preset needs a name before creating the first saved copy.
      buttons[2].click();
      d.querySelector(".ap-back").click();
      d.querySelector(".ap-preset").click();
      d.querySelector("[data-route=glass]").click();
      d.querySelector("[data-key=frost] input").click();
      changeBlur(1);
      buttons[0].click();
      modal()[2].click();
      await wait();
      assert.ok(d.querySelector(".modal-input:focus"));
      modal()[0].click();
      await wait();
      assert.equal(d.querySelector(".view.active").id, "view-settings");
      assert.equal(library.profiles.length, 1);
      buttons[0].click();
      modal()[2].click();
      await wait();
      d.querySelector(".modal .modal-input").value = "New profile";
      modal()[1].click();
      await wait();
      assert.equal(d.querySelector(".view.active").id, "view-models");
      assert.equal(library.profiles[1].name, "New profile");
      assert.equal(library.profiles[1].theme.values.frostBlur, 0.32);
      assert.equal(library.selected, library.profiles[1].id);
      await t.test("history selection, filtering, cancellation and write failures", () => checkHistory(w));
      await t.test("side mouse buttons, nested pages and unsaved theme guard", () => checkPageNavigation(w));
      assert.deepEqual(errors, []);
    },
  );

async function checkHistory(w) {
  const d = w.document;
  const get = (selector) => {
    const element = d.querySelector(selector);
    assert.ok(element, selector);
    return element;
  };
  const click = async (selector) => {
    get(selector).click();
    await wait();
  };
  const search = async (text) => {
    const input = get("#historySearch");
    input.value = text;
    input.dispatchEvent(new w.Event("input", { bubbles: true }));
    await wait();
  };
  const chats = Array.from({ length: 104 }, (_, i) => ({
    id: String(i), title: "Test " + i, model: "test",
    messages: [{ role: "user", content: i < 101 ? "needle" : "other" }],
  }));
  chats[103].messages = [{ role: "user", files: [{ name: "notes.txt" }] }];
  const calls = [];
  let fail = true;
  w.pywebview.api.delete_chats = async (ids) => {
    calls.push([...ids]);
    return { ok: !fail };
  };
  w.dispatchEvent(new w.CustomEvent("history_changed", { detail: chats }));
  await click('[data-view="history"]');
  assert.equal(get(".history-toolbar span").textContent, "Всего чатов: 104");
  const rows = () => d.querySelectorAll(".history-item").length;
  assert.equal(rows(), 100);
  await click(".history-more");
  assert.equal(rows(), 104);
  await click('[data-act="more"]');
  assert.deepEqual([...d.querySelectorAll('.float-menu[role=menu] button')].map(b => b.textContent),
    ["Переименовать", "Экспорт", "Удалить"]);
  d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape" }));
  await click('[data-act="select"]');
  assert.ok(get('[data-act="delete-selected"]').disabled);
  await click(".history-item");
  assert.equal(get(".history-selection [role=status]").textContent, "Выбрано: 1");
  await search("NEEDLE");
  assert.equal(get(".history-selection [role=status]").textContent, "Выбрано: 0");
  assert.equal(rows(), 100);
  await click(".history-selection input");
  assert.equal(get(".history-selection [role=status]").textContent, "Выбрано: 101");
  await click(".history-selection input");
  assert.equal(get(".history-selection [role=status]").textContent, "Выбрано: 0");
  await click(".history-selection input");
  await click('[data-act="delete-selected"]');
  assert.match(get(".modal p").textContent, /101/);
  await mouse(w, 3);
  assert.equal(get(".view.active").id, "view-history");
  await click(".modal-actions button:first-child");
  assert.equal(calls.length, 0);
  await click('[data-act="delete-selected"]');
  await click(".modal-actions .danger");
  assert.equal(rows(), 100);
  assert.equal(get(".history-selection [role=status]").textContent, "Выбрано: 101");
  fail = false;
  await click('[data-act="delete-selected"]');
  await click(".modal-actions .danger");
  assert.deepEqual(calls[1], chats.slice(0, 101).map(chat => chat.id));
  assert.equal(rows(), 0);
  assert.equal(d.querySelectorAll(".sidebar-chat").length, 3);
  await search("");
  assert.equal(rows(), 3);
  await click('[data-act="select"]');
  await click(".history-selection-actions .history-link");
  await click('[data-act="delete-all"]');
  assert.match(get(".modal p").textContent, /3/);
  await click(".modal-actions .danger");
  assert.deepEqual(calls[2], ["101", "102", "103"]);
  assert.equal(rows(), 0);
  assert.equal(d.querySelectorAll(".sidebar-chat").length, 0);
  assert.ok(get('[data-act="delete-all"]').disabled);
}

async function mouse(w, button) {
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "auxclick"])
    w.document.dispatchEvent(new w.MouseEvent(type, { button, bubbles: true, cancelable: true }));
  await wait();
}

async function checkPageNavigation(w) {
  const d = w.document;
  const click = (selector) => d.querySelector(selector).click();
  const view = () => d.querySelector(".view.active").id;
  click("[data-view=models]");
  click("[data-view=settings]");
  click("[data-tab=general]");
  click("[data-tab=appearance]");
  click(".ap-back");
  click("[data-route=wallpaper]");
  await mouse(w, 3);
  assert.ok(d.querySelector("[data-route=wallpaper]"));
  await mouse(w, 4);
  assert.ok(d.querySelector(".ap-wall-tabs"));
  await mouse(w, 3);
  await mouse(w, 3);
  assert.ok(d.querySelector("[data-key=frostBlur]"));
  await mouse(w, 3);
  assert.ok(d.querySelector(".settings-tab.active[data-tab=general]"));
  await mouse(w, 3);
  click("[data-key=frost] input");
  await mouse(w, 3);
  assert.equal(d.querySelectorAll(".modal-actions button").length, 3);
  click(".modal-actions button:first-child");
  await wait();
  assert.equal(view(), "view-settings");
  await mouse(w, 3);
  click(".modal-actions button:nth-child(2)");
  await wait();
  assert.equal(view(), "view-models");
  await mouse(w, 4);
  assert.equal(view(), "view-settings");
  click(".ap-toolbar button:first-of-type");
  click("[data-view=history]");
  await mouse(w, 4);
  assert.equal(view(), "view-history");
  await mouse(w, 3);
  assert.equal(view(), "view-settings");
  await mouse(w, 4);
  assert.equal(view(), "view-history");
}

test("startup keeps the workspace mode but opens a fresh Code chat", async (t) => {
  const errors = [];
  const log = new VirtualConsole();
  log.on("jsdomError", (e) => errors.push(String(e)));
  log.on("error", (...args) =>
    errors.push(args.map((x) => x.stack || x).join(" ")),
  );
  const dom = new JSDOM(read("dist/index.html"), {
    url: "https://kernel.local/",
    runScripts: "outside-only",
    pretendToBeVisual: true,
    virtualConsole: log,
  });
  const w = dom.window,
    d = w.document;
  t.after(() => w.close());
  w.structuredClone = structuredClone;
  w.HTMLElement.prototype.getAnimations = () => [];
  w.HTMLElement.prototype.animate = () => ({ cancel() {}, finished: Promise.resolve() });
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.ResizeObserver = class { observe() {} disconnect() {} };
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.HTMLCanvasElement.prototype.getContext = () => ({
    fillRect() {},
    getImageData: () => ({ data: new Uint8ClampedArray([32, 32, 32, 255]) }),
  });
  w.CSS = { escape: String, supports: () => true };
  const project = { id: "p", name: "Sample", path: "X:/Sample" };
  const task = { id: "a", project_id: "p", title: "Old task", messages: [], changes: [] };
  w.pywebview = {
    api: {
      update_setting: async () => ({ ok: true }),
      bootstrap: async () => ({
        app: { version: "test" },
        appearance: {
          version: 1,
          draft: { base: "dark", values: { frost: "on", radius: 14, area: "shell", wallImage: "on" } },
          selected: "test",
          profiles: [{ id: "test", name: "Test", theme: {} }],
        },
        models: [{ id: "test", name: "Test", installed: null }],
        settings: { last_workspace: "kernel_code" },
        developer_settings: { mock_mode: true },
        chats: [],
        ollama: { installed: true },
        voice: {},
        tts: { voices: [] },
      }),
      get_models: async () => [{ id: "test", name: "Test", installed: true }],
      get_chats: async () => [],
      get_voice_status: async () => ({}),
      get_connection_status: async () => ({ installed: true, running: true }),
      get_metrics: async () => ({}),
      code_bootstrap: async () => ({
        ok: true, projects: [project], active_project_id: project.id,
        tasks: [task], active_task_id: task.id, model: "test",
        settings: {}, limits: { text_chars: 8000 },
      }),
      code_get_task: async () => ({ ok: true, task: structuredClone(task) }),
      code_refresh_models: async () => ({
        ok: true, running: true,
        models: [{ id: "test", name: "Test", installed: true }],
      }),
      code_model_capabilities: async () => ({ ok: true }),
      code_project_tree: async () => ({ ok: true, tree: [] }),
      code_list_changes: async () => ({ ok: true, changes: [] }),
    },
  };
  w.eval(read("dist/" + d.querySelector("script").getAttribute("src")));
  await wait();
  await wait();
  assert.deepEqual(errors, []);
  assert.equal(d.getElementById("modeSwitchLabel").textContent, "Kernel Code");
  assert.equal(d.getElementById("pageTitle").textContent, "Проект не выбран");
  assert.ok(d.getElementById("codeEmpty"));
  assert.equal(d.querySelector("#codeProjectList .kc-item").textContent, project.name);
  assert.equal(d.querySelector("#codeProjectList .sidebar-chat-row").dataset.current, "false");
});

test("first launch without Ollama immediately offers to install it", async (t) => {
  const errors = [];
  const log = new VirtualConsole();
  log.on("jsdomError", (e) => errors.push(String(e)));
  log.on("error", (...args) =>
    errors.push(args.map((x) => x.stack || x).join(" ")),
  );
  const dom = new JSDOM(read("dist/index.html"), {
    url: "https://kernel.local/",
    runScripts: "outside-only",
    pretendToBeVisual: true,
    virtualConsole: log,
  });
  const w = dom.window,
    d = w.document;
  t.after(() => w.close());
  w.structuredClone = structuredClone;
  w.HTMLElement.prototype.getAnimations = () => [];
  w.HTMLElement.prototype.animate = () => ({ cancel() {}, finished: Promise.resolve() });
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.ResizeObserver = class { observe() {} disconnect() {} };
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.HTMLCanvasElement.prototype.getContext = () => ({
    fillRect() {},
    getImageData: () => ({ data: new Uint8ClampedArray([32, 32, 32, 255]) }),
  });
  w.CSS = { escape: String, supports: () => true };
  let installCalls = 0;
  w.pywebview = {
    api: {
      update_setting: async () => ({ ok: true }),
      bootstrap: async () => ({
        app: { version: "test" },
        appearance: {
          version: 1,
          draft: { base: "dark", values: { frost: "on", radius: 14, area: "shell", wallImage: "on" } },
          selected: "test",
          profiles: [{ id: "test", name: "Test", theme: {} }],
        },
        models: [{ id: "test", name: "Test", installed: true }],
        settings: { last_workspace: "kernel_ai" },
        developer_settings: {},
        chats: [],
        ollama: { installed: false, running: false },
        voice: {},
        tts: { voices: [] },
      }),
      get_models: async () => [{ id: "test", name: "Test", installed: true }],
      get_chats: async () => [],
      get_voice_status: async () => ({}),
      get_connection_status: async () => ({ installed: false, running: false }),
      get_metrics: async () => ({}),
      install_ollama: async () => { installCalls++; return { ok: true }; },
    },
  };
  w.eval(read("dist/" + d.querySelector("script").getAttribute("src")));
  await wait();
  await wait();
  // The offer appears at startup itself; nothing is downloaded before consent.
  assert.equal(installCalls, 0);
  assert.equal(d.querySelector(".modal h3")?.textContent, "Установить Ollama?");
  assert.match(d.querySelector(".modal p")?.textContent || "", /без неё чат не работает/);
  assert.deepEqual(
    [...d.querySelectorAll(".modal-actions button")].map((b) => b.textContent),
    ["Не сейчас", "Установить"],
  );
  d.querySelector(".modal-actions button").click();
  await wait();
  assert.equal(d.querySelector(".modal"), null);
  assert.equal(installCalls, 0);

  // Reply style hides in Settings (default Баланс); the model popover keeps
  // only the thinking level, and "＋ Добавить модель" sits under the model list.
  assert.ok(d.querySelector('#settings-model .seg[data-for="settingCreativity"]'));
  assert.equal(d.getElementById("settingCreativity").value, "Сбалансированно");
  assert.match(d.getElementById("modelTrigger").textContent, /Средний/);
  d.getElementById("modelTrigger").click();
  await wait();
  const panel = d.getElementById("chatOptions");
  assert.equal(panel.hidden, false);
  assert.equal(panel.querySelector("#addChatModel"), null);
  assert.equal(panel.querySelector(".seg"), null);
  assert.ok(panel.querySelector("#settingThinking"));
  panel.querySelector(".cs-btn").click();
  await wait();
  const list = d.querySelector('.float-menu[role=listbox]');
  assert.ok(list);
  const items = [...list.querySelectorAll("button")];
  assert.equal(items.length, 2);
  assert.equal(items.at(-1).textContent.trim(), "＋ Добавить модель");
  assert.ok(items.at(-1).classList.contains("choice-add-model"));
  items.at(-1).click();
  await wait();
  assert.equal(d.querySelector(".view.active")?.id, "view-models");
  assert.equal(d.querySelector('.float-menu[role=listbox]'), null);
  assert.deepEqual(errors, []);
});
