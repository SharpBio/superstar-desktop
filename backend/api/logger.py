from loguru import logger
from tqdm import tqdm
import os
import sys

tqdm_stream = sys.stderr

def tqdm_sink(msg):
    tqdm.write(msg.rstrip(), file=tqdm_stream)
    tqdm_stream.flush()

LOG_FILE = os.environ.get("SUPERSTAR_LOG_FILE") or "chaoxing.log"

logger.remove()
# enqueue=False keeps the backend usable in restricted sandboxes that deny
# Windows named pipes; loguru handlers are thread-safe without it.
_console_handler_id = logger.add(tqdm_sink, colorize=True, enqueue=False, level="INFO")
logger.add(LOG_FILE, rotation="10 MB", level="TRACE", encoding="utf-8")


def configure_console_logger(level: str = "INFO"):
    global _console_handler_id
    logger.remove(_console_handler_id)
    _console_handler_id = logger.add(tqdm_sink, colorize=True, enqueue=False, level=level)
