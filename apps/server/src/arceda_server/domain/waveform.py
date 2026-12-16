"""Lightweight columnar binary waveform storage, Min-Max pyramid downsampling, and measurements."""

from __future__ import annotations

import array
import bisect
import json
import math
from dataclasses import dataclass, field
from typing import Any

from .ports import StoragePort

PYRAMID_FACTOR = 8


@dataclass(slots=True)
class WaveformColumn:
    name: str
    unit: str
    kind: str  # voltage | current | frequency | time | sweep | other
    real: list[float]
    imag: list[float] | None = None

    @property
    def is_complex(self) -> bool:
        return self.imag is not None


@dataclass(slots=True)
class WaveformDataset:
    analysis_type: str  # op | dc | ac | tran
    engine: str
    engine_version: str
    x_name: str
    x_unit: str
    x_values: list[float]
    columns: list[WaveformColumn]
    op_summary: dict[str, float] = field(default_factory=dict)


def _pack_f64(values: list[float]) -> bytes:
    arr = array.array("d", values)
    return arr.tobytes()


def _unpack_f64(raw: bytes) -> list[float]:
    arr = array.array("d")
    arr.frombytes(raw)
    return arr.tolist()


def _build_minmax_pyramid(
    x_vals: list[float], y_vals: list[float], factor: int = PYRAMID_FACTOR
) -> list[tuple[int, list[float], list[float]]]:
    """Build multi-level Min-Max pyramid preserving exact bucket extrema.

    Each level stores interleaved (x_at_min_or_max, y_min_or_max) pairs ordered by x.
    """
    levels: list[tuple[int, list[float], list[float]]] = []
    n = len(x_vals)
    if n <= 2 * factor:
        return levels

    bucket_size = factor
    while n // bucket_size >= 4:
        px: list[float] = []
        py: list[float] = []
        for start in range(0, n, bucket_size):
            end = min(n, start + bucket_size)
            min_idx = start
            max_idx = start
            min_v = y_vals[start]
            max_v = y_vals[start]
            for i in range(start + 1, end):
                v = y_vals[i]
                if v < min_v:
                    min_v = v
                    min_idx = i
                if v > max_v:
                    max_v = v
                    max_idx = i
            if min_idx == max_idx:
                px.append(x_vals[min_idx])
                py.append(min_v)
            elif min_idx < max_idx:
                px.append(x_vals[min_idx])
                py.append(min_v)
                px.append(x_vals[max_idx])
                py.append(max_v)
            else:
                px.append(x_vals[max_idx])
                py.append(max_v)
                px.append(x_vals[min_idx])
                py.append(min_v)
        levels.append((bucket_size, px, py))
        bucket_size *= factor
    return levels


def _sanitize_col_filename(index: int) -> str:
    return f"col_{index:04d}"


def write_waveform_bundle(
    dataset: WaveformDataset,
    storage: StoragePort,
    prefix: str,
) -> dict[str, Any]:
    """Persist columnar Float64 binaries + precomputed Min-Max pyramid indices to StoragePort."""
    base = prefix.rstrip("/")
    storage.put_bytes(f"{base}/x.f64", _pack_f64(dataset.x_values))

    col_meta: list[dict[str, Any]] = []
    for idx, col in enumerate(dataset.columns):
        slug = _sanitize_col_filename(idx)
        storage.put_bytes(f"{base}/{slug}.real.f64", _pack_f64(col.real))
        if col.imag is not None:
            storage.put_bytes(f"{base}/{slug}.imag.f64", _pack_f64(col.imag))
            mag = [math.hypot(r, im) for r, im in zip(col.real, col.imag, strict=True)]
        else:
            mag = col.real

        pyramid_meta: list[dict[str, Any]] = []
        for lvl_idx, (bucket_size, px, py) in enumerate(
            _build_minmax_pyramid(dataset.x_values, mag)
        ):
            storage.put_bytes(f"{base}/{slug}.pyr{lvl_idx}.x.f64", _pack_f64(px))
            storage.put_bytes(f"{base}/{slug}.pyr{lvl_idx}.y.f64", _pack_f64(py))
            pyramid_meta.append(
                {
                    "level": lvl_idx,
                    "bucketSize": bucket_size,
                    "pointCount": len(px),
                }
            )

        col_meta.append(
            {
                "index": idx,
                "slug": slug,
                "name": col.name,
                "unit": col.unit,
                "kind": col.kind,
                "isComplex": col.is_complex,
                "pyramid": pyramid_meta,
            }
        )

    metadata: dict[str, Any] = {
        "analysisType": dataset.analysis_type,
        "engine": dataset.engine,
        "engineVersion": dataset.engine_version,
        "xName": dataset.x_name,
        "xUnit": dataset.x_unit,
        "pointCount": len(dataset.x_values),
        "columns": col_meta,
        "opSummary": dataset.op_summary,
    }
    storage.put_bytes(
        f"{base}/metadata.json",
        json.dumps(metadata, indent=2, sort_keys=True).encode("utf-8"),
    )
    return metadata


def read_waveform_metadata(storage: StoragePort, prefix: str) -> dict[str, Any]:
    base = prefix.rstrip("/")
    raw = storage.get_bytes(f"{base}/metadata.json")
    return json.loads(raw.decode("utf-8"))  # type: ignore[no-any-return]


def _unwrap_degrees(phases_deg: list[float]) -> list[float]:
    if not phases_deg:
        return []
    out = [phases_deg[0]]
    offset = 0.0
    prev = phases_deg[0]
    for cur in phases_deg[1:]:
        diff = cur - prev
        if diff > 180.0:
            offset -= 360.0
        elif diff < -180.0:
            offset += 360.0
        out.append(cur + offset)
        prev = cur
    return out


def _realtime_minmax_bucket(
    xs: list[float], ys: list[float], max_points: int
) -> tuple[list[float], list[float]]:
    n = len(xs)
    if n <= max_points or max_points < 4:
        return xs, ys
    num_buckets = max(1, max_points // 2)
    step = n / num_buckets
    out_x: list[float] = []
    out_y: list[float] = []
    for b in range(num_buckets):
        start = int(b * step)
        end = min(n, int((b + 1) * step))
        if start >= end:
            continue
        min_i = start
        max_i = start
        min_v = ys[start]
        max_v = ys[start]
        for i in range(start + 1, end):
            v = ys[i]
            if v < min_v:
                min_v = v
                min_i = i
            if v > max_v:
                max_v = v
                max_i = i
        if min_i == max_i:
            out_x.append(xs[min_i])
            out_y.append(min_v)
        elif min_i < max_i:
            out_x.append(xs[min_i])
            out_y.append(min_v)
            out_x.append(xs[max_i])
            out_y.append(max_v)
        else:
            out_x.append(xs[max_i])
            out_y.append(max_v)
            out_x.append(xs[min_i])
            out_y.append(min_v)
    return out_x, out_y


def query_waveform_viewport(
    storage: StoragePort,
    prefix: str,
    channels: list[str] | None = None,
    x_min: float | None = None,
    x_max: float | None = None,
    max_points: int = 2000,
) -> dict[str, Any]:
    """Query viewport waveform data using precomputed Min-Max pyramid when exceeding max_points."""
    base = prefix.rstrip("/")
    meta = read_waveform_metadata(storage, base)
    x_all = _unpack_f64(storage.get_bytes(f"{base}/x.f64"))
    total_points = len(x_all)

    if total_points == 0:
        return {
            "analysisType": meta["analysisType"],
            "xName": meta["xName"],
            "xUnit": meta["xUnit"],
            "totalPoints": 0,
            "downsampled": False,
            "series": [],
            "opSummary": meta.get("opSummary", {}),
        }

    lo = bisect.bisect_left(x_all, x_min) if x_min is not None else 0
    hi = bisect.bisect_right(x_all, x_max) if x_max is not None else total_points
    lo = max(0, min(lo, total_points))
    hi = max(lo, min(hi, total_points))
    window_len = hi - lo

    wanted = {c.lower() for c in channels} if channels else None
    series_out: list[dict[str, Any]] = []
    any_downsampled = False

    for col in meta["columns"]:
        if wanted is not None and col["name"].lower() not in wanted:
            continue
        slug = col["slug"]
        is_complex = bool(col["isComplex"])

        if not is_complex and window_len > max_points:
            any_downsampled = True
            # Try selecting the finest precomputed Min-Max pyramid level that fits <= max_points
            chosen_level = None
            for lvl in col.get("pyramid", []):
                est = (window_len // max(1, int(lvl["bucketSize"]))) * 2
                if est <= max_points:
                    chosen_level = lvl
                    break

            if chosen_level is not None:
                lvl_i = int(chosen_level["level"])
                px = _unpack_f64(storage.get_bytes(f"{base}/{slug}.pyr{lvl_i}.x.f64"))
                py = _unpack_f64(storage.get_bytes(f"{base}/{slug}.pyr{lvl_i}.y.f64"))
                p_lo = bisect.bisect_left(px, x_min) if x_min is not None else 0
                p_hi = bisect.bisect_right(px, x_max) if x_max is not None else len(px)
                sx, sy = px[p_lo:p_hi], py[p_lo:p_hi]
            else:
                y_raw = _unpack_f64(storage.get_bytes(f"{base}/{slug}.real.f64"))
                sx, sy = _realtime_minmax_bucket(x_all[lo:hi], y_raw[lo:hi], max_points)

            series_out.append(
                {
                    "name": col["name"],
                    "unit": col["unit"],
                    "kind": col["kind"],
                    "isComplex": False,
                    "x": sx,
                    "y": sy,
                }
            )
        elif not is_complex:
            y_raw = _unpack_f64(storage.get_bytes(f"{base}/{slug}.real.f64"))
            series_out.append(
                {
                    "name": col["name"],
                    "unit": col["unit"],
                    "kind": col["kind"],
                    "isComplex": False,
                    "x": x_all[lo:hi],
                    "y": y_raw[lo:hi],
                }
            )
        else:
            r_raw = _unpack_f64(storage.get_bytes(f"{base}/{slug}.real.f64"))[lo:hi]
            i_raw = _unpack_f64(storage.get_bytes(f"{base}/{slug}.imag.f64"))[lo:hi]
            xs = x_all[lo:hi]
            mag = [math.hypot(r, im) for r, im in zip(r_raw, i_raw, strict=True)]
            mag_db = [20.0 * math.log10(max(m, 1e-30)) for m in mag]
            phase_deg = _unwrap_degrees(
                [math.degrees(math.atan2(im, r)) for r, im in zip(r_raw, i_raw, strict=True)]
            )
            series_out.append(
                {
                    "name": col["name"],
                    "unit": col["unit"],
                    "kind": col["kind"],
                    "isComplex": True,
                    "x": xs,
                    "magnitude": mag,
                    "magnitudeDb": mag_db,
                    "phaseDeg": phase_deg,
                }
            )

    return {
        "analysisType": meta["analysisType"],
        "xName": meta["xName"],
        "xUnit": meta["xUnit"],
        "totalPoints": total_points,
        "windowPoints": window_len,
        "downsampled": any_downsampled,
        "series": series_out,
        "opSummary": meta.get("opSummary", {}),
    }


def measure_waveform_channel(
    storage: StoragePort,
    prefix: str,
    channel: str,
    x_min: float | None = None,
    x_max: float | None = None,
) -> dict[str, Any]:
    """Compute deterministic electrical metrics (time/DC stats or AC Bode gain & -3dB bandwidth)."""
    base = prefix.rstrip("/")
    meta = read_waveform_metadata(storage, base)
    col = next((c for c in meta["columns"] if c["name"].lower() == channel.lower()), None)
    if col is None:
        raise ValueError(f"Channel not found: {channel}")

    x_all = _unpack_f64(storage.get_bytes(f"{base}/x.f64"))
    lo = bisect.bisect_left(x_all, x_min) if x_min is not None else 0
    hi = bisect.bisect_right(x_all, x_max) if x_max is not None else len(x_all)
    xs = x_all[lo:hi]
    if not xs:
        raise ValueError("Empty measurement window.")

    slug = col["slug"]
    if col["isComplex"]:
        r_raw = _unpack_f64(storage.get_bytes(f"{base}/{slug}.real.f64"))[lo:hi]
        i_raw = _unpack_f64(storage.get_bytes(f"{base}/{slug}.imag.f64"))[lo:hi]
        mag = [math.hypot(r, im) for r, im in zip(r_raw, i_raw, strict=True)]
        mag_db = [20.0 * math.log10(max(m, 1e-30)) for m in mag]
        phase_deg = _unwrap_degrees(
            [math.degrees(math.atan2(im, r)) for r, im in zip(r_raw, i_raw, strict=True)]
        )
        dc_gain_db = mag_db[0]
        peak_idx = max(range(len(mag_db)), key=lambda i: mag_db[i])
        peak_gain_db = mag_db[peak_idx]
        target_db = peak_gain_db - 3.0

        f_3db: float | None = None
        for i in range(peak_idx, len(mag_db) - 1):
            if mag_db[i] >= target_db >= mag_db[i + 1]:
                frac = (
                    (mag_db[i] - target_db) / (mag_db[i] - mag_db[i + 1])
                    if mag_db[i] != mag_db[i + 1]
                    else 0.0
                )
                # Log-frequency interpolation for AC sweep accuracy
                log_f = math.log10(xs[i]) + frac * (math.log10(xs[i + 1]) - math.log10(xs[i]))
                f_3db = 10.0**log_f
                break

        return {
            "channel": col["name"],
            "analysisType": meta["analysisType"],
            "dcGainDb": dc_gain_db,
            "peakGainDb": peak_gain_db,
            "peakFrequencyHz": xs[peak_idx],
            "bandwidth3dbHz": f_3db,
            "phaseAtPeakDeg": phase_deg[peak_idx],
        }

    ys = _unpack_f64(storage.get_bytes(f"{base}/{slug}.real.f64"))[lo:hi]
    y_min = min(ys)
    y_max = max(ys)
    pk_pk = y_max - y_min

    # Trapezoidal integration for accurate mean & RMS on non-uniform SPICE timesteps
    span = xs[-1] - xs[0]
    if span > 0 and len(xs) >= 2:
        area = 0.0
        sq_area = 0.0
        for i in range(len(xs) - 1):
            dt = xs[i + 1] - xs[i]
            area += 0.5 * (ys[i] + ys[i + 1]) * dt
            sq_area += 0.5 * (ys[i] * ys[i] + ys[i + 1] * ys[i + 1]) * dt
        mean = area / span
        rms = math.sqrt(max(0.0, sq_area / span))
    else:
        mean = sum(ys) / len(ys)
        rms = math.sqrt(sum(v * v for v in ys) / len(ys))

    # 10% -> 90% rise time & overshoot (relative to steady final value)
    rise_time: float | None = None
    overshoot_pct: float | None = None
    if pk_pk > 1e-12 and len(xs) >= 3:
        lo_10 = y_min + 0.1 * pk_pk
        hi_90 = y_min + 0.9 * pk_pk
        t10: float | None = None
        t90: float | None = None
        for i in range(len(ys) - 1):
            if t10 is None and ys[i] <= lo_10 <= ys[i + 1] and ys[i + 1] != ys[i]:
                t10 = xs[i] + (lo_10 - ys[i]) / (ys[i + 1] - ys[i]) * (xs[i + 1] - xs[i])
            if t10 is not None and ys[i] <= hi_90 <= ys[i + 1] and ys[i + 1] != ys[i]:
                t90 = xs[i] + (hi_90 - ys[i]) / (ys[i + 1] - ys[i]) * (xs[i + 1] - xs[i])
                break
        if t10 is not None and t90 is not None and t90 >= t10:
            rise_time = t90 - t10

        steady = ys[-1]
        if abs(steady - y_min) > 1e-12 and y_max > steady:
            overshoot_pct = (y_max - steady) / abs(steady - y_min) * 100.0

    # Zero-crossing (around midpoint) frequency estimation
    mid = 0.5 * (y_min + y_max)
    crossings: list[float] = []
    if pk_pk > 1e-12:
        for i in range(len(ys) - 1):
            if ys[i] < mid <= ys[i + 1]:
                frac = (mid - ys[i]) / (ys[i + 1] - ys[i])
                crossings.append(xs[i] + frac * (xs[i + 1] - xs[i]))
    freq_hz: float | None = None
    if len(crossings) >= 2:
        avg_period = (crossings[-1] - crossings[0]) / (len(crossings) - 1)
        if avg_period > 0:
            freq_hz = 1.0 / avg_period

    return {
        "channel": col["name"],
        "analysisType": meta["analysisType"],
        "min": y_min,
        "max": y_max,
        "pkPk": pk_pk,
        "mean": mean,
        "rms": rms,
        "riseTime": rise_time,
        "overshootPct": overshoot_pct,
        "frequencyHz": freq_hz,
    }
