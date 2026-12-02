#!/bin/bash
# build.sh — regeneruje bundle.js ze zdrojových JS souborů
# Spusťte po každé změně: bash build.sh
cd "$(dirname "$0")"
python3 - << 'PYEOF'
import os, re, sys

base   = 'assets/js/'
ORDER  = ['config.js','state.js','permissions.js','ui.js','auth.js','api.js','filters.js',
          'instances.js','table.js','modal.js','actions.js','docs.js',
          'analyzer.js','collections.js','processes.js','ip-activity.js','stats.js','app.js','dispatch.js']

out = ['/* K7 Admin bundle.js — GENERATED, do not edit */\n"use strict";\n']
for fname in ORDER:
    fp = base + fname
    if not os.path.exists(fp): print(f"SKIP: {fname}"); continue
    c = open(fp).read()
    c = re.sub(r'^const ([A-Z][A-Za-z]+) = \(\(\) =>', r'var \1 = (() =>', c, flags=re.MULTILINE)
    c = re.sub(r'^window\.[A-Z]\w+ = [A-Z]\w+;\n', '', c, flags=re.MULTILINE)
    out.append(f'\n/* ── {fname} */\n' + c.strip() + '\n')

bundle = '\n'.join(out)

# Kontrola syntaxe — spočítej závorky
b = sum(1 if c=='{' else -1 if c=='}' else 0 for c in bundle)
if b != 0: print(f"VAROVÁNÍ: nevyvážené závorky ({b:+d})"); sys.exit(1)

open(base + 'bundle.js', 'w').write(bundle)
print(f"bundle.js: {bundle.count(chr(10))} řádků, {len(bundle)//1024} KB")
PYEOF
