import base64
import json
import sys
import tempfile
from pathlib import Path
from receive import stage

payload = sys.stdin.buffer.read()
data = json.loads(payload)
template = base64.b64decode(data['page']).replace(data['revision'].encode(), b'RELEASE_ID')
with tempfile.TemporaryDirectory() as tmp:
    target = Path(tmp)
    assert stage(payload, target, template) == data['revision']
    assert (target / 'home.ejs').read_bytes() == base64.b64decode(data['page'])
    for key, value in [('revision', '../invalid'), ('files', {'../file': 'abc'}), ('page', 'AAAA')]:
        try:
            stage(json.dumps({**data, key: value}), target, template)
        except ValueError:
            continue
        raise AssertionError(key)
print('Verified release format, file allowlist and template pinning.')
