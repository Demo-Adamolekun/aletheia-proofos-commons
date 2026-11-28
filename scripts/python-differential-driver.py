#!/usr/bin/env python3
"""Independent Python verifier primitives, driven by line-delimited synthetic cases."""
import importlib.util
import json
import pathlib
import sys

src = pathlib.Path(__file__).resolve().parent.parent / 'verifier/python/aletheia_verify.py'
spec = importlib.util.spec_from_file_location('aletheia_verify_independent', src)
if spec is None or spec.loader is None:
    raise RuntimeError('cannot import independent verifier')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
for lineno, line in enumerate(sys.stdin, 1):
    v = json.loads(line)
    if v['kind'] == 'decision':
        result = module.decide(v['snapshot'], v['policy'])
    elif v['kind'] == 'canonical':
        try:
            result = {'ok': True, 'canonical': module.canonicalize(v['value'])}
        except Exception:
            result = {'ok': False}
    elif v['kind'] == 'scan':
        result = module.scan_for_evidence(v['text'])
    else:
        raise RuntimeError('unknown case kind at line %s' % lineno)
    sys.stdout.write(json.dumps(result, separators=(',', ':'), ensure_ascii=True) + '\n')
