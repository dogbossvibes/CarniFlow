"""Welpen-Wachstumskurven aus den Rohdaten von Salt et al. 2017 berechnen.

Quelle: Salt C et al. (2017) Growth standard charts for monitoring bodyweight in dogs of
different sizes. PLoS One 12(9): e0182064. Rohdaten: https://datacat.liverpool.ac.uk/377/
(Final_Data_PLOS.zip, 146 MB, CC BY 4.0). Die Daten liegen NICHT im Repo.

Aufruf:  python3 -I scripts/puppy-growth/build-centiles.py /pfad/Final_Data_PLOS.zip > centiles.json
Ergebnis wurde von Hand in features/dogs/puppyGrowth.ts übernommen (p2, p9, p50, p91, p98).
Annäherung an die Methode der Studie (die selbst ein GAMLSS-Modell verwendet):
- Besuche: Vorsorge oder «gesund», Alter 0.20 bis 2.25 Jahre, Gewicht > 0
- Hunde: nie als zu dünn/zu schwer eingestuft (erfasst oder geschätzt), mit 2 bis 3 Jahren normal
- Grössenklasse nach durchschnittlichem Erwachsenengewicht der Rasse: <6.5, <9, <15, <30, <40 kg (>=40 ohne Kurve)
- Geschlecht nach erstem Buchstaben (M/MN, F/FS)
- Pro Lebenswoche 12–104: Fenster ±2 Wochen (ab Woche 26 wachsend), Ausreisser > 4 MAD (log) weg,
  Perzentile, danach geglättet und monoton steigend gemacht.
"""
import json, sys, zipfile
import numpy as np, pandas as pd

P = [2, 9, 25, 50, 75, 91, 98]
cols = ['BREED_ID', 'PET_ID', 'GENDER', 'VISIT_AGE', 'WEIGHT', 'BCS_RECORDED', 'BCS_PREDICTED', 'PREVENTIVE_CARE_VISIT', 'HEALTHY_PET_DIAGNOSIS', 'AV_BREED_WEIGHT']
with zipfile.ZipFile(sys.argv[1]) as z:
    df = pd.read_csv(z.open('Final_Data_PLOS.csv'), usecols=cols, dtype={c: 'str' for c in ['GENDER', 'BCS_RECORDED', 'BCS_PREDICTED', 'PREVENTIVE_CARE_VISIT', 'HEALTHY_PET_DIAGNOSIS']})
w = df.AV_BREED_WEIGHT.values
df['cls'] = np.select([w < 6.5, w < 9, w < 15, w < 30, w < 40], ['I', 'II', 'III', 'IV', 'V'], 'VI')
df['sex'] = df.GENDER.str[0]
bad = set(df.loc[df.BCS_RECORDED.isin(['Thin', 'Heavy']) | df.BCS_PREDICTED.isin(['Thin', 'Heavy']), 'PET_ID'])
adult = df.VISIT_AGE.between(2, 3)
good = set(df.loc[adult & ((df.BCS_PREDICTED == 'Normal') | (df.BCS_RECORDED == 'Normal')), 'PET_ID'])
v = df[((df.PREVENTIVE_CARE_VISIT == 'Y') | (df.HEALTHY_PET_DIAGNOSIS == 'Y')) & df.VISIT_AGE.between(0.2, 2.25) & (df.WEIGHT > 0)]
d = v[v.PET_ID.isin(good) & ~v.PET_ID.isin(bad) & (v.cls != 'VI')].copy()
d['wk'] = (d.VISIT_AGE * 52.1775).round().astype(int)
out = {}
for (c, s), g in d.groupby(['cls', 'sex']):
    rows = []
    for wk in range(12, 105):
        h = 2 if wk < 26 else int(round(2 + (wk - 26) * 0.1))
        x = g[(g.wk >= wk - h) & (g.wk <= wk + h)].WEIGHT.values.astype(float)
        if len(x) < 200:
            rows.append([np.nan] * len(P)); continue
        lx = np.log(x); m = np.median(lx); mad = np.median(abs(lx - m)) * 1.4826
        rows.append(list(np.percentile(x[abs(lx - m) <= 4 * mad], P)))
    raw = pd.DataFrame(rows).interpolate(limit_direction='both')
    early = raw.rolling(3, center=True, min_periods=1).mean().values
    late = raw.rolling(9, center=True, min_periods=1).mean().rolling(5, center=True, min_periods=1).mean().values
    wt = np.clip((np.arange(len(raw)) - 14) / 16, 0, 1)[:, None]
    q = np.maximum.accumulate(early * (1 - wt) + late * wt, axis=0)
    out[f'{c}-{s}'] = {'n_dogs': int(g.PET_ID.nunique()), 'centiles': P, 'c': np.round(q, 2).tolist()}
json.dump(out, sys.stdout)
