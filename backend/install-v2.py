"""One-time deployment. Run as recytech from a verified private release directory."""
import fcntl, hashlib, json, os, signal, subprocess, tempfile, time
from pathlib import Path

LIVE = Path('/home/recytech/apps/shopsite')
NODE = '/opt/shopsite-node/bin/node'
RELEASE = Path(__file__).resolve().parents[1]
ENTRY = LIVE / 'server.js'
RESTART = ['sudo', '-n', '/usr/bin/systemctl', 'restart', 'shopsite']
HOST = 'https://shop.recytech.me'


def probe(route):
    return subprocess.check_output(['curl', '-fsS', '--max-time', '8', HOST + route + '?v2check=' + str(time.time_ns())], stderr=subprocess.DEVNULL)


def wait_for(test):
    for _ in range(20):
        try:
            if test():
                return
        except (ValueError, subprocess.CalledProcessError):
            pass
        time.sleep(1)
    raise RuntimeError('Health check failed')


def replace(content):
    with tempfile.NamedTemporaryFile(dir=LIVE, delete=False) as out:
        out.write(content)
        out.flush()
        os.fsync(out.fileno())
        os.fchmod(out.fileno(), 0o644)
    os.replace(out.name, ENTRY)
    subprocess.run(RESTART, check=True, timeout=60)


def main():
    os.umask(0o077)
    lock = (LIVE.parent / 'shopsite.catalogue-backups/lock').open('a')
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    original = ENTRY.read_bytes()
    if ENTRY.is_symlink() or hashlib.sha256(original).hexdigest() != '96228574a3f4341bc69307fc48b832f606650fbacb011d02c1ef2912da7904ef':
        raise RuntimeError('Version du serveur inattendue')
    subprocess.run(['sudo','-n','-l',*RESTART[2:]],check=True,stdout=subprocess.DEVNULL)
    if json.loads(probe('/healthz'))['status'] != 'ok':
        raise RuntimeError('Site initial indisponible')
    folder = Path(tempfile.mkdtemp(prefix='v2-',dir=LIVE/'storage'))
    (folder/'server.js.original').write_bytes(original)
    print('Sauvegarde privée', folder, flush=True)

    def run(mode):
        subprocess.run([NODE, RELEASE/'backend/cutover.cjs', mode, LIVE, folder],check=True,timeout=100)

    run('check')
    gateway = json.dumps(str(RELEASE/'backend/gateway.cjs'))
    launcher = f"require({gateway}).boot(__dirname,{json.dumps(str(folder))})\n".encode()
    maintenance = b"""const port=require('./lib/config').readListenPort(process.env.PORT)
require('node:http').createServer((req,res)=>{
 res.writeHead(503,{'Cache-Control':'no-store','Retry-After':'60','Content-Type':'text/plain; charset=utf-8'})
 res.end('Boutique en cours de mise a jour. Merci de revenir dans un instant.')
}).listen(port,'127.0.0.1')
"""
    def interrupt(*args):
        raise RuntimeError('Interruption')
    for sig in (signal.SIGHUP, signal.SIGTERM):
        signal.signal(sig, interrupt)
    try:
        # Provision before freezing writes, leaving the previous Stripe destination active.
        run('configure')
        print('Migration finale', flush=True)
        replace(maintenance)
        run('migrate')
        replace(launcher)
        wait_for(lambda: json.loads(probe('/healthz')).get('engine') == 'v2')
        if b'data-connected' not in probe('/') or b'accountForm' not in probe('/admin'):
            raise RuntimeError('Interfaces incomplètes')
        if b'payCard' not in probe('/index.js') or b'adminNav' not in probe('/admin.js'):
            raise RuntimeError('Scripts indisponibles')
        items=json.loads(probe('/api/products'))
        if len(items)!=11 or sum(p['stock_quantity'] for p in items)!=73:
            raise RuntimeError('Catalogue incomplet')
        for item in items:
            photo=item['images'][0]['src']
            if not photo.startswith(HOST+'/api/photos/') or not probe(photo[len(HOST):]):
                raise RuntimeError('Photo indisponible')
        if json.loads(probe('/healthz')).get('open') is not False:
            raise RuntimeError('État inattendu')
        (folder/'OPEN').touch(exist_ok=False)
    except BaseException:
        if (folder/'OPEN').exists():
            raise
        for sig in (signal.SIGHUP, signal.SIGTERM,signal.SIGINT):
            signal.signal(sig,signal.SIG_IGN)
        try:
            if ENTRY.read_bytes()!=original:
                replace(original)
            wait_for(lambda: json.loads(probe('/healthz')).get('status')=='ok')
            print('Ancien serveur actif',flush=True)
        finally:
            run('rollback')
        raise
    print('V2 ouverte',flush=True)


if __name__ == '__main__':
    main()
