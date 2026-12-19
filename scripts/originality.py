"""
Checks that no code here was copied from other chart libraries. Downloads their published builds from npm
and looks for long runs of identical tokens (and, with names replaced, identical structure).
Short shared runs are normal (ctx.beginPath(); ctx.moveTo...); long ones would mean copying.

    python3 scripts/originality.py
"""
import glob, os, re, subprocess, sys, tarfile, tempfile

LIBRARIES = ['lightweight-charts@5', 'klinecharts']
EXACT, STRUCTURE, MIN_UNIQUE = 40, 80, 15

TOK = re.compile(r"[A-Za-z_$][\w$]*|\d+(?:\.\d+)?|==?=?|!==?|<=|>=|=>|\+\+|--|&&|\|\||\?\?|[{}()\[\];,.<>+\-*/%=!?:&|^~]")
TS_ONLY = set('type interface readonly private public protected implements as unknown never any number string boolean void keyof typeof infer extends declare abstract enum namespace satisfies'.split())
KEYWORDS = set('if else for while return const let var function new this class switch case break continue try catch finally throw of in do default null undefined true false Math'.split())

def tokens(src, structure):
    src = re.sub(r"/\*.*?\*/", " ", src, flags=re.S)
    src = re.sub(r"//[^\n]*", " ", src)
    src = re.sub(r"`(?:\\.|[^`\\])*`|'(?:\\.|[^'\\\n])*'|\"(?:\\.|[^\"\\\n])*\"", " STR ", src)
    t = [x for x in TOK.findall(src) if x not in TS_ONLY]
    if structure:
        t = ['ID' if re.match(r"[A-Za-z_$]", x) and x not in KEYWORDS else ('NUM' if re.match(r"\d", x) else x) for x in t]
    return t

def windows(t, k):
    return [tuple(t[i:i + k]) for i in range(len(t) - k + 1)]

def main():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    ours = [f for f in glob.glob(os.path.join(root, 'packages/*/src/**/*.ts*'), recursive=True) if '.test.' not in f]
    found = 0
    with tempfile.TemporaryDirectory() as tmp:
        for lib in LIBRARIES:
            name = subprocess.check_output(['npm', 'pack', lib, '--silent'], cwd=tmp, text=True).strip().splitlines()[-1]
            dest = os.path.join(tmp, name + '.d')
            with tarfile.open(os.path.join(tmp, name)) as tar:
                tar.extractall(dest, filter='data')
            src = ''.join(open(f, errors='ignore').read() for f in glob.glob(os.path.join(dest, 'package/dist/**/*.*js'), recursive=True) if 'production' not in f and 'standalone' not in f and not f.endswith('.cjs'))
            for structure, k in [(False, EXACT), (True, STRUCTURE)]:
                theirs = set(windows(tokens(src, structure), k))
                for f in ours:
                    for w in windows(tokens(open(f).read(), structure), k):
                        if w in theirs and len(set(w)) >= MIN_UNIQUE:
                            found += 1
                            print(f"{lib}: {os.path.relpath(f, root)} shares {k} {'structure ' if structure else ''}tokens: {' '.join(w)[:200]}")
                            break
            print(f"checked against {name}")
    if found:
        sys.exit(1)
    print('No copied code found.')

main()
