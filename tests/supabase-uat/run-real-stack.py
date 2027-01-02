"""Read local CLI status env without printing credentials; execute real-stack recipe."""
import os, re, shlex, subprocess, sys
if len(sys.argv) != 2:
    raise SystemExit('usage: run-real-stack.py STATUS_ENV_FILE')
allowed = {'LEG_UAT_API_URL', 'LEG_UAT_MAIL_URL', 'LEG_UAT_PUBLIC_KEY'}
values = {}
with open(sys.argv[1], encoding='utf-8') as f:
    for line in f:
        m = re.fullmatch(r'([A-Z_]+)=(.*)', line.strip())
        if m and m.group(1) in allowed:
            parts = shlex.split(m.group(2))
            if len(parts) != 1:
                raise SystemExit('invalid local status field')
            values[m.group(1)] = parts[0]
if set(values) != allowed:
    raise SystemExit('local status is missing expected fields')
raise SystemExit(subprocess.run(['node', 'tests/supabase-uat/real-stack.cjs'], env={**os.environ, **values}, check=False).returncode)
