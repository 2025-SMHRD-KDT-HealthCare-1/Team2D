import os
import subprocess
import sys

import uvicorn
from dotenv import load_dotenv
from fastapi import FastAPI

load_dotenv()

app = FastAPI()

_runner = None


def get_python_executable():
    return sys.executable


@app.get("/health")
def health():
    return {"ok": True}


@app.post("/start")
def start():
    global _runner
    if _runner and _runner.poll() is None:
        return {"ok": True, "running": True}

    env = os.environ.copy()
    env["AI_SERVICE_MODE"] = "1"

    _runner = subprocess.Popen(
        [
            get_python_executable(),
            "-c",
            "import cam_skeleton; cam_skeleton.run_inference_loop(emit_event=cam_skeleton.post_backend_event)",
        ],
        cwd=os.path.dirname(__file__),
        env=env,
    )
    return {"ok": True, "running": True}


@app.post("/stop")
def stop():
    global _runner
    if _runner and _runner.poll() is None:
        _runner.terminate()
        _runner.wait(timeout=5)
    _runner = None
    return {"ok": True, "running": False}


if __name__ == "__main__":
    uvicorn.run("app:app", host="0.0.0.0", port=8000, reload=False)
