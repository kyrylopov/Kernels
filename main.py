import sys

if __name__ == "__main__":
    if not getattr(sys, "frozen", False):
        from scripts.build import ensure_current
        ensure_current()
    import backend.app
