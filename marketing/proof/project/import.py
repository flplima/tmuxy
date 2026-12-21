"""A long job with a counter, so a restart would show."""

import time

for n in range(1, 5001):
    print(f"\rimporting todos  {n} / 5000", end="", flush=True)
    time.sleep(0.05)
print("\ndone")
