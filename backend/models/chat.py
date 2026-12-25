from backend import core


def valid_chat_options(options: object) -> bool:
    return (isinstance(options, dict) and isinstance(options.get("creativity"), str)
            and options["creativity"] in core.CREATIVITY and isinstance(options.get("num_ctx_label"), str)
            and options["num_ctx_label"] in core.CTX_OPTIONS
            and set(options) <= {"num_ctx_label", "creativity", "context_mode"}
            and options.get("context_mode", "auto") in ("auto", "manual", "max"))

