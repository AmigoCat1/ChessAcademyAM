"""Open the local Windows application after its own server binds the port."""
import errno
import os
from pathlib import Path
import sys
import webbrowser

APP_ROOT = Path(__file__).resolve().parent


def open_app(port):
    if not os.environ.get("ACADEMY_NO_BROWSER"):
        webbrowser.open(f"http://127.0.0.1:{port}/")


def main():
    if not (APP_ROOT / "server.py").is_file():
        print(f"В папке {APP_ROOT} отсутствует server.py. Распакуйте полную сборку и запустите start.cmd из неё.")
        return 1
    sys.path.insert(0, str(APP_ROOT))
    from server import main as serve

    icon = APP_ROOT / "static" / "favicon.ico"
    if not icon.is_file():
        print("В папке приложения отсутствует static/favicon.ico. Распакуйте архив полностью.")
        return 1
    try:
        serve(on_ready=open_app)
    except OSError as error:
        if getattr(error, "winerror", None) == 10048 or error.errno == errno.EADDRINUSE:
            print("Порт уже занят. Закройте окно предыдущего запуска Chess Academy и снова откройте start.cmd.")
            return 1
        raise
    return 0


if __name__ == "__main__":
    sys.exit(main())
