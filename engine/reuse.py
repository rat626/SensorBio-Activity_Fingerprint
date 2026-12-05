"""Import Tarun's pipeline modules without changing or moving them."""
import sys

import matplotlib

matplotlib.use("Agg")

from .config import PIPELINE_DIR, REPO_ROOT

for path in (str(PIPELINE_DIR), str(REPO_ROOT)):
    if path not in sys.path:
        sys.path.insert(0, path)

import circadian  # noqa: E402  (sensorbio-mapper/circadian.py)
import mapper  # noqa: E402  (sensorbio-mapper/mapper.py)

__all__ = ["circadian", "mapper"]
