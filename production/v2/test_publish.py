from contextlib import closing
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch, call
import publish

SHA = 'a' * 40
DB = Path('/home/recytech/apps/shopsite/storage/v2-example')
PREVIOUS = b'require("/home/recytech/apps/shop-v2-123-example/backend/gateway.cjs").boot(__dirname,"/home/recytech/apps/shopsite/storage/v2-example")\n'


class Release(unittest.TestCase):
    def test_existing_database_is_preserved(self):
        self.assertEqual(publish.current(PREVIOUS), ('', DB))
        entry = publish.launcher(publish.RELEASES / SHA, DB, SHA)
        self.assertEqual(publish.current(entry), (SHA, DB))
        with self.assertRaises(RuntimeError):
            publish.current(b'unknown entry')

    def test_verified_push_only(self):
        run = dict(head_sha=SHA, head_branch='main', event='push', id=12,
                   path='.github/workflows/ci.yml', conclusion='success')
        for change, state, expected in [({}, 'success', True), ({'event':'pull_request'}, 'success', False),
                ({'head_sha':'b'*40}, 'success',False), ({'head_branch':'dev'},'success',False),
                ({'conclusion':None},'success',False), ({},'skipped',False), ({},'failure',False)]:
            with patch.object(publish,'fetch',side_effect=[
                json.dumps(dict(workflow_runs=[dict(run,**change)])),
                json.dumps(dict(jobs=[dict(name='verify',conclusion=state)]))]):
                self.assertEqual(publish.approved(SHA),expected)

    def test_failed_checks_restore_previous_version(self):
        with tempfile.TemporaryDirectory() as d, patch.object(publish,'replace') as replace, \
                patch.object(publish,'wait_for') as wait, patch.object(publish,'fetch',return_value=b''):
            with self.assertRaises(RuntimeError):
                publish.activate(Path(d),DB,SHA,PREVIOUS,'')
            self.assertEqual(replace.call_args_list[-1],call(PREVIOUS))
            self.assertEqual(wait.call_args_list,[call(SHA),call('')])
            self.assertTrue((Path(d)/'FAILED').exists())

    def test_successful_release(self):
        with tempfile.TemporaryDirectory() as d, patch.object(publish,'replace') as replace, \
                patch.object(publish,'wait_for'), patch.object(publish,'fetch',side_effect=[b'data-connected',b'accountForm',b'[]']):
            publish.activate(Path(d),DB,SHA,PREVIOUS,'')
            replace.assert_called_once_with(publish.launcher(Path(d),DB,SHA))
            self.assertEqual((Path(d)/'previous-launcher').read_bytes(),PREVIOUS)

    def test_failed_release_rolls_back_database_snapshot(self):
        with tempfile.TemporaryDirectory() as d:
            folder = Path(d) / 'release'
            db_dir = Path(d) / 'db'
            folder.mkdir()
            db_dir.mkdir()
            stage = db_dir / 'stage.sqlite'
            with closing(sqlite3.connect(stage)) as conn:
                conn.execute('PRAGMA journal_mode=WAL')
                conn.execute('CREATE TABLE items(id INTEGER PRIMARY KEY, name TEXT)')
                conn.execute("INSERT INTO items VALUES (1, 'before')")
                conn.commit()

            def mutate_during_deploy(content):
                if content != PREVIOUS:
                    with closing(sqlite3.connect(stage)) as conn:
                        conn.execute("UPDATE items SET name='migrated' WHERE id=1")
                        conn.execute('CREATE TABLE bad_migration(x INTEGER)')
                        conn.commit()

            with patch.object(publish, 'replace', side_effect=mutate_during_deploy) as replace, \
                    patch.object(publish, 'wait_for'), \
                    patch.object(publish, 'fetch', return_value=b''):
                with self.assertRaises(RuntimeError):
                    publish.activate(folder, db_dir, SHA, PREVIOUS, '')
            self.assertEqual(replace.call_args_list[-1], call(PREVIOUS))
            with closing(sqlite3.connect(stage)) as conn:
                self.assertEqual(conn.execute('SELECT name FROM items WHERE id=1').fetchone(), ('before',))
                self.assertIsNone(conn.execute("SELECT 1 FROM sqlite_master WHERE name='bad_migration'").fetchone())
