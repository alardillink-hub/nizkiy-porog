#!/usr/bin/env python3
"""Копирует правила проходов из js/lint.js в backend/Code.gs (между отметками LINT-CORE-GEN).
Запускать после любой правки правил: python3 tools/sync-lint.py"""
import re, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
src = (root / 'js/lint.js').read_text()
parts = re.findall(r'// LINT-CORE:BEGIN[^\n]*\n(.*?)\n\s*// LINT-CORE:END', src, re.S)
assert len(parts) == 2, 'в lint.js нужны две пары отметок LINT-CORE'
gen = '// LINT-CORE-GEN:BEGIN — не править руками: копия из js/lint.js (tools/sync-lint.py)\n' + '\n'.join(parts) + '\n  // LINT-CORE-GEN:END'
p = root / 'backend/Code.gs'
gs = p.read_text()
new, n = re.subn(r'// LINT-CORE-GEN:BEGIN.*?// LINT-CORE-GEN:END', lambda m: gen, gs, flags=re.S)
assert n == 1, 'в Code.gs нет отметок LINT-CORE-GEN'
p.write_text(new)
print('правила скопированы')
