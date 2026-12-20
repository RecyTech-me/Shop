#!/usr/bin/python3 -I
"""Restricted SSH receiver, installed by the operator and run as recytech."""
import base64
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ALLOWED = {
    'shop.css', 'shop.js', 'assets/logo-paper.svg', 'assets/logo-footer.svg',
    'assets/bricolage-grotesque.woff2', 'assets/dm-sans.woff2',
    'assets/bricolage-grotesque-OFL.txt', 'assets/dm-sans-OFL.txt',
}


def stage(data, target, template):
    request = json.loads(data)
    revision = request['revision']
    if not re.fullmatch('[a-f0-9]{40}', revision) or set(request['files']) != ALLOWED:
        raise ValueError('Unexpected catalogue payload')
    page = template.replace(b'RELEASE_ID', revision.encode('ascii'))
    if base64.b64decode(request['page'], validate=True) != page:
        raise ValueError('Template changed. Have the operator verify and install the new template.')
    (target / 'home.ejs').write_bytes(page)
    folder = target / ('catalogue-' + revision)
    (folder / 'assets').mkdir(parents=True)
    for name in ALLOWED:
        content = base64.b64decode(request['files'][name], validate=True)
        if not content:
            raise ValueError('Empty file')
        (folder / name).write_bytes(content)
    return revision


if __name__ == '__main__':
    os.umask(0o077)
    payload = sys.stdin.buffer.read(2_000_001)
    if len(payload) > 2_000_000:
        raise SystemExit('Catalogue too large')
    root = Path('/usr/local/lib/recytech-catalogue')
    with tempfile.TemporaryDirectory(dir='/tmp') as tmp:
        revision = stage(payload, Path(tmp), (root / 'home.ejs').read_bytes())
        subprocess.run(['/bin/bash', str(root / 'promote.sh'), revision], cwd=tmp,
                       env={'PATH': '/usr/bin:/bin', 'HOME': '/home/recytech'},
                       stdin=subprocess.DEVNULL, check=True)
