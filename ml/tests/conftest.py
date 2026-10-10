import json
import os
import sys
from pathlib import Path

import pytest

ML_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ML_DIR))

ARTIFACTS = Path(os.environ.get("PTP_ARTIFACTS", ML_DIR / "artifacts"))


@pytest.fixture(scope="session")
def model():
    path = ARTIFACTS / "model.json"
    if not path.exists():
        pytest.skip(f"{path} not built yet (run ml/pipeline.py)")
    return json.loads(path.read_text())


@pytest.fixture(scope="session")
def parity_cases():
    path = ARTIFACTS / "parity_cases.json"
    if not path.exists():
        pytest.skip(f"{path} not built yet (run ml/pipeline.py)")
    return json.loads(path.read_text())
