import sys
import threading
from pathlib import Path

from backend.storage import appearance_store
from backend import core
from backend.api.code import CodeAPIMixin
from backend.services.developer import Developer
from backend.services.window import Window
from backend.services.catalog import Catalog
from backend.services.chat_service import ChatService
from backend.storage.chat_repository import ChatRepository
from backend.services.ollama_service import OllamaService
from backend.services.monitoring import Monitoring
from backend.services.voice import Voice
from backend.services.system import System

class KernelAPI(CodeAPIMixin, Developer, Window, Catalog, ChatService, ChatRepository, OllamaService, Monitoring, Voice, System):
    """Python bridge exposed to the HTML frontend by pywebview."""

    # Every developer toggle ships OFF: a fresh install must talk to the real
    # Ollama, never to the mock chat.
    DEVELOPER_SETTING_DEFAULTS = {
        "dev_mode_enabled": False,
        "mock_mode": False,
        "mock_model_picker": False,
        "mock_failure": False,
        "mock_delay_ms": 100,
        "mock_response": "",
        "force_offline": False,
        "mock_install_title": "Загрузка тестового компонента",
        "mock_install_duration_ms": 10000,
        "mock_install_outcome": "success",
        "mock_install_success_title": "Тестовая установка завершена",
        "mock_install_failure_title": "Ошибка тестовой установки",
        "mock_install_indeterminate": False,
    }
    DEVELOPER_SETTING_VALIDATORS = {
        "dev_mode_enabled": lambda v: type(v) is bool,
        "mock_mode": lambda v: type(v) is bool,
        "mock_model_picker": lambda v: type(v) is bool,
        "mock_failure": lambda v: type(v) is bool,
        "force_offline": lambda v: type(v) is bool,
        "mock_delay_ms": lambda v: type(v) is int and 0 <= v <= 60000,
        "mock_response": lambda v: isinstance(v, str) and len(v) <= 5000,
        "mock_install_title": lambda v: isinstance(v, str) and 1 <= len(v.strip()) <= 120,
        "mock_install_duration_ms": lambda v: type(v) is int and 1000 <= v <= 600000,
        "mock_install_outcome": lambda v: isinstance(v, str) and v in ("success", "failure"),
        "mock_install_success_title": lambda v: isinstance(v, str) and 1 <= len(v.strip()) <= 120,
        "mock_install_failure_title": lambda v: isinstance(v, str) and 1 <= len(v.strip()) <= 120,
        "mock_install_indeterminate": lambda v: type(v) is bool,
    }

    # Attachments travel through WebView as base64; these high safety ceilings
    # prevent accidental memory/disk exhaustion without imposing a small file count.
    MAX_ATTACHMENT_BYTES = 512 * 2**20
    MAX_TOTAL_ATTACHMENT_BYTES = 512 * 2**20
    MAX_CHAT_IMAGE_BYTES = 512 * 2**20
    MAX_TOTAL_STORED_IMAGE_BYTES = 512 * 2**20
    MAX_TOTAL_STORED_TEXT_CHARS = 20_000_000
    MAX_HISTORY_MESSAGES = 1000
    MAX_HISTORY_ITEM_CHARS = 200_000
    MAX_HISTORY_TEXT_CHARS = 20_000_000
    MAX_GENERATED_CHARS = 100_000
    MAX_OLLAMA_LINE_BYTES = 2 * 2**20
    MAX_CONTEXT_IMAGE_BYTES = 512 * 2**20

    def __init__(self):
        self._window = None
        # models.json sits next to the .exe when the user copied it there,
        # otherwise inside the packaged single-file build.
        self._base_dir = (Path(sys.executable).resolve().parent if getattr(sys, "frozen", False)
                         else Path(__file__).resolve().parents[2])
        self._catalog_path = Path(core.models_file())
        self.catalog_error = None
        self._maximized = False
        self._close_approved_once = False
        self._close_confirmation_pending = False
        self._wallpaper_session = appearance_store.start_wallpaper_session()
        self.settings = core.load_settings()
        self._developer_settings_path = Path(core.data_dir()) / "developer_settings.json"
        self.developer_settings = self._load_developer_settings()
        self.chats = core.load_chats()
        self.chat_load_error = core._CHAT_LOAD_FAILED
        self.models = self._load_catalog()
        self._tasks = {}
        self._task_chats = {}
        self._task_responses = {}
        self._lock = threading.RLock()
        self._pull_active = False
        self._pull_model_id = None
        self._pull_cancel = threading.Event()
        self._pull_response = None
        self._voice_installing = False
        self._tts_installing = False
        self._ollama_install_task = None
        self._metrics_lock = threading.Lock()
        self._cpu_sample = None
        self._gpu_metrics = {}
        self._gpu_thread = None
        self._next_gpu_poll = 0.0
        self._init_code()

    def save_appearance(self, value):
        return appearance_store.save(value)

    def store_wallpaper(self, uri):
        return appearance_store.put_image(uri)

    def load_wallpaper(self, key):
        return appearance_store.get_image(key)

    def export_appearance(self, value):
        return appearance_store.export(self._window, value)

    def _attach_window(self, window):
        self._window = window


def create_api():
    core.setup_logging()
    core.setup_https()
    return KernelAPI()
