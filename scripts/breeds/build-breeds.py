#!/usr/bin/env python3
"""Erzeugt features/dogs/breeds/fciBreeds.generated.ts aus der FCI-Rassenliste.

Quellen (Stand 13.12.2026):
- data/fci-breeds-{en,de,fr}.csv: FCI-Nomenklatur, gesammelt von github.com/paiv/fci-breeds
  (MIT, siehe data/LICENSE-paiv-fci-breeds), Ursprung https://www.fci.be/<lang>/nomenclature/.
  Die FCI liefert die Namen nur in Grossbuchstaben; die Schreibweise wird hier automatisch
  gesetzt und über data/overrides.json korrigiert.
- data/names-it.json: italienische Namen, von Hand (die FCI-Liste gibt es nicht auf Italienisch).
- data/weights-fci.json: Erwachsenengewicht laut FCI-Rassestandard, von Hand übertragen.

Aufruf: python3 scripts/breeds/build-breeds.py
"""
import csv, json, re, pathlib

ROOT = pathlib.Path(__file__).resolve().parent
DATA = ROOT / 'data'
OUT = ROOT.parent.parent / 'features' / 'dogs' / 'breeds' / 'fciBreeds.generated.ts'

GROUPS = {
    'Sheepdogs and Cattledogs': 1, 'Pinscher and Schnauzer': 2, 'Terriers': 3, 'Dachshunds': 4,
    'Spitz and primitive types': 5, 'Scent hounds and related breeds': 6, 'Pointing Dogs': 7,
    'Retrievers': 8, 'Companion and Toy Dogs': 9, 'Sighthounds': 10,
}
def tc_word(w, lows):
    if not w: return w
    lw=w.lower()
    if lw in lows: return lw
    # handle hyphen and apostrophe
    def cap(x):
        return x[:1].upper()+x[1:].lower() if x else x
    parts=re.split(r'(-)',w)
    out=[]
    for p in parts:
        if p=='-': out.append(p); continue
        if "'" in p:
            a,b=p.split("'",1)
            if a.lower() in ('d','l','dell'): out.append(a.lower()+"'"+cap(b))
            else: out.append(cap(a)+"'"+b.lower())
        else: out.append(cap(p))
    return ''.join(out)
def title(s, lows):
    s=re.sub(r'\s+',' ',s.strip())
    ws=s.split(' ')
    r=[tc_word(w,lows) if i>0 else tc_word(w,set()) for i,w in enumerate(ws)]
    return ' '.join(r)

LOWS = {
    'en': {'of', 'and', 'the', 'de', 'du', "dell'etna"},
    'de': {'von', 'der', 'de', 'des', 'du', 'mit', 'und', 'genannt', "dell'etna"},
}
ACC={'EPAGNEUL':'épagneul','LEVRIER':'lévrier','LEVRETTE':'levrette','ARRET':'arrêt','MATIN':'mâtin','ECOSSAIS':'écossais','SIBERIE':'Sibérie','PYRENEES':'Pyrénées','VENDEEN':'vendéen','BRESILIEN':'brésilien','TCHEQUE':'tchèque','TCHECOSLOVAQUE':'tchécoslovaque','COREEN':'coréen','MERIDIONALE':'méridionale','NEERLANDAIS':'néerlandais','EUROPEEN':'européen','CONTINENTAL-EUROPEEN':'continental-européen','PEROU':'Pérou','GEANT':'géant','NORVEGIEN':'norvégien','SUEDOIS':'suédois','AMERICAIN':'américain','AGREMENT':'agrément','THAILANDAIS':'thaïlandais','THAILANDE':'Thaïlande','CRETE':'crête','RHODESIE':'Rhodésie','CARELIE':'Carélie','ARIEGEOIS':'ariégeois','ARTESIEN':'artésien','TIBETAIN':'tibétain','PEKINOIS':'pékinois','SAMOYEDE':'samoyède','BAVIERE':'Bavière','FRISE':'frisé','VALLEE':'vallée','ECOSSE':'Écosse','A':'à','ROUSSE':'russe','YOUGOSLAVE':'yougoslave','CANICHE':'caniche','POLONAIS':'polonais','HONGROIS':'hongrois','SLOVAQUE':'slovaque','LEONBERG':'Leonberg','ESQUIMAU':'esquimau','RUSSO-EUROPEEN':'russo-européen','OEILLE':'oeillé','QUATRE-OEILLE':'quatre-œillé','TERRE-NEUVE':'Terre-Neuve','ENTLEBUCH':'Entlebuch','ARIÈGE':'Ariège','VENERIE':'vénerie','HERZEGOVINE':'Herzégovine','BUCOVINE':'Bucovine','MIORITZA':'Mioritza','CARPATHES':'Carpathes','DANO-SUEDOIS':'dano-suédois','ROUMAIN':'roumain','IAKOUTIE':'Iakoutie','SEVILLE':'Séville','PICARDIE':'Picardie','TULEAR':'Tuléar','NOUVELLE':'Nouvelle-','REVEREND':'révérend','MACAREUX':'macareux','ETNA':'Etna','SAO':'São','CAO':'Cão','RATIER':'ratier','VALENCIEN':'valencien','ANDALOU':'andalou','ELAN':'élan','MAREMME':'Maremme'}
PROPER={'beauce','brie','bordeaux','gascogne','bretagne','burgos','alentejo','shetland','yorkshire','manchester','boston','istrie','save','bosnie','castro','laboreiro','ardennes','flandres','serra','estrela','aires','auvergne','bourbonnais','pont-audemer','saint-germain','saint','hubert','småland','schiller','hamilton','drente','tibet','canaan','groenland','karst','montenegro','tulear','romagne','hanovre','halden','hygen','norrbotten','majorque','caucase','canaries','miguel','taiwan','kintamani','bali','prague','bohême','charplanina','weimar','westphalie','münster','korthals','labrador','chesapeake','baie','kerry','gordon','bedlington','king','charles','cavalier','mont','saint-bernard','entlebuch','appenzellois','alpes','styrie','atlas','alaska','glen','imaal','lancashire','sealyham','skye','welsh','corgi','cardigan','pembroke','airedale','cairn','norfolk','norwich','lakeland','dandie','dinmont','west','highland','white','staffordshire','bull','fox','jack','russell','parson','sussex','clumber','field','springer','english','golden','flat','curly','irish','sussex','ibiza','pharaon','asie','pérou','chine','japon','pyrénées','sibérie','rhodésie','carélie','bavière','écosse','thaïlande','iakoutie','herzégovine','croatie','bucovine','mioritza','carpathes','maremme','abruzzes','frise','smoushond','artois','vendée','mexique','islande','oysel','saarloos','leonberg','terre-neuve','nouvelle-écosse','são','etna','ariège','picardie'}
def fr(s):
    s=re.sub(r'\s+',' ',s.strip())
    toks=re.split(r"(\s+|-|')",s)
    out=[]
    for t in toks:
        if not t or re.match(r"\s+|-|'",t): out.append(t); continue
        u=t.upper()
        w=ACC.get(u,t.lower())
        if w.lower() in PROPER: w=w[:1].upper()+w[1:]
        out.append(w)
    r=''.join(out)
    return r[:1].upper()+r[1:]


def read(lang):
    with open(DATA / f'fci-breeds-{lang}.csv', newline='', encoding='utf-8') as f:
        return {r['id']: r for r in csv.DictReader(f)}


def main():
    en, de, frr = read('en'), read('de'), read('fr')
    it = json.load(open(DATA / 'names-it.json', encoding='utf-8'))
    ov = json.load(open(DATA / 'overrides.json', encoding='utf-8'))
    weights = json.load(open(DATA / 'weights-fci.json', encoding='utf-8'))
    rows = []
    for fid, r in sorted(en.items(), key=lambda kv: int(kv[0])):
        names = {
            'de': ov['de'].get(fid) or title(de[fid]['name'], LOWS['de']),
            'fr': ov['fr'].get(fid) or fr(frr[fid]['name']),
            'it': it[fid],
            'en': ov['en'].get(fid) or title(r['name'], LOWS['en']),
        }
        entry = {'id': f'fci-{fid}', 'fci': int(fid), 'group': GROUPS[r['group']], **names}
        if r['provisional'].strip():
            entry['provisional'] = True
        if fid in ov['aliases']:
            entry['aliases'] = ov['aliases'][fid]
        w = weights.get(fid)
        if w:
            entry['weightKg'] = {{'m': 'male', 'f': 'female', 'a': 'any'}[k]: v for k, v in w.items()}
        rows.append(entry)
    by_fci = {e['fci']: e for e in rows}
    for v in ov['varieties']:
        base = by_fci[v['fci']]
        entry = {'id': v['id'], 'fci': v['fci'], 'group': base['group'], 'de': v['de'], 'fr': v['fr'], 'it': v['it'], 'en': v['en'], 'varietyOf': base['id']}
        if v.get('aliases'):
            entry['aliases'] = v['aliases']
        if base.get('weightKg'):
            entry['weightKg'] = base['weightKg']
        rows.append(entry)
    body = ',\n'.join('  ' + json.dumps(e, ensure_ascii=False) for e in rows)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(
        '// AUTOMATISCH ERZEUGT von scripts/breeds/build-breeds.py – nicht von Hand ändern.\n'
        '// Quelle: FCI-Nomenklatur (fci.be, via github.com/paiv/fci-breeds, MIT), Gewichte laut FCI-Standard.\n'
        "import type { BreedEntry } from './types';\n\n"
        f'export const FCI_BREEDS: readonly BreedEntry[] = [\n{body},\n];\n',
        encoding='utf-8',
    )
    print(f'{len(rows)} Einträge → {OUT}')


if __name__ == '__main__':
    main()
