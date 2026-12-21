"""A small todo API with its own steady stream of requests, for the clip."""

import itertools
import time

PATHS = ["GET /todos 200", "GET /todos/3 200", "POST /todos 201", "PATCH /todos/3 200"]

print("todo-api listening on :8080", flush=True)
for n, path in enumerate(itertools.cycle(PATHS), start=1):
    print(f"#{n:<4} {path}", flush=True)
    time.sleep(0.8)
