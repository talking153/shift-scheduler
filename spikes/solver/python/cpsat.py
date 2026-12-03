"""Candidate A: OR-Tools CP-SAT (Python; spike-only dependency).

Usage: python cpsat.py <model.json> <out.json> [--time 5] [--workers 1] [--seed 1] [--ready-only]
Reads the shared precomputed model written by src/run-one.js and writes assignments + objective + bound.
"""
import ctypes
import json
import sys
import time

T_START = time.perf_counter()


def peak_rss_kb():
    """Peak working set of this process (Windows), in KB. Matches Node's process.resourceUsage().maxRSS on Windows."""
    if sys.platform != "win32":
        import resource
        return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss

    class PMC(ctypes.Structure):
        _fields_ = [("cb", ctypes.c_ulong), ("PageFaultCount", ctypes.c_ulong),
                    ("PeakWorkingSetSize", ctypes.c_size_t), ("WorkingSetSize", ctypes.c_size_t),
                    ("QuotaPeakPagedPoolUsage", ctypes.c_size_t), ("QuotaPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t), ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                    ("PagefileUsage", ctypes.c_size_t), ("PeakPagefileUsage", ctypes.c_size_t)]
    pmc = PMC()
    pmc.cb = ctypes.sizeof(PMC)
    k32 = ctypes.WinDLL("kernel32")
    psapi = ctypes.WinDLL("psapi")
    k32.GetCurrentProcess.restype = ctypes.c_void_p
    psapi.GetProcessMemoryInfo.argtypes = [ctypes.c_void_p, ctypes.POINTER(PMC), ctypes.c_ulong]
    psapi.GetProcessMemoryInfo(k32.GetCurrentProcess(), ctypes.byref(pmc), pmc.cb)
    return pmc.PeakWorkingSetSize // 1024


def arg(name, default):
    if name in sys.argv:  # last occurrence wins, so callers can override defaults
        return sys.argv[len(sys.argv) - 1 - sys.argv[::-1].index(name) + 1]
    return default


def main():
    out_path = sys.argv[2]
    t0 = time.perf_counter()
    from ortools.sat.python import cp_model  # noqa: import timed as library load
    load_ms = (time.perf_counter() - t0) * 1000
    if "--ready-only" in sys.argv:
        json.dump({"ready": True, "loadMs": load_ms, "sinceScriptStartMs": (time.perf_counter() - T_START) * 1000,
                   "peakRssKb": peak_rss_kb()}, open(out_path, "w"))
        return

    m = json.load(open(sys.argv[1], encoding="utf8"))
    t1 = time.perf_counter()
    W = m["weights"]
    model = cp_model.CpModel()
    x = {}
    y = {}  # (e, s) -> list of x vars
    for e, d in m["legal"]:
        v = model.NewBoolVar(f"x_{e}_{d}")
        x[(e, d)] = v
        y.setdefault((e, m["demands"][d]["shift"]), []).append(v)
    obj = []
    for dm in m["demands"]:
        vs = [x[(e, dm["id"])] for e in range(m["nEmp"]) if (e, dm["id"]) in x]
        u = model.NewIntVar(0, dm["count"], f"u_{dm['id']}")
        model.Add(sum(vs) + u == dm["count"])
        obj.append(dm["weight"] * u)
    windows = m["windows"]
    for e in range(m["nEmp"]):
        my = [s for s in m["shifts"] if (e, s["id"]) in y]
        for s in my:
            if len(y[(e, s["id"])]) > 1:
                model.AddAtMostOne(y[(e, s["id"])])
        for a, b in m["conflicts"]:
            if (e, a) in y and (e, b) in y:
                model.AddAtMostOne(y[(e, a)] + y[(e, b)])
        if sum(s["dur"] for s in my) > m["maxWeekMin"][e]:
            model.Add(sum(s["dur"] * v for s in my for v in y[(e, s["id"])]) <= m["maxWeekMin"][e])
        ws = [[s for s in w["shifts"] if (e, s) in y] for w in windows]
        if all(ws):
            rs = []
            for i, sh in enumerate(ws):
                r = model.NewBoolVar(f"r_{e}_{i}")
                rs.append(r)
                for s in sh:
                    for v in y[(e, s)]:
                        model.AddImplication(r, v.Not())
            model.AddBoolOr(rs)

    def fair(elig, shift_set, hist, weight):
        if not elig:
            return
        vals = []
        for e in elig:
            vals.append(m["coef"][e] * (hist[e] + sum(v for s in shift_set if (e, s) in y for v in y[(e, s)])))
        ub = max(m["coef"]) * 50
        mx = model.NewIntVar(0, ub, "mx")
        mn = model.NewIntVar(0, ub, "mn")
        for v in vals:
            model.Add(mx >= v)
            model.Add(mn <= v)
        obj.append(weight * (mx - mn))

    fair(m["eligibleWeekend"], m["weekend"], m["histWeekend"], W["fairWeekend"])
    fair(m["eligibleClosing"], m["closing"], m["histClosing"], W["fairClosing"])
    for e, s in m["avoidPairs"]:
        obj.extend(W["avoid"] * v for v in y.get((e, s), []))
    for e, s in m["preferPairs"]:
        obj.extend(-W["preferMissed"] * v for v in y.get((e, s), []))
    constant = W["preferMissed"] * len(m["preferPairs"])
    model.Minimize(sum(obj))
    build_ms = (time.perf_counter() - t1) * 1000

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = float(arg("--time", 5))
    if arg("--dtime", None) is not None:
        # Deterministic budget (machine-independent work units); --time then only acts as a safety net.
        solver.parameters.max_deterministic_time = float(arg("--dtime", 5))
    solver.parameters.num_workers = int(arg("--workers", 1))
    solver.parameters.random_seed = int(arg("--seed", 1))
    if arg("--lin", None) is not None:
        solver.parameters.linearization_level = int(arg("--lin", 1))
    t2 = time.perf_counter()
    status = solver.Solve(model)
    solve_ms = (time.perf_counter() - t2) * 1000
    assignments = []
    if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        for (e, d), v in x.items():
            if solver.Value(v):
                dm = m["demands"][d]
                assignments.append({"e": e, "s": dm["shift"], "role": dm["role"]})
    json.dump({
        "assignments": assignments,
        "objective": solver.ObjectiveValue() + constant if assignments else None,
        "bound": solver.BestObjectiveBound() + constant,
        "status": solver.StatusName(status),
        "stats": {"loadMs": load_ms, "buildMs": build_ms, "solveMs": solve_ms,
                  "sinceScriptStartMs": (time.perf_counter() - T_START) * 1000,
                  "deterministicTime": solver.deterministic_time if not callable(solver.deterministic_time) else solver.deterministic_time(), "wallLimitHit": solve_ms >= float(arg("--time", 5)) * 1000 * 0.98,
                  "nBool": len(x), "workers": solver.parameters.num_workers},
        "peakRssKb": peak_rss_kb(),
    }, open(out_path, "w"))


if __name__ == "__main__":
    main()
