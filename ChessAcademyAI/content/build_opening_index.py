"""Rebuild the offline position index from the CC0 source TSVs (python-chess)."""
import csv
import gzip
import json
from pathlib import Path

import chess


def build(directory: Path) -> dict:
    records = []
    positions = {}
    for path in sorted(directory.glob("*.tsv")):
        with path.open(encoding="utf-8") as stream:
            for record in csv.DictReader(stream, delimiter="\t"):
                board = chess.Board()
                for token in record["pgn"].split():
                    if token.endswith("."):
                        continue
                    move = board.parse_san(token)
                    position = positions.setdefault(board.epd(), [None, {}])
                    position[1][move.uci()] = token
                    board.push(move)
                terminal = positions.setdefault(board.epd(), [None, {}])
                if terminal[0] is None:
                    terminal[0] = len(records)
                records.append(record)
    return {"records": records, "positions": positions}


if __name__ == "__main__":
    folder = Path(__file__).resolve().parent / "openings"
    data = json.dumps(build(folder), separators=(",", ":"), ensure_ascii=False)
    (folder / "index.json.gz").write_bytes(gzip.compress(data.encode(), mtime=0))
