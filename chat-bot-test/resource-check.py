"""Read-only health probe, using the existing host supervisor rules."""
import json
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parent.parent / "ia-model"))
import supervisor
try:
    config=json.loads((supervisor.ROOT/"games.json").read_text())
    game=supervisor.gaming(config)
    action=supervisor.decision(game,supervisor.PAUSE.exists(),supervisor.memory_mb(),supervisor.pressure("cpu"),supervisor.pressure("memory"),True,0)
    print(json.dumps({"allowed":action in ("eco","normal"),"profile":action}))
except Exception:
    print('{"allowed":false,"profile":"unavailable"}')
