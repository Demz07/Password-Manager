# Private pseudo-TTY smoke test, synthetic credentials only. Never print the
# captured enrollment key, codes or password. Standard-library Python on CI.
import pty, os, subprocess, tempfile, select, time, re
import base64, hmac, hashlib, struct, sqlite3, shutil

root = tempfile.mkdtemp(prefix='vault-enrollment-test-')
master, slave = pty.openpty()
env = {**os.environ, 'VAULT_DB': root + '/auth.sqlite', 'VAULT_SERVER_KEY': 'a' * 64}
process = subprocess.Popen(['node', 'server/setup.js'], stdin=slave, stdout=slave, stderr=slave, env=env, close_fds=True)
os.close(slave)
output = b''


def wait_for(token):
    global output
    deadline = time.time() + 15
    while token not in output and time.time() < deadline:
        ready, _, _ = select.select([master], [], [], 1)
        if ready:
            try:
                output += os.read(master, 8192)
            except OSError:
                break
    if token not in output:
        raise RuntimeError('Private enrollment prompt not reached')


try:
    wait_for(b'20+ characters): ')
    os.write(master, b'Synthetic enrollment password 718!\r')
    wait_for(b'Confirm password: ')
    os.write(master, b'Synthetic enrollment password 718!\r')
    wait_for(b'confirm enrollment: ')
    secret = re.search(rb'Manual setup key: ([A-Z2-7]{32})', output).group(1)
    counter = int(time.time()) // 30
    mac = hmac.new(base64.b32decode(secret), struct.pack('>Q', counter), hashlib.sha1).digest()
    offset = mac[-1] & 15
    code = (struct.unpack('>I', mac[offset:offset + 4])[0] & 0x7fffffff) % 1000000
    os.write(master, f'{code:06d}\r'.encode())
    wait_for(b'Enrollment saved.')
    process.wait(timeout=10)
    assert process.returncode == 0, 'Enrollment exit failed'
    assert b'Synthetic enrollment password' not in output, 'Password was echoed'
    db = sqlite3.connect(env['VAULT_DB'])
    assert db.execute('SELECT COUNT(*) FROM owner').fetchone()[0] == 1
    assert db.execute('SELECT COUNT(*) FROM recovery').fetchone()[0] == 10
    db.close()
    # Re-running setup cannot silently overwrite a live owner.
    repeat = subprocess.run(['node', 'server/setup.js'], env=env, capture_output=True)
    assert repeat.returncode == 1
    assert b'Owner already enrolled' in repeat.stderr
    print('Private enrollment, no password echo, ten recovery hashes, overwrite refusal: passed.')
finally:
    if process.poll() is None:
        process.kill()
        process.wait()
    os.close(master)
    shutil.rmtree(root)
