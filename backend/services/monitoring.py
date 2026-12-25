import threading
from time import monotonic

from backend import core


class Monitoring:
    def _cpu_load(self, now):
        # WebView dispatches calls on different threads. Keep one baseline per
        # window instead of psutil.cpu_percent(None)'s per-thread baseline.
        times = core.psutil.cpu_times()
        busy = times.user + times.system
        previous = self._cpu_sample
        self._cpu_sample = now, busy, times.idle
        if previous is None or now - previous[0] > 3:
            return "—"
        active = busy - previous[1]
        idle = times.idle - previous[2]
        if active < 0 or idle < 0 or active + idle <= 0:
            return "—"
        return f"{100 * active / (active + idle):.0f}%"

    def _refresh_gpu(self):
        # nvidia-smi can take seconds. Never block CPU and RAM readings on it.
        sample = core.read_gpu()
        with self._metrics_lock:
            self._gpu_metrics = sample

    def get_metrics(self):
        with self._metrics_lock:
            now = monotonic()
            try:
                cpu = self._cpu_load(now)
            except (AttributeError, OSError):
                self._cpu_sample = None
                cpu = "—"
            if now >= self._next_gpu_poll and (
                self._gpu_thread is None or not self._gpu_thread.is_alive()
            ):
                self._next_gpu_poll = now + 2.5
                self._gpu_thread = threading.Thread(target=self._refresh_gpu, daemon=True)
                self._gpu_thread.start()
            metrics = {**self._gpu_metrics, "cpu_load": cpu}
        try:
            metrics["ram"] = f"{core.psutil.virtual_memory().percent:.0f}%"
        except (AttributeError, OSError):
            metrics["ram"] = "—"
        return metrics

    def free_memory(self):
        with self._lock:
            if self._tasks:
                return {"ok": False, "error": "Нельзя освободить память во время генерации. Дождитесь её завершения."}
            count = core.unload_all()
        return {"ok": True, "count": count}
