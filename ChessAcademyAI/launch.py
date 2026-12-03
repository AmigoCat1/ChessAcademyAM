"""Start the local application and open the browser once this server is ready."""
import os
from functools import partial
from pathlib import Path
import subprocess
import sys
import time
import urllib.request
import webbrowser


def main():
    root = Path(__file__).resolve().parent
    base = "http://127.0.0.1:8765"
    process = subprocess.Popen([sys.executable, str(root / "server.py")], cwd=root)
    request = partial(urllib.request.urlopen, base, timeout=0.4)
    try:
        for _ in range(80):
            if process.poll() is not None:
                return process.returncode
            try:
                with request() as response:
                    if response.status == 200:
                        print(f"Chess Academy AI: {base}", flush=True)
                        if not os.environ.get("ACADEMY_NO_BROWSER"):
                            webbrowser.open(base)
                        break
            except OSError:
                time.sleep(0.15)
        return process.wait()
    except KeyboardInterrupt:
        return 0
    finally:
        if process.poll() is None:
            process.terminate()
            process.wait()


if __name__ == "__main__":
    sys.exit(main())
