"""Only manages guarana-local Ollama; runs on the Linux host."""
import json
import os
import pathlib
import subprocess
import time
import signal
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent
PAUSE = ROOT / ".pause"
INTERVAL = 5
RECOVERY = 90
running = True

def command(*args, timeout=15):
    result = subprocess.run(args, cwd=ROOT, text=True, capture_output=True, timeout=timeout)
    return result

def checked(*args):
    result = command(*args)
    if result.returncode:
        raise RuntimeError(result.stderr.strip() or "command failed")
    return result.stdout.strip()

def compose(*args):
    return checked("docker", "compose", "-p", "guarana-local", "-f", str(ROOT / "compose.yaml"), *args)

def memory_mb():
    for line in pathlib.Path("/proc/meminfo").read_text().splitlines():
        if line.startswith("MemAvailable:"):
            return int(line.split()[1]) // 1024
    raise RuntimeError("MemAvailable unavailable")

def pressure(resource):
    for line in pathlib.Path("/proc/pressure", resource).read_text().splitlines():
        if line.startswith("some "):
            return float(line.split("avg10=")[1].split()[0])
    raise RuntimeError("PSI unavailable")

def classify(names, ids, gamemode, config):
    names = {n.lower() for n in names}
    ids = set(ids)
    if names.intersection(config["heavy_processes"]) or ids.intersection(config["heavy_ids"]):
        return "heavy"
    if ids - set(config["light_ids"]) - {"0"}:
        return config["unknown_game"]
    if names.intersection(config["light_processes"]) or ids.intersection(config["light_ids"]):
        return "light"
    return config["unknown_game"] if gamemode else "idle"

def gaming(config):
    names, ids = set(), set()
    for proc in pathlib.Path("/proc").iterdir():
        if not proc.name.isdigit():
            continue
        try:
            if proc.stat().st_uid != os.getuid():
                continue
            name = (proc / "comm").read_text().strip().lower()
            names.add(name)
            if name in ("steam", "steamwebhelper", "steam-runtime-l", "reaper"):
                continue
            for item in (proc / "environ").read_bytes().split(b"\0"):
                if item.startswith(b"SteamAppId="):
                    value = item.split(b"=", 1)[1]
                    if value.isdigit() and int(value) > 0:
                        ids.add(value.decode())
        except OSError:
            continue
    try:
        status = command("gamemoded", "-s", timeout=3)
        gamemode = "gamemode is active" in (status.stdout + status.stderr).lower()
    except (OSError, subprocess.TimeoutExpired):
        gamemode = False
    return classify(names, ids, gamemode, config)

def decision(game, paused, ram, cpu, mem, active, safe_seconds):
    if game == "heavy" or paused or ram < 3000 or cpu >= 60 or mem >= 10:
        return "stop" if active else "hold"
    if game == "light" and (ram < 4500 or cpu >= 30 or mem >= 3):
        return "stop" if active else "hold"
    if not active:
        return "start" if safe_seconds >= RECOVERY else "hold"
    return "eco" if game == "light" else "normal"

def safe_to_start(game, paused, ram, cpu, mem):
    return game != "heavy" and not paused and ram >= (6500 if game == "light" else 5000) and cpu < 15 and mem < 2

def publish_status(profile, directory=ROOT / "runtime"):
    """Expose only a short-lived resource signal; no host process names or secrets."""
    directory.mkdir(mode=0o755, parents=True, exist_ok=True)
    fd, temp = tempfile.mkstemp(prefix=".status-", dir=directory)
    try:
        with os.fdopen(fd, "w") as output:
            json.dump({"allowed": profile in ("normal", "eco"), "profile": profile, "at": int(time.time()*1000)}, output)
            output.flush()
            os.fsync(output.fileno())
        os.chmod(temp, 0o644)
        os.replace(temp, directory / "status.json")
    finally:
        if os.path.exists(temp):
            os.unlink(temp)

def container_id():
    return compose("ps", "--status", "running", "-q", "ollama")

def stop():
    compose("stop", "-t", "5", "ollama")

def main():
    config = json.loads((ROOT / "games.json").read_text())
    safe_since = None
    last_profile = None
    last_id = None
    try:
        while running:
            try:
                game, paused = gaming(config), PAUSE.exists()
                ram, cpu, mem = memory_mb(), pressure("cpu"), pressure("memory")
                safe = safe_to_start(game, paused, ram, cpu, mem)
                now = time.monotonic()
                safe_since = (safe_since if safe_since is not None else now) if safe else None
                cid = container_id()
                action = decision(game, paused, ram, cpu, mem, bool(cid),
                                  now-safe_since if safe_since is not None else 0)
                publish_status(action)
                if action == "stop":
                    stop()
                    last_profile = last_id = None
                    safe_since = None
                    print(f"IA parada: jogo={game}, RAM={ram}, PSI={cpu}/{mem}, pausa={paused}", flush=True)
                elif action == "start":
                    compose("up", "-d", "--no-build", "--pull", "never", "--no-recreate", "ollama")
                    cid = container_id()
                    profile = "eco" if game == "light" else "normal"
                    if cid:
                        checked("docker", "update", "--cpus", "1.5" if profile == "eco" else "4", cid)
                        last_profile, last_id = profile, cid
                    print(f"IA retomada: {profile}", flush=True)
                    safe_since = None
                elif action in ("eco", "normal") and (action != last_profile or cid != last_id):
                    checked("docker", "update", "--cpus", "1.5" if action == "eco" else "4", cid)
                    last_profile, last_id = action, cid
                    print(f"Perfil: {action}", flush=True)
            except (OSError, RuntimeError, ValueError, subprocess.TimeoutExpired) as exc:
                print(f"Supervisor: {exc}", file=sys.stderr, flush=True)
                safe_since = None
                try:
                    publish_status("hold")
                except OSError:
                    pass
                try:
                    stop()
                except Exception as stop_exc:
                    print(f"Falha ao parar: {stop_exc}", file=sys.stderr)
            time.sleep(INTERVAL)
    finally:
        try:
            publish_status("hold")
        except OSError:
            pass
        try:
            stop()
        except Exception as exc:
            print(f"Falha ao parar: {exc}", file=sys.stderr)

def shutdown(*_):
    global running
    running = False

if __name__ == "__main__":
    signal.signal(signal.SIGTERM, shutdown)
    signal.signal(signal.SIGINT, shutdown)
    main()
