"""Publish a verified main commit as the shop account. Never import deployment code from the checkout."""
from contextlib import closing
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import tempfile
import time

APPS = Path('/home/recytech/apps')
LIVE = APPS / 'shopsite'
ENTRY = LIVE / 'server.js'
RELEASES = APPS / 'shop-v2-releases'
REPO = 'RecyTech-me/Shop'
REMOTE = 'https://github.com/' + REPO + '.git'
API = 'https://api.github.com/repos/' + REPO + '/actions'
HOST = 'https://shop.recytech.me'
NODE = '/opt/shopsite-node/bin/node'
RESTART = ['/usr/bin/sudo', '-n', '/usr/bin/systemctl', 'restart', 'shopsite']


def fetch(url):
    return subprocess.check_output(['/usr/bin/curl', '-fsS', '--max-time', '12', url])


def head():
    result = subprocess.check_output(['/usr/bin/git', 'ls-remote', '--exit-code', REMOTE, 'refs/heads/main'],
                                     text=True, timeout=30)
    sha, ref = result.split()
    if ref != 'refs/heads/main' or not re.fullmatch('[a-f0-9]{40}', sha):
        raise ValueError('Unexpected main reference')
    return sha


def approved(sha):
    runs = json.loads(fetch(API + '/workflows/ci.yml/runs?branch=main&event=push&head_sha=' + sha + '&per_page=1'))['workflow_runs']
    if not runs:
        return False
    run = runs[0]
    if not (run['head_sha'] == sha and run['head_branch'] == 'main' and run['event'] == 'push'
            and run['path'] == '.github/workflows/ci.yml' and run['conclusion'] == 'success'):
        return False
    jobs = json.loads(fetch(API + '/runs/' + str(int(run['id'])) + '/jobs'))['jobs']
    return any(j['name'] == 'verify' and j['conclusion'] == 'success' for j in jobs)


def build(folder, sha):
    def run(*args):
        subprocess.run(args, cwd=folder, check=True, timeout=150)
    run('git', 'init', '-q')
    run('git', 'fetch', '-q', '--depth=1', '--no-tags', REMOTE, 'refs/heads/main')
    actual = subprocess.check_output(['git', 'rev-parse', 'FETCH_HEAD'], cwd=folder, text=True).strip()
    if actual != sha:
        raise RuntimeError('main changed during fetch')
    run('git', 'checkout', '-q', '--detach', sha)
    run('npm', 'ci', '--prefix', 'backend', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund')
    run(NODE, 'front/build.cjs')
    run(NODE, '-e', "require('./backend/gateway.cjs');require('./backend/node_modules/stripe');require('./backend/node_modules/nodemailer')")
    shutil.rmtree(folder / '.git')


def launcher(folder, database, sha):
    return ('process.env.SHOP_RELEASE=' + json.dumps(sha) + ';\nrequire(' +
            json.dumps(str(folder / 'backend/gateway.cjs')) + ').boot(__dirname,' +
            json.dumps(str(database)) + ')\n').encode()


def current(content):
    match = re.fullmatch(rb'(?:process\.env\.SHOP_RELEASE="([0-9a-f]{40})";\n)?require\("(/home/recytech/apps/shop-v2[-/a-z0-9_]+/backend/gateway.cjs)"\)\.boot\(__dirname,"(/home/recytech/apps/shopsite/storage/v2-[a-zA-Z0-9_-]+)"\)\n?', content)
    if not match:
        raise RuntimeError('Unexpected shop launcher')
    return (match[1] or b'').decode(), Path(match[3].decode())


def replace(content):
    with tempfile.NamedTemporaryFile(dir=LIVE, delete=False) as out:
        out.write(content)
        out.flush()
        os.fchmod(out.fileno(), 0o644)
        os.fsync(out.fileno())
    os.replace(out.name, ENTRY)
    subprocess.run(RESTART, check=True, timeout=60)


def healthy(sha):
    info = json.loads(fetch(HOST + '/healthz?check=' + str(time.time_ns())))
    return (info.get('engine') == 'v2' and info.get('open') is True and info['status'] == 'ok'
            and info['checks']['database'] == 'ok' and (not sha or info.get('release') == sha))


def wait_for(sha):
    for _ in range(15):
        try:
            if healthy(sha):
                return
        except (ValueError, KeyError, subprocess.CalledProcessError):
            pass
        time.sleep(1)
    raise RuntimeError('Health check failed')


def snapshot_db(folder, database):
    stage = database / 'stage.sqlite'
    if not stage.is_file():
        return None
    snap = folder / 'pre-deploy.sqlite'
    with closing(sqlite3.connect(stage)) as src, closing(sqlite3.connect(snap)) as dst:
        src.backup(dst)
    os.chmod(snap, 0o600)
    return snap


def restore_db(snapshot, database):
    if not snapshot or not snapshot.is_file():
        return
    stage = database / 'stage.sqlite'
    with tempfile.NamedTemporaryFile(dir=database, delete=False) as out:
        with snapshot.open('rb') as src:
            shutil.copyfileobj(src, out)
        out.flush()
        os.fchmod(out.fileno(), 0o600)
        os.fsync(out.fileno())
        temp_path = out.name
    os.replace(temp_path, stage)
    for suffix in ('-wal', '-shm'):
        sidecar = Path(str(stage) + suffix)
        if sidecar.exists():
            sidecar.unlink()


def activate(folder, database, sha, previous, old):
    (folder / 'previous-launcher').write_bytes(previous)
    snapshot = snapshot_db(folder, database)
    try:
        replace(launcher(folder, database, sha))
        wait_for(sha)
        suffix = '?release=' + sha
        if b'data-connected' not in fetch(HOST + '/' + suffix) or b'accountForm' not in fetch(HOST + '/admin' + suffix):
            raise RuntimeError('Storefront or admin missing')
        if not isinstance(json.loads(fetch(HOST + '/api/products' + suffix)), list):
            raise RuntimeError('Catalogue unavailable')
    except BaseException:
        (folder / 'FAILED').touch()
        restore_db(snapshot, database)
        replace(previous)
        wait_for(old)
        raise


def main():
    os.umask(0o077)
    if os.getuid() == 0:
        raise RuntimeError('Run as recytech')
    os.environ.update(PATH='/opt/shopsite-node/bin:/usr/bin:/bin', GIT_TERMINAL_PROMPT='0')
    RELEASES.mkdir(mode=0o700, exist_ok=True)
    previous = ENTRY.read_bytes()
    old, database = current(previous)
    sha = head()
    folder = RELEASES / sha
    if old == sha or (folder / 'FAILED').exists() or not approved(sha):
        return
    if not (database / 'stage.sqlite').is_file() or not (database / 'OPEN').is_file() or not healthy(old):
        raise RuntimeError('Existing V2 not ready')
    with tempfile.TemporaryDirectory(dir=RELEASES) as tmp:
        staged = Path(tmp) / 'candidate'
        staged.mkdir()
        build(staged, sha)
        with (APPS / 'shopsite.catalogue-backups/lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            if ENTRY.read_bytes() != previous or head() != sha or not approved(sha):
                return
            subprocess.run([*RESTART[:2], '-l', *RESTART[2:]], check=True, stdout=subprocess.DEVNULL)
            staged.rename(folder)
            activate(folder, database, sha, previous, old)
    print('Published', sha, flush=True)
    retained = sorted((p for p in RELEASES.iterdir() if re.fullmatch('[a-f0-9]{40}',p.name)
                       and p.is_dir() and not p.is_symlink()), key=lambda p:p.stat().st_mtime,reverse=True)
    for p in retained[4:]:
        if p.name not in (sha,old):
            shutil.rmtree(p)


if __name__ == '__main__':
    main()
