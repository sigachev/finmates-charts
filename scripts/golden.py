"""Reference values for indicator tests, computed with pandas from textbook formulas.
Run: python3 -I scripts/golden.py > packages/indicators/src/__fixtures__/golden.json"""
import json, math
import numpy as np, pandas as pd

rs = np.random.default_rng(42)
n = 300
close = 100 * np.exp(np.cumsum(rs.normal(0, 0.01, n)))
open_ = np.concatenate([[close[0]], close[:-1]]) * (1 + rs.normal(0, 0.002, n))
high = np.maximum(open_, close) * (1 + np.abs(rs.normal(0, 0.004, n)))
low = np.minimum(open_, close) * (1 - np.abs(rs.normal(0, 0.004, n)))
vol = rs.integers(100, 1000, n).astype(float)
df = pd.DataFrame({"time": np.arange(n) * 86400, "open": open_, "high": high, "low": low, "close": close, "volume": vol})
c, h, l, v = df.close, df.high, df.low, df.volume

def ema(s, p):  # SMA-seeded EMA, starting at the first value
    out = pd.Series(np.nan, index=s.index)
    f = s.first_valid_index()
    out.iloc[f + p - 1] = s.iloc[f:f + p].mean()
    a = 2 / (p + 1)
    for i in range(f + p, len(s)): out.iloc[i] = a * s.iloc[i] + (1 - a) * out.iloc[i - 1]
    return out

def rma(s, p):
    s = s.copy(); first = s.first_valid_index()
    out = pd.Series(np.nan, index=s.index)
    out.iloc[first + p - 1] = s.iloc[first:first + p].mean()
    for i in range(first + p, len(s)): out.iloc[i] = (s.iloc[i] + (p - 1) * out.iloc[i - 1]) / p
    return out

tr = pd.concat([h - l, (h - c.shift()).abs(), (l - c.shift()).abs()], axis=1).max(axis=1)
tr.iloc[0] = h.iloc[0] - l.iloc[0]
d = c.diff()
up, dn = rma(d.clip(lower=0), 14), rma(-d.clip(upper=0), 14)
macd = ema(c, 12) - ema(c, 26)
sig = ema(macd, 9)
hh, ll = h.rolling(14).max(), l.rolling(14).min()
tp = (h + l + c) / 3
cci_ma = tp.rolling(20).mean()
md = tp.rolling(20).apply(lambda x: np.mean(np.abs(x - x.mean())), raw=True)
w = np.arange(1, 21)
obv = (np.sign(c.diff()).fillna(0) * v).cumsum()
mf = tp * v
pos = mf.where(tp > tp.shift(), 0.0); pos.iloc[0] = np.nan
neg = mf.where(tp < tp.shift(), 0.0); neg.iloc[0] = np.nan
mfi = 100 - 100 / (1 + pos.rolling(14).sum() / neg.rolling(14).sum())

out = {
    "bars": df.to_dict(orient="records"),
    "sma20": c.rolling(20).mean().tolist(),
    "ema20": ema(c, 20).tolist(),
    "wma20": c.rolling(20).apply(lambda x: np.dot(x, w) / w.sum(), raw=True).tolist(),
    "bb_upper": (c.rolling(20).mean() + 2 * c.rolling(20).std(ddof=0)).tolist(),
    "rsi14": (100 - 100 / (1 + up / dn)).tolist(),
    "atr14": rma(tr, 14).tolist(),
    "macd": macd.tolist(), "macd_signal": sig.tolist(),
    "stoch_k": (100 * (c - ll) / (hh - ll)).tolist(),
    "cci20": ((tp - cci_ma) / (0.015 * md)).tolist(),
    "willr14": (-100 * (hh - c) / (hh - ll)).tolist(),
    "obv": obv.tolist(),
    "mfi14": mfi.tolist(),
}
print(json.dumps({k: ([None if isinstance(x, float) and math.isnan(x) else x for x in val] if k != "bars" else val) for k, val in out.items()}))
