"""Build a portable source distribution with the runtime assets and test suite."""
import argparse
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parent
INCLUDED = ('content', 'examples', 'static', 'tests', 'third_party', 'vendor')
EXTENSIONS = {'.py', '.md', '.txt', '.cmd'}

def build(destination):
    files = [p for p in ROOT.iterdir() if p.is_file() and (p.suffix in EXTENSIONS or p.name == 'LICENSE')]
    for name in INCLUDED:
        files.extend(p for p in (ROOT/name).rglob('*') if p.is_file() and '__pycache__' not in p.parts and not p.name.startswith('.'))
    destination.parent.mkdir(parents=True,exist_ok=True)
    with ZipFile(destination,'w',ZIP_DEFLATED,compresslevel=6) as archive:
        for path in sorted(files):
            archive.write(path, str(Path('ChessAcademyAI')/path.relative_to(ROOT)))
    with ZipFile(destination) as archive:
        if archive.testzip():
            raise ValueError('Повреждён архив.')
    return destination

if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output',type=Path,default=ROOT/'dist'/'ChessAcademyAI.zip')
    print(build(parser.parse_args().output.resolve()))
